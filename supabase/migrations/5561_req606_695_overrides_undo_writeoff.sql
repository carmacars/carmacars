-- 5561 (REQ-606, REQ-695, REQ-201 BR-7): the agreement's typed boxes keep the original value and an edit log; an insurer
-- invoice's write-off can be undone; the invoice's next version follows the booking when its charges change.
--   REQ-606  Admin (and staff who handle bookings) type into the Blind Spot agreement (0544). Each typed box now stores the
--            value the form printed before (original) and every change goes to a log: box, from, to, who, when.
--   REQ-695  insurer_money action undo_write_off: the invoice is open again (sent, or part paid), with the reason logged.
--            A booking's charge changes refresh the invoice's next version (the working copy) when nobody edited it by hand,
--            so a new version can be sent; the agreement already follows (agreement_touch, 0132).
-- No applied migration is edited: functions are wrapped (_pre5561).
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. REQ-606 originals and the edit log
alter table blindspot_box_overrides add column if not exists original text check (char_length(original) <= 200);
create table if not exists blindspot_box_override_log (
  id         uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings (id) on delete cascade,
  box        text not null,
  old_value  text,
  new_value  text,
  original   text,
  by_user    uuid references users (id) on delete set null,
  at         timestamptz not null default now()
);
create index if not exists blindspot_box_override_log_booking on blindspot_box_override_log (booking_id, at desc);
alter table blindspot_box_override_log enable row level security;
revoke all on blindspot_box_override_log from anon, authenticated;
comment on table blindspot_box_override_log is 'Every change to a typed box of the Blind Spot agreement (5561, REQ-606): the box, the value before and after, the original the form printed, who and when.';

create function app.blindspot_override_log_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    insert into blindspot_box_override_log (booking_id, box, old_value, new_value, original, by_user)
    values (old.booking_id, old.box, old.value, null, old.original, nullif(current_setting('app.override_by', true), '')::uuid);
    return old;
  elsif tg_op = 'INSERT' then
    insert into blindspot_box_override_log (booking_id, box, old_value, new_value, original, by_user) values (new.booking_id, new.box, null, new.value, new.original, new.set_by);
  elsif new.value is distinct from old.value then
    insert into blindspot_box_override_log (booking_id, box, old_value, new_value, original, by_user) values (new.booking_id, new.box, old.value, new.value, coalesce(new.original, old.original), new.set_by);
  end if;
  return new;
end $$;
drop trigger if exists blindspot_override_log on blindspot_box_overrides;
create trigger blindspot_override_log after insert or update or delete on blindspot_box_overrides for each row execute function app.blindspot_override_log_trg();
revoke all on function app.blindspot_override_log_trg() from public, anon, authenticated;

-- the save stores the printed value as the original the first time a box is typed over (p.originals: box -> value)
alter function app.blindspot_boxes_save(uuid, jsonb) rename to blindspot_boxes_save_pre5561;
create function app.blindspot_boxes_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  v_id uuid;
  v_out jsonb;
  k text;
  v text;
begin
  select id into v_id from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  perform set_config('app.override_by', p_by::text, true);
  v_out := app.blindspot_boxes_save_pre5561(p_by, p - 'originals');
  if v_id is not null and jsonb_typeof(p -> 'originals') = 'object' then
    for k, v in select key, left(value, 200) from jsonb_each_text(p -> 'originals') loop
      update blindspot_box_overrides set original = v where booking_id = v_id and box = k and original is null;
    end loop;
  end if;
  perform set_config('app.override_by', '', true);
  return v_out;
end $$;
select pg_temp.copy_grants('app.blindspot_boxes_save(uuid, jsonb)'::regprocedure, 'app.blindspot_boxes_save_pre5561(uuid, jsonb)'::regprocedure);

