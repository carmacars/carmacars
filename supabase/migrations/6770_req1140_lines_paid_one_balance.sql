-- REQ-1140 (coordinator for Abbas, Dec 13 2026 03:05 UTC): "recorded payments aren't marking booking invoice lines paid.
-- CC-10856 [person 7]: receipts show $184.02 + $1,326.21 paid Dec 11, but the young driver and Protection Plan lines still
-- show unpaid; CC-10293 and CC-10023 show the same stale unpaid flags. This made a thread text a fully-paid renter a bill."
--
-- Cause: a line is marked paid (booking_line_items.payment_id) only by app.record_booking_payment (3051) at the moment it
-- runs. A payment that settles the booking another way (a card payment, a pay link, an e-Transfer confirmed by Finance, a
-- payment recorded before 3051, a line voided later) never marks the lines, so the connector's get_booking_invoice, which
-- read only that flag, said "unpaid" on a booking the Money tab and the renter page show as paid. get_booking also gave
-- only the total at booking, never what is still owed.
--
-- 1. app.booking_owed_cents(booking): what the renter still owes on the rental and the fees. It is app.money_in_open, the
--    figure the Admin Money tab ("Rental due") and the renter page (renter_balance) already show: one source.
-- 2. app.booking_lines_settle(booking): when nothing is owed and money was paid, every booking line not marked yet is
--    marked paid by the latest payment. Deferred triggers on payments and manual_payments run it at commit, whatever path
--    recorded the money. Safe: an error never blocks the payment.
-- 3. Backfill: every booking with a line not marked and nothing owed is settled.
-- 4. get_booking_invoice: a line is paid when it is marked or nothing is owed on the booking; totals carry paid_cents and
--    owed_cents. get_booking carries owed_cents and paid_cents.
-- 5. cancel_pay_link takes an Airwallex payment intent (int_...), or the booking (and the amount when it has more than one
--    open link). 2923 accepted only Stripe ids (pi_...), so no link could be cancelled after the switch to Airwallex.
-- No applied migration is edited.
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

-- ================================================================ 1. one figure for what is owed
create or replace function app.booking_owed_cents(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(coalesce(app.money_in_open(p_booking), 0), 0)
$$;
revoke all on function app.booking_owed_cents(uuid) from public, anon, authenticated;
grant execute on function app.booking_owed_cents(uuid) to service_role;
comment on function app.booking_owed_cents(uuid) is 'REQ-1140 (6770): what the renter still owes on the rental and the fees: the Money tab, the renter page and the connector all show this figure.';

-- ================================================================ 2. lines marked paid whatever path paid them
create or replace function app.booking_lines_settle(p_booking uuid) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_pay uuid;
  v_n integer := 0;
begin
  if p_booking is null then return 0; end if;
  if not exists (select 1 from booking_line_items l where l.booking_id = p_booking and l.stage = 'booking' and l.voided_at is null
                   and l.charged_to_renter and l.payment_id is null) then
    return 0;
  end if;
  if not exists (select 1 from bookings b where b.id = p_booking and b.status::text in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'closed')) then
    return 0;
  end if;
  if app.booking_owed_cents(p_booking) > 0 then return 0; end if;
  select p.id into v_pay from payments p
   where p.booking_id = p_booking and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose not in ('deposit', 'tip')
     and not exists (select 1 from manual_payments m where m.payment_id = p.id and m.voided_at is not null)
   order by coalesce(p.processed_at, p.created_at) desc limit 1;
  if v_pay is null then return 0; end if;   -- nothing paid (a booking billed to someone else): nothing to mark
  update booking_line_items set payment_id = v_pay
   where booking_id = p_booking and stage = 'booking' and voided_at is null and charged_to_renter and payment_id is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function app.booking_lines_settle(uuid) from public, anon, authenticated;
grant execute on function app.booking_lines_settle(uuid) to service_role;

create or replace function app.booking_lines_settle_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  begin
    perform app.booking_lines_settle(new.booking_id);
  exception when others then
    null;   -- marking lines is bookkeeping: it never blocks the payment
  end;
  return null;
