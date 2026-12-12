-- 6568 (REQ-975, Mahad doc 2 edit 24, Dec 7): an insurance replacement shows what the insurer authorized beside what we
-- entered and bill, and the gap between them.
--   * Authorized by the insurer: the daily rate, the days, the total (rate x days), the day it was authorized and its
--     reference. Each authorization is a line of insurer_authorizations, never changed: Add makes the first, every
--     Extend adds one, and a change of the rate or the days on the claim adds one. The booking keeps the current figures
--     (insurer_authorized_daily_rate_cents, insurer_authorized_days): the agreement prints those, so it never differs
--     from the authorization.
--   * Entered and billed by us: the rental line of the invoice's working copy (what the next version sends; for a rental
--     with no invoice, what the booking's figures give), its rate, days and amount, and the last version sent.
--   * Difference: entered minus authorized for the rate, the days and the total; above_authorized when any is higher.
--   * One report of every rental (app.insurer_rate_report, ops_read insurer_rate_report) for the CSV and the PDF.
-- Nothing here is sent to an insurer. The checks are the ones of every insurance replacement action (app.insurer_assert:
-- an Admin, Finance or customer service). Existing rentals get one line from their booking's figures, with no date or
-- reference (not recorded, never guessed). No applied migration is edited: functions are wrapped (_pre6568).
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