-- the originals and the last changes travel with the agreement's facts (the form shows them)
alter function app.blindspot_extra(uuid) rename to blindspot_extra_pre5561;
create function app.blindspot_extra(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.blindspot_extra_pre5561(p_booking) || jsonb_build_object(
    'override_originals', coalesce((select jsonb_object_agg(o.box, o.original) from blindspot_box_overrides o where o.booking_id = p_booking and o.original is not null), '{}'::jsonb),
    'override_log', coalesce((select jsonb_agg(jsonb_build_object('box', l.box, 'from', l.old_value, 'to', l.new_value, 'original', l.original, 'by', coalesce(u.full_name, u.email), 'at', l.at) order by l.at desc)
                               from (select * from blindspot_box_override_log where booking_id = p_booking order by at desc limit 30) l left join users u on u.id = l.by_user), '[]'::jsonb))
$$;
select pg_temp.copy_grants('app.blindspot_extra(uuid)'::regprocedure, 'app.blindspot_extra_pre5561(uuid)'::regprocedure);

-- ================================================================ 2. REQ-695 undo a write-off
alter function app.insurer_money(uuid, jsonb) rename to insurer_money_pre5561;
create function app.insurer_money(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  ii insurer_invoices;
  v_note text := nullif(btrim(coalesce(p ->> 'note', p ->> 'reason', '')), '');
begin
  if coalesce(p ->> 'action', '') <> 'undo_write_off' then return app.insurer_money_pre5561(p_by, p); end if;
  perform app.insurer_assert(p_by, true);
  if nullif(p ->> 'invoice', '') is not null then
    select * into ii from insurer_invoices where id = (p ->> 'invoice')::uuid;
  else
    b := app.insurer_booking(p ->> 'booking');
    ii := app.insurer_live_invoice(b.id);
  end if;
  if ii.id is null then raise exception 'There is no invoice yet' using errcode = 'P0002'; end if;
  if ii.status <> 'written_off' then raise exception 'This invoice is not written off' using errcode = '23514'; end if;
  if v_note is null then raise exception 'Give the reason for undoing the write-off' using errcode = '22023'; end if;
  select * into b from bookings where id = ii.booking_id;
  update insurer_invoices set status = case when paid_cents > 0 then 'part_paid' else 'sent' end,
         written_off_at = null, written_off_by = null, written_off_reason = null, written_off_cents = 0 where id = ii.id;
  perform app.insurer_log(p_by, b.id, format('Write-off undone: %s owed again (%s)', app.fmt_money(ii.balance_cents), v_note));
  select * into ii from insurer_invoices where id = ii.id;
  return jsonb_build_object('invoice_number', ii.invoice_number, 'status', ii.status, 'paid_cents', ii.paid_cents, 'balance_cents', ii.balance_cents,
                            'approved_cents', ii.approved_cents, 'written_off_cents', ii.written_off_cents, 'stage', app.insurer_stage(b, ii));
end $$;
select pg_temp.copy_grants('app.insurer_money(uuid, jsonb)'::regprocedure, 'app.insurer_money_pre5561(uuid, jsonb)'::regprocedure);

-- ================================================================ 3. REQ-695 a total change refreshes the invoice's next version
-- Charges of a booking billed to an insurer change (an Admin edits the total, a fee is added or voided): when the invoice
-- already exists and nobody has edited its next version, the next version is made from the booking now, so it can be sent.
create function app.insurer_follow_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  ii insurer_invoices;
  v_new jsonb;
  fb jsonb;
  v_add jsonb;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.bill_to not in ('insurer', 'split') then return; end if;
  ii := app.insurer_live_invoice(p_booking);
  if ii.id is null or ii.status not in ('sent', 'part_paid') or ii.pending is not null then return; end if;
  -- the lines typed by hand stay (the winter tire fee); only the lines the booking makes take their amounts now
  begin
    v_new := app.insurer_refresh_days(p_booking, app.insurer_working(ii));
    -- a charge the booking has now and the invoice has no line for is added (a fee added on the booking)
    fb := app.insurer_from_booking(p_booking);
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_add from jsonb_array_elements(fb -> 'lines') x
     where not exists (select 1 from jsonb_array_elements(v_new -> 'lines') y where y ->> 'description' = x ->> 'description');
    if jsonb_array_length(v_add) > 0 then
      v_new := v_new || jsonb_build_object('lines', (v_new -> 'lines') || v_add);
      v_new := v_new || jsonb_build_object('hst_cents', round((select coalesce(sum((e ->> 'amount_cents')::bigint), 0) from jsonb_array_elements(v_new -> 'lines') e
                                   where coalesce((e ->> 'taxable')::boolean, true)) * b.hst_bps / 10000.0)::bigint);
    end if;
  exception when others then
    return;  -- a charge change on the booking is never blocked by the invoice
  end;
  if (v_new -> 'lines') is not distinct from ii.lines and (v_new ->> 'hst_cents')::bigint is not distinct from ii.hst_cents then return; end if;
  update insurer_invoices set pending = v_new where id = ii.id;
  perform app.insurer_log(null, p_booking, 'The booking''s charges changed: the invoice''s next version is ready to send');
end $$;
revoke all on function app.insurer_follow_booking(uuid) from public, anon, authenticated;
grant execute on function app.insurer_follow_booking(uuid) to service_role;

create function app.insurer_follow_booking_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.insurer_follow_booking(coalesce(new.booking_id, old.booking_id));
  return null;
end $$;
revoke all on function app.insurer_follow_booking_trg() from public, anon, authenticated;
drop trigger if exists insurer_follow_booking on booking_line_items;
create trigger insurer_follow_booking after insert or update of amount_cents, hst_cents, voided_at, charged_to_renter or delete on booking_line_items
  for each row execute function app.insurer_follow_booking_trg();