end $$;
revoke all on function app.booking_lines_settle_trg() from public, anon, authenticated;
grant execute on function app.booking_lines_settle_trg() to service_role;

-- at commit, when every row of the payment (the payment, its manual record, the lines it changed) is in place
create constraint trigger payments_lines_settle after insert or update of status on payments
  deferrable initially deferred for each row when (new.status = 'succeeded' and new.booking_id is not null)
  execute function app.booking_lines_settle_trg();
create constraint trigger manual_payments_lines_settle after insert on manual_payments
  deferrable initially deferred for each row when (new.booking_id is not null)
  execute function app.booking_lines_settle_trg();

-- ================================================================ 3. backfill
create temp table req1140_backfill as
select b.booking_number, app.booking_lines_settle(b.id) as lines
  from bookings b
 where exists (select 1 from booking_line_items l where l.booking_id = b.id and l.stage = 'booking' and l.voided_at is null
                 and l.charged_to_renter and l.payment_id is null);
select count(*) filter (where lines > 0) as bookings_settled, coalesce(sum(lines), 0) as lines_marked_paid from req1140_backfill;

-- ================================================================ 4. the connector shows the same figure
create or replace function app.comms_booking_invoice(a jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_b uuid := app.comms_booking(a ->> 'booking');
  v_lines jsonb;
  v_owed bigint;
  v_paid bigint;
begin
  if v_b is null then raise exception 'No booking %', coalesce(a ->> 'booking', '') using errcode = 'P0002'; end if;
  v_owed := app.booking_owed_cents(v_b);
  v_paid := app.booking_paid_cents(v_b);
  select coalesce(jsonb_agg(x.j order by x.ord, x.created_at), '[]'::jsonb) into v_lines from (
    select case when l.charge_type = 'rental_charge' then 0 when l.booking_addon_id is not null or f.family = 'rental' then 1 else 2 end ord, l.created_at,
      jsonb_build_object('id', l.id, 'category', case when l.charge_type = 'rental_charge' then 'base_rate' when l.booking_addon_id is not null or f.family = 'rental' then 'add_on' else coalesce(f.family, 'fee') end,
        'charge_type', l.charge_type, 'label', f.label, 'description', l.description, 'quantity', l.quantity, 'unit_amount_cents', l.unit_amount_cents,
        'amount_cents', l.amount_cents, 'hst_applies', l.hst_applies, 'hst_cents', l.hst_cents, 'total_cents', l.amount_cents + l.hst_cents,
        'stage', l.stage, 'charged_to_renter', l.charged_to_renter, 'created_at', l.created_at,
        -- REQ-1140: marked, or nothing is owed on the booking (the Money tab's figure)
        'paid', l.payment_id is not null or (l.stage = 'booking' and l.charged_to_renter and v_owed = 0 and v_paid > 0)) j
      from booking_line_items l left join fee_types f on f.code = l.charge_type
     where l.booking_id = v_b and l.voided_at is null) x;
  return (select jsonb_build_object('booking', b.booking_number, 'status', b.status,
      'rate', jsonb_build_object('applied', b.rate_applied, 'billable_days', b.billable_days, 'daily_cents', b.daily_rate_cents, 'weekend_cents', b.weekend_rate_cents,
                                 'weekly_cents', b.weekly_rate_cents, 'monthly_cents', b.monthly_rate_cents, 'daily_days', b.daily_days, 'weekend_days', b.weekend_days),
      'lines', v_lines,
      'totals', (select jsonb_build_object(
          'base_rate_cents', coalesce(sum((l ->> 'amount_cents')::bigint) filter (where l ->> 'category' = 'base_rate'), 0),
          'add_ons_cents', coalesce(sum((l ->> 'amount_cents')::bigint) filter (where l ->> 'category' = 'add_on'), 0),
          'fees_cents', coalesce(sum((l ->> 'amount_cents')::bigint) filter (where l ->> 'category' not in ('base_rate', 'add_on')), 0),
          'subtotal_cents', coalesce(sum((l ->> 'amount_cents')::bigint), 0), 'hst_cents', coalesce(sum((l ->> 'hst_cents')::bigint), 0),
          'total_cents', coalesce(sum((l ->> 'total_cents')::bigint), 0),
          'paid_cents', v_paid, 'owed_cents', v_owed) from jsonb_array_elements(v_lines) l),
      'at_booking', jsonb_build_object('subtotal_cents', b.subtotal_at_booking_cents, 'hst_cents', b.hst_at_booking_cents, 'total_cents', b.total_due_at_booking_cents),
      'owed_note', 'owed_cents is what the renter still owes on the rental and the fees, the same figure as the Money tab and the renter page; a line is paid when nothing is owed.')
    from bookings b where b.id = v_b);
end $$;

create or replace function app.api_booking_row(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('booking_number', b.booking_number, 'status', b.status, 'car', app.vehicle_name(b.vehicle_id), 'plate', v.plate,
           'renter', r.legal_name, 'renter_email', r.email, 'renter_phone', r.mobile,
           'pickup_at', b.pickup_at, 'return_at', b.return_at, 'pickup_place', b.pickup_place, 'return_place', b.return_place,
           'total_due_cents', b.total_due_at_booking_cents, 'deposit_cents', b.deposit_cents, 'notes', b.notes, 'request_note', b.request_note,
           -- REQ-1140: what is still owed (the Money tab's figure) and what was paid, so nobody bills a renter who paid
           'owed_cents', app.booking_owed_cents(b.id), 'paid_cents', app.booking_paid_cents(b.id),
           'insurer_claim_number', b.insurer_claim_number, 'insurer_adjuster_name', b.insurer_adjuster_name, 'insurer_adjuster_email', b.insurer_adjuster_email,
           'insurer_adjuster_phone', b.insurer_adjuster_phone, 'marketing_source', b.marketing_source, 'marketing_source_note', b.marketing_source_note,
           'do_not_email', b.do_not_email, 'heard_about', b.heard_about, 'requested_at', b.requested_at, 'confirmed_at', b.confirmed_at,
           'admin_path', '/admin/bookings/' || b.booking_number)
    from bookings b left join renters r on r.id = b.renter_id left join vehicles v on v.id = b.vehicle_id
   where b.id = p_id
$$;

-- ================================================================ 5. cancel_pay_link: an Airwallex id, or the booking
-- the open link a cancel names: by its payment intent (int_ or pi_), else the booking's one open link (of that amount)
create or replace function app.pay_link_to_cancel(p_intent text, p_booking text, p_amount bigint) returns payment_requests
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  q payment_requests;
  v_b uuid;
  v_n integer;
  v_list text;
begin
  if nullif(btrim(coalesce(p_intent, '')), '') is not null then
    if p_intent !~ '^(int|pi)_[A-Za-z0-9_-]{6,}$' then
      raise exception 'payment_intent: the payment intent id of the pay link (int_..., as airwallex_find_payments lists it)' using errcode = '22023';
    end if;
    select * into q from payment_requests where processor_intent_id = p_intent order by created_at desc limit 1;
    if q.id is null then raise exception 'No pay link has the payment intent %', p_intent using errcode = 'P0002'; end if;
    return q;
  end if;
  if nullif(btrim(coalesce(p_booking, '')), '') is null then
    raise exception 'Give the payment intent (int_...) or the booking of the pay link' using errcode = '22023';
  end if;
  select id into v_b from bookings where booking_number = upper(btrim(p_booking));
  if v_b is null then raise exception 'No booking %', p_booking using errcode = 'P0002'; end if;
  select count(*), string_agg(app.fmt_money(amount_cents) || ' (' || covers || ')', ', ' order by created_at) into v_n, v_list
    from payment_requests where booking_id = v_b and status = 'open' and (p_amount is null or amount_cents = p_amount);
  if v_n = 0 then
    raise exception 'Booking % has no open pay link%', upper(btrim(p_booking)), case when p_amount is not null then ' of ' || app.fmt_money(p_amount) else '' end using errcode = 'P0002';
  elsif v_n > 1 then
    raise exception 'Booking % has % open pay links: %. Give amount_cents to choose one', upper(btrim(p_booking)), v_n, v_list using errcode = '22023';
  end if;
  select * into q from payment_requests where booking_id = v_b and status = 'open' and (p_amount is null or amount_cents = p_amount);
  return q;
end $$;
revoke all on function app.pay_link_to_cancel(text, text, bigint) from public, anon, authenticated;
grant execute on function app.pay_link_to_cancel(text, text, bigint) to service_role;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre6770;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  q payment_requests;
  b bookings;
  v_link jsonb;
  v_result jsonb;
  v_target text := left(coalesce(nullif(a ->> 'payment_intent', ''), nullif(a ->> 'booking', ''), p_tool), 200);
begin
  if p_tool <> 'cancel_pay_link' then return app.api_call_pre6770(p_hash, p_tool, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:write', p_tool, a, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  v_args := a - 'confirm' - 'preview_id';
  begin
    if not app.user_is_admin(k.user_id) then raise exception 'Only an Admin cancels a pay link here' using errcode = '42501'; end if;
    q := app.pay_link_to_cancel(v_args ->> 'payment_intent', v_args ->> 'booking', nullif(v_args ->> 'amount_cents', '')::bigint);
    select * into b from bookings where id = q.booking_id;
    v_target := b.booking_number;
    if q.status = 'paid' then
      raise exception 'The pay link for % on % is paid: nothing to cancel. Giving money back is a refund, prepared as an Admin To do', app.fmt_money(q.amount_cents), b.booking_number using errcode = '23514';
    end if;
    if q.status <> 'open' then
      raise exception 'The pay link for % on % is already %', app.fmt_money(q.amount_cents), b.booking_number, q.status using errcode = '23514';
    end if;
    v_link := jsonb_build_object('id', q.id, 'booking_number', b.booking_number, 'kind', q.kind, 'covers', q.covers, 'amount_cents', q.amount_cents,
      'amount', app.fmt_money(q.amount_cents), 'status', q.status, 'channel', q.channel, 'created_at', q.created_at, 'expires_at', q.expires_at,
      'payment_intent', q.processor_intent_id, 'owed_cents', app.booking_owed_cents(b.id));
    if not v_confirm then
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, v_link, v_link || '{"status": "cancelled"}'::jsonb) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'link', v_link,
        'will_do', format('Cancel the open pay link for %s (%s) on booking %s%s. No money moves: it was never paid.',
                          app.fmt_money(q.amount_cents), q.covers, b.booking_number,
                          case when q.processor_intent_id is not null then ', and its payment intent ' || q.processor_intent_id || ' at the card processor' else '' end),
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = nullif(a ->> 'preview_id', '')::uuid for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      if (pv.before ->> 'id')::uuid is distinct from q.id then raise exception 'Another pay link matches now: preview again' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      update payment_requests set status = 'cancelled', last_error = 'Cancelled by an Admin through the connector' where id = q.id and status = 'open';
      perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
        format('Pay link for %s cancelled by an Admin (connector)', app.fmt_money(q.amount_cents)), k.user_id, 'staff',
        jsonb_build_object('payment_request_id', q.id, 'payment_intent', q.processor_intent_id));
      -- run pay_link_cancel: the web layer cancels the payment intent at the processor when there is one
      v_result := jsonb_build_object('done', true, 'run', 'pay_link_cancel', 'payment_intent', q.processor_intent_id, 'booking_number', b.booking_number,
        'cancelled', v_link || '{"status": "cancelled"}'::jsonb, 'charged', false);
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, v_target, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client)
  values (k.id, k.user_id, case when not v_confirm then p_tool || ':preview' else p_tool end, v_target, v_args, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre6770(text, text, jsonb, text)'::regprocedure);
revoke all on function app.api_call_pre6770(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.api_call_pre6770(text, text, jsonb, text) to service_role;