-- ================================================================ 1. the authorization history
create table if not exists insurer_authorizations (
  id               uuid primary key default gen_random_uuid(),
  seq              bigint generated always as identity,
  booking_id       uuid not null references bookings (id) on delete cascade,
  kind             text not null check (kind in ('initial', 'extension', 'change')),
  daily_rate_cents bigint check (daily_rate_cents >= 0),
  days             integer check (days > 0),
  total_cents      bigint generated always as (daily_rate_cents * days) stored,
  return_at        timestamptz,
  authorized_on    date,
  reference        text check (reference is null or char_length(reference) between 1 and 120),
  note             text check (note is null or char_length(note) between 1 and 500),
  created_by       uuid references users (id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists insurer_authorizations_booking_idx on insurer_authorizations (booking_id, seq desc);
create index if not exists insurer_authorizations_created_by_idx on insurer_authorizations (created_by);
comment on table insurer_authorizations is 'What an insurer authorized for an insurance replacement (6568, REQ-975), one line an authorization: initial (Add), extension (Extend), change (the rate or the days changed on the claim). Never changed; the newest line is the current one. Written only by app.insurer_auth_record.';
comment on column insurer_authorizations.days is 'The days the insurer authorizes in all (not the days added by the extension).';
comment on column insurer_authorizations.authorized_on is 'The day the insurer authorized it, as staff typed it. Null: not recorded (lines made from rentals added before 6568).';
alter table insurer_authorizations enable row level security;
create policy admin_all on insurer_authorizations for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_insurer_authorizations after insert or update or delete on insurer_authorizations for each row execute function app.audit_row();
create function app.insurer_authorizations_frozen() returns trigger language plpgsql set search_path = public, app, pg_temp as $$
begin
  -- only who recorded it may become null (the person's account deleted); nothing else ever changes (total_cents is
  -- generated, so not yet in new here)
  if (to_jsonb(new) - 'created_by' - 'total_cents') is distinct from (to_jsonb(old) - 'created_by' - 'total_cents') or new.created_by is not null then
    raise exception 'An authorization line is never changed: record a new one' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger insurer_authorizations_frozen before update on insurer_authorizations for each row execute function app.insurer_authorizations_frozen();
revoke all on insurer_authorizations from public, anon, authenticated;
grant all on insurer_authorizations to service_role;
revoke all on function app.insurer_authorizations_frozen() from public, anon, authenticated;
grant execute on function app.insurer_authorizations_frozen() to service_role;

-- the rentals already there: one line from the booking's figures, date and reference not recorded
insert into insurer_authorizations (booking_id, kind, daily_rate_cents, days, return_at, note)
select b.id, 'initial', b.insurer_authorized_daily_rate_cents, b.insurer_authorized_days, b.return_at,
       'The booking''s figures when the authorization history began (REQ-975); the day and reference were not recorded'
  from bookings b
 where b.bill_to in ('insurer', 'split') and b.insurer_id is not null
   and not exists (select 1 from insurer_authorizations a where a.booking_id = b.id);

-- p: authorized_on (yyyy-mm-dd, not in the future; empty: today), authorization_reference, note. The figures are the
-- booking's as they are now (the caller sets them first).
create function app.insurer_auth_record(p_by uuid, p_booking uuid, p_kind text, p jsonb) returns insurer_authorizations
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_on date;
  v_ref text := nullif(btrim(coalesce(p ->> 'authorization_reference', '')), '');
  v_note text := nullif(btrim(coalesce(p ->> 'authorization_note', '')), '');
  a insurer_authorizations;
begin
  select * into b from bookings where id = p_booking;
  begin v_on := coalesce(nullif(btrim(coalesce(p ->> 'authorized_on', '')), '')::date, app.local_date(now()));
  exception when others then raise exception 'authorized_on: the day the insurer authorized it (yyyy-mm-dd)' using errcode = '22023'; end;
  if v_on > app.local_date(now()) then raise exception 'authorized_on: the day it was authorized cannot be in the future' using errcode = '22023'; end if;
  if char_length(coalesce(v_ref, '')) > 120 then raise exception 'authorization_reference: at most 120 characters' using errcode = '22023'; end if;
  insert into insurer_authorizations (booking_id, kind, daily_rate_cents, days, return_at, authorized_on, reference, note, created_by)
  values (b.id, p_kind, b.insurer_authorized_daily_rate_cents, b.insurer_authorized_days, b.return_at, v_on, v_ref, left(v_note, 500), p_by)
  returning * into a;
  perform app.insurer_log(p_by, b.id, format('Authorization (%s): %s a day, %s, authorized %s%s',
    case p_kind when 'initial' then 'first' when 'extension' then 'extension' else 'change' end,
    coalesce(app.fmt_money(a.daily_rate_cents), 'no rate'), coalesce(a.days || ' day(s)', 'days not given'), to_char(v_on, 'Mon DD, YYYY'), coalesce(', reference ' || v_ref, '')));
  return a;
end $$;
revoke all on function app.insurer_auth_record(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_auth_record(uuid, uuid, text, jsonb) to service_role;

-- ================================================================ 2. authorized, entered, difference (one rental)
-- Entered: the first "Replacement rental" line of the invoice's working copy (the next version; a written-off invoice its
-- own), else of the booking's figures. Its rate is the line's rate a day, else its amount over its days.
create function app.insurer_rate_compare(p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  ii insurer_invoices;
  la insurer_authorizations;
  w jsonb;
  l jsonb;
  sv insurer_invoice_versions;
  sl jsonb;
  v_ar bigint; v_ad integer; v_at bigint;
  v_er bigint; v_ed numeric; v_ea bigint;
  v_dr bigint; v_dd numeric; v_dt bigint;
begin
  select * into b from bookings where id = p_booking;
  select * into la from insurer_authorizations where booking_id = b.id order by seq desc limit 1;
  ii := app.insurer_live_invoice(b.id);
  w := case when ii.id is not null then app.insurer_working(ii) else app.insurer_from_booking(b.id) end;
  select e into l from jsonb_array_elements(coalesce(w -> 'lines', '[]'::jsonb)) with ordinality x(e, n) where e ->> 'description' ilike 'Replacement rental%' order by n limit 1;
  if ii.id is not null then
    select * into sv from insurer_invoice_versions where invoice_id = ii.id order by version desc limit 1;
    select e into sl from jsonb_array_elements(coalesce(sv.snapshot -> 'lines', '[]'::jsonb)) with ordinality x(e, n) where e ->> 'description' ilike 'Replacement rental%' order by n limit 1;
  end if;
  v_ar := b.insurer_authorized_daily_rate_cents; v_ad := b.insurer_authorized_days;
  v_at := v_ar * v_ad;
  v_ed := nullif(l ->> 'quantity', '')::numeric; v_ea := nullif(l ->> 'amount_cents', '')::numeric::bigint;
  v_er := coalesce(nullif(l ->> 'rate_cents', '')::numeric::bigint, case when v_ed > 0 then round(v_ea / v_ed)::bigint end);
  v_dr := v_er - v_ar; v_dd := v_ed - v_ad; v_dt := v_ea - v_at;
  return jsonb_build_object(
    'authorized', jsonb_build_object('daily_rate_cents', v_ar, 'days', v_ad, 'total_cents', v_at,
      'authorized_on', la.authorized_on, 'reference', la.reference, 'kind', la.kind, 'recorded_at', la.created_at,
      -- the booking's figures changed somewhere other than an authorization line (an old screen): said, never hidden
      'unrecorded', la.id is null or la.daily_rate_cents is distinct from v_ar or la.days is distinct from v_ad),
    'entered', jsonb_build_object('daily_rate_cents', v_er, 'days', v_ed, 'total_cents', v_ea,
      'source', case when ii.id is null then 'booking' when ii.status = 'draft' then 'draft' when ii.pending is not null then 'next_version' else 'sent' end,
      'invoice_number', ii.invoice_number, 'invoice_status', ii.status),
    'last_sent', case when sv.id is not null then jsonb_build_object('version', sv.version, 'kind', sv.kind, 'sent_at', sv.sent_at,
      'rental_cents', nullif(sl ->> 'amount_cents', '')::numeric::bigint, 'total_cents', (sv.snapshot ->> 'total_cents')::bigint) end,
    'paid_cents', coalesce(ii.paid_cents, 0),
    'difference', jsonb_build_object('daily_rate_cents', v_dr, 'days', v_dd, 'total_cents', v_dt,
      'above_authorized', coalesce(v_dr > 0, false) or coalesce(v_dd > 0, false) or coalesce(v_dt > 0, false)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'daily_rate_cents', a.daily_rate_cents, 'days', a.days, 'total_cents', a.total_cents,
                   'return_at', a.return_at, 'authorized_on', a.authorized_on, 'reference', a.reference, 'note', a.note, 'at', a.created_at,
                   'by', (select coalesce(u.full_name, u.email) from users u where u.id = a.created_by)) order by a.seq)
                   from insurer_authorizations a where a.booking_id = b.id), '[]'::jsonb));
end $$;
revoke all on function app.insurer_rate_compare(uuid) from public, anon, authenticated;
grant execute on function app.insurer_rate_compare(uuid) to service_role;

-- ================================================================ 3. writing: Add, Extend, the claim
-- Add: p as before, plus authorized_on and authorization_reference: the first line.
alter function app.insurer_rental_create(uuid, jsonb) rename to insurer_rental_create_pre6568;
create function app.insurer_rental_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.insurer_rental_create_pre6568(p_by, coalesce(p, '{}'::jsonb) - 'authorized_on' - 'authorization_reference');
begin
  if nullif(v ->> 'booking_id', '') is not null and not exists (select 1 from insurer_authorizations where booking_id = (v ->> 'booking_id')::uuid) then
    perform app.insurer_auth_record(p_by, (v ->> 'booking_id')::uuid, 'initial', coalesce(p, '{}'::jsonb));
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.insurer_rental_create(uuid, jsonb)'::regprocedure, 'app.insurer_rental_create_pre6568(uuid, jsonb)'::regprocedure);

-- Extend: p as before, plus what the insurer authorized with it: authorized_days (the days in all; empty: the days of
-- the new dates when they are more, as before), daily_rate_cents (empty: unchanged), authorized_on, authorization_reference.
-- Every extension adds a line; the invoice's next version follows the new figures.
alter function app.insurer_rental_extend(uuid, jsonb) rename to insurer_rental_extend_pre6568;
create function app.insurer_rental_extend(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(p, '{}'::jsonb);
  v jsonb;
  b bookings;
  v_days integer;
  v_rate bigint;
begin
  begin
    v_days := nullif(btrim(coalesce(q ->> 'authorized_days', '')), '')::integer;
    v_rate := nullif(btrim(coalesce(q ->> 'daily_rate_cents', '')), '')::numeric::bigint;
  exception when others then raise exception 'authorized_days: whole days; daily_rate_cents: the rate a day in cents' using errcode = '22023'; end;
  if v_days is not null and (v_days < 1 or v_days > 400) then raise exception 'authorized_days: 1 to 400' using errcode = '22023'; end if;
  if v_rate is not null and (v_rate < 0 or v_rate > 1000000) then raise exception 'daily_rate_cents: the rate a day in cents' using errcode = '22023'; end if;
  v := app.insurer_rental_extend_pre6568(p_by, q - 'authorized_days' - 'daily_rate_cents' - 'authorized_on' - 'authorization_reference');
  b := app.insurer_booking(q ->> 'booking');
  if (v_days is not null and v_days is distinct from b.insurer_authorized_days) or (v_rate is not null and v_rate is distinct from b.insurer_authorized_daily_rate_cents) then
    update bookings set insurer_authorized_days = coalesce(v_days, insurer_authorized_days),
                        insurer_authorized_daily_rate_cents = coalesce(v_rate, insurer_authorized_daily_rate_cents)
     where id = b.id;
    if exists (select 1 from insurer_invoices where booking_id = b.id) then perform app.draft_insurer_invoice(b.id, p_by); end if;
  end if;
  perform app.insurer_auth_record(p_by, b.id, 'extension', q || jsonb_build_object('authorization_note', q ->> 'reason'));
  return v;
end $$;
select pg_temp.copy_grants('app.insurer_rental_extend(uuid, jsonb)'::regprocedure, 'app.insurer_rental_extend_pre6568(uuid, jsonb)'::regprocedure);

-- The claim: p as before, plus authorized_daily_rate_cents (empty clears it), authorized_on, authorization_reference,
-- authorization_note, record_authorization (true: add a line even when the figures stay). A day, reference or note given
-- also adds a line.
-- A change of the rate or the days adds a line, and the invoice's next version follows.
alter function app.insurer_rental_update(uuid, jsonb) rename to insurer_rental_update_pre6568;
create function app.insurer_rental_update(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(p, '{}'::jsonb);
  b0 bookings;
  b bookings;
  v jsonb;
  v_rate bigint;
begin
  perform app.insurer_assert(p_by);
  b0 := app.insurer_booking(q ->> 'booking');
  if q ? 'authorized_daily_rate_cents' then
    begin v_rate := nullif(btrim(coalesce(q ->> 'authorized_daily_rate_cents', '')), '')::numeric::bigint;
    exception when others then raise exception 'authorized_daily_rate_cents: the rate a day in cents' using errcode = '22023'; end;
    if v_rate is not null and (v_rate < 0 or v_rate > 1000000) then raise exception 'authorized_daily_rate_cents: the rate a day in cents' using errcode = '22023'; end if;
  end if;
  if q ? 'authorized_days' and nullif(btrim(coalesce(q ->> 'authorized_days', '')), '') is not null
     and (q ->> 'authorized_days')::numeric not between 1 and 400 then
    raise exception 'authorized_days: 1 to 400 (empty: not given)' using errcode = '22023';
  end if;
  v := app.insurer_rental_update_pre6568(p_by, q - 'authorized_daily_rate_cents' - 'authorized_on' - 'authorization_reference' - 'authorization_note' - 'record_authorization');
  if q ? 'authorized_daily_rate_cents' and v_rate is distinct from b0.insurer_authorized_daily_rate_cents then
    update bookings set insurer_authorized_daily_rate_cents = v_rate where id = b0.id;
    v := jsonb_set(v, '{changed}', coalesce(v -> 'changed', '[]'::jsonb) || to_jsonb('rate authorized'::text));
  end if;
  select * into b from bookings where id = b0.id;
  if coalesce((q ->> 'record_authorization')::boolean, false)
     or nullif(btrim(coalesce(q ->> 'authorized_on', '')), '') is not null or nullif(btrim(coalesce(q ->> 'authorization_reference', '')), '') is not null
     or nullif(btrim(coalesce(q ->> 'authorization_note', '')), '') is not null
     or b.insurer_authorized_daily_rate_cents is distinct from b0.insurer_authorized_daily_rate_cents or b.insurer_authorized_days is distinct from b0.insurer_authorized_days then
    perform app.insurer_auth_record(p_by, b.id, 'change', q);
    if v -> 'changed' is null or not (v -> 'changed') ? 'authorization' then v := jsonb_set(v, '{changed}', coalesce(v -> 'changed', '[]'::jsonb) || to_jsonb('authorization'::text)); end if;
  end if;
  if b.insurer_authorized_daily_rate_cents is distinct from b0.insurer_authorized_daily_rate_cents or b.insurer_authorized_days is distinct from b0.insurer_authorized_days then
    if exists (select 1 from insurer_invoices where booking_id = b.id) then perform app.draft_insurer_invoice(b.id, p_by); end if;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.insurer_rental_update(uuid, jsonb)'::regprocedure, 'app.insurer_rental_update_pre6568(uuid, jsonb)'::regprocedure);

-- ================================================================ 4. reading: the rental and the report
alter function app.insurer_rental_json(uuid, jsonb) rename to insurer_rental_json_pre6568;
create function app.insurer_rental_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.insurer_rental_json_pre6568(p_user, p);
begin
  return x || jsonb_build_object('rates', app.insurer_rate_compare((x #>> '{booking,id}')::uuid));
end $$;
select pg_temp.copy_grants('app.insurer_rental_json(uuid, jsonb)'::regprocedure, 'app.insurer_rental_json_pre6568(uuid, jsonb)'::regprocedure);

-- p: insurer (id), from and to (pickup day, Toronto), above (true: only rentals entered above what was authorized).
-- The rentals of Insurance replacements, oldest pickup first, each with its booking, claim, invoice and payments.
create function app.insurer_rate_report(p_user uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_from date;
  v_to date;
  v_rows jsonb;
begin
  perform app.insurer_assert(p_user);
  begin
    v_from := nullif(btrim(coalesce(p ->> 'from', '')), '')::date;
    v_to := nullif(btrim(coalesce(p ->> 'to', '')), '')::date;
  exception when others then raise exception 'from, to: days (yyyy-mm-dd)' using errcode = '22023'; end;
  with r as (
    select b.booking_number, b.insurer_claim_number, i.name as insurer, b.pickup_at, b.return_at, b.status, app.insurer_rate_compare(b.id) as c
      from bookings b join insurers i on i.id = b.insurer_id
     where b.bill_to in ('insurer', 'split') and b.insurer_id is not null
       and b.status in ('confirmed', 'on_rent', 'returned', 'closed', 'pending_payment')
       and (nullif(p ->> 'insurer', '') is null or b.insurer_id::text = p ->> 'insurer')
       and (v_from is null or app.local_date(b.pickup_at) >= v_from)
       and (v_to is null or app.local_date(b.pickup_at) <= v_to)
  )
  select coalesce(jsonb_agg(jsonb_build_object('booking_number', r.booking_number, 'claim_number', r.insurer_claim_number, 'insurer', r.insurer,
           'pickup_at', r.pickup_at, 'return_at', r.return_at, 'booking_status', r.status,
           'authorized', r.c -> 'authorized', 'entered', r.c -> 'entered', 'last_sent', r.c -> 'last_sent', 'paid_cents', r.c -> 'paid_cents',
           'difference', r.c -> 'difference', 'authorizations', jsonb_array_length(r.c -> 'history'))
           order by r.pickup_at, r.booking_number), '[]'::jsonb)
    into v_rows
    from r
   where not coalesce((p ->> 'above')::boolean, false) or coalesce((r.c #>> '{difference,above_authorized}')::boolean, false);
  return jsonb_build_object('rows', v_rows, 'count', jsonb_array_length(v_rows), 'from', v_from, 'to', v_to, 'today', app.local_date(now()),
    'insurer', (select i.name from insurers i where i.id::text = nullif(p ->> 'insurer', '')),
    'above_count', (select count(*) from jsonb_array_elements(v_rows) e where (e #>> '{difference,above_authorized}')::boolean),
    'authorized_cents', (select coalesce(sum((e #>> '{authorized,total_cents}')::bigint), 0) from jsonb_array_elements(v_rows) e),
    'entered_cents', (select coalesce(sum((e #>> '{entered,total_cents}')::bigint), 0) from jsonb_array_elements(v_rows) e),
    'paid_cents', (select coalesce(sum((e ->> 'paid_cents')::bigint), 0) from jsonb_array_elements(v_rows) e));
end $$;
revoke all on function app.insurer_rate_report(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_rate_report(uuid, jsonb) to service_role;

-- ================================================================ 5. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6568;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_read' and p_name = 'insurer_rate_report' then
    perform app.door_begin(p_user, p_aal);
    return app.insurer_rate_report(p_user, coalesce(p, '{}'::jsonb));
  end if;
  return app.door_pre6568(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6568(uuid, text, text, text, jsonb)'::regprocedure);
