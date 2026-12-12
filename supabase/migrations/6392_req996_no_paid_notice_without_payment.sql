-- 6392 (REQ-996, Dec 11 2026): a booking confirmed with nothing paid no longer sends "paid $0.00".
-- CC-10856: an Admin override confirmed the booking and recorded the pickup before the cash payments were entered.
-- The confirm trigger (0023) sent the renter "Confirmed ... your payment went through, Paid: $0.00" and Admins and staff
-- "Confirmed and paid: ... paid $0.00. Start verification". Payments themselves were right ($184.02 + $1,326.21 cash).
-- Now: when a renter booking is confirmed with an amount due and no payment yet, the two paid notices
-- (renter_booking_confirmed, staff_offer_approved_paid) wait. They go out when the first payment succeeds while the
-- booking is still confirmed (same dedupe keys, so never twice). If the car is already out by then, nothing more is sent:
-- the renter has the rental-started email, and 0023's rule stays (a booking_total payment gets no separate receipt).

create or replace function app.booking_paid_cents(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- the same sum the notices print as amount_paid (0023 ntf_booking): rental money paid, less refunds paid
  select coalesce((select sum(p.amount_cents) from payments p
                    where p.booking_id = p_booking and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose <> 'deposit'), 0)
       - coalesce((select sum(f.amount_cents) from refunds f where f.booking_id = p_booking and f.status = 'paid'), 0)
$$;
revoke execute on function app.booking_paid_cents(uuid) from public, anon, authenticated;
grant execute on function app.booking_paid_cents(uuid) to service_role;

create or replace function app.ntf_paid_notices(p_booking uuid, p_pickup_at timestamptz) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  pl jsonb := jsonb_build_object('booking_id', p_booking);
begin
  perform app.ntf_emit('renter_booking_confirmed', 'booking', p_booking, 'confirmed', pl);
  perform app.ntf_emit('staff_offer_approved_paid', 'booking', p_booking, 'confirmed',
    pl || jsonb_build_object('_immediate', p_pickup_at <= now() + make_interval(hours => s.notify_offer_paid_immediate_hours)));
end $$;
revoke execute on function app.ntf_paid_notices(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.ntf_paid_notices(uuid, timestamptz) to service_role;

create or replace function app.ntf_bookings_status_after() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pl jsonb := jsonb_build_object('booking_id', new.id);
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status = 'confirmed' then
    if new.booking_type = 'owner' then
      perform app.ntf_emit('owner_booking_confirmed', 'booking', new.id, 'confirmed', pl);
    else
      perform app.ntf_emit('owner_new_booking', 'booking', new.id, 'confirmed', pl);
      -- 6392: the paid notices only once something is paid, or when the renter pays us nothing for it (insurer, platform)
      if new.bill_to <> 'renter' or new.rental_pay_method in ('insurer', 'platform_payout')
         or coalesce(new.renter_due_at_booking_cents, new.total_due_at_booking_cents, 0) <= 0 or app.booking_paid_cents(new.id) > 0 then
        perform app.ntf_paid_notices(new.id, new.pickup_at);
      else
        -- held: the first payment sends them (only a booking marked here, never one added as a past or manual rental)
        insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
        values (app.uid(), 'paid_notices_held', 'bookings', new.id::text, null, jsonb_build_object('reason', 'confirmed with nothing paid'));
      end if;
    end if;
  elsif new.status = 'on_rent' and new.booking_type <> 'owner' then
    perform app.ntf_emit('renter_rental_started', 'booking', new.id, 'on_rent', pl);
  elsif new.status = 'returned' and new.booking_type <> 'owner' then
    perform app.ntf_emit('renter_return_complete', 'booking', new.id, 'returned', pl);
  end if;
  return null;
end $$;

-- the first payment on a confirmed booking whose paid notices waited sends them (dedupe keys stop a second send)
create or replace function app.ntf_payments_confirm_after() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  if new.booking_id is null or new.status <> 'succeeded' or new.kind not in ('charge', 'capture') or new.purpose = 'deposit' then return null; end if;
  if coalesce(current_setting('app.insurer_payment', true), '') = 'on' then return null; end if;
  select * into b from bookings where id = new.booking_id;
  if b.id is null or b.booking_type = 'owner' or app.booking_paid_cents(b.id) <= 0 then return null; end if;
  if b.status = 'confirmed' and exists (select 1 from audit_log a where a.entity_table = 'bookings' and a.entity_id = b.id::text and a.action = 'paid_notices_held') then
    perform app.ntf_paid_notices(b.id, b.pickup_at);
  end if;
  return null;
end $$;
revoke execute on function app.ntf_payments_confirm_after() from public, anon, authenticated;
grant execute on function app.ntf_payments_confirm_after() to service_role;
create trigger payments_confirm_notice after insert or update of status on payments
  for each row execute function app.ntf_payments_confirm_after();

-- The rental-started email said "Deposit: $500.00 charged on the card ending ----" to CC-10856, who paid no card deposit.
-- Its Deposit line is now one value, deposit_line, that says what really happened: waived, not taken, paid in cash or by
-- e-Transfer, held or charged on a named card, or carried over.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6392: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.ntf_payload_base(text,app_events,jsonb)'::regprocedure,
  $o$  when 'renter_rental_started' then
    x := jsonb_build_object('_url', app.ntf_link('booking', v));$o$,
  $n$  when 'renter_rental_started' then
    select * into dep from deposits where booking_id = v_booking and status not in ('pending', 'failed') order by created_at desc limit 1;
    x := jsonb_build_object('_url', app.ntf_link('booking', v),
      'deposit_line', case
        when dep.id is null and b.deposit_waived_at is not null then 'Waived'
        when dep.id is null then 'Not taken'
        when dep.method = 'offline' then app.fmt_money(dep.amount_cents) || case dep.paid_method when 'cash' then ' paid in cash' else ' paid by e-Transfer' end
        when dep.method = 'carried_over' then app.fmt_money(dep.amount_cents) || ' carried over from your last rental'
        else app.fmt_money(dep.amount_cents) || case dep.method when 'card_hold' then ' held' else ' charged' end
             || coalesce(' on the card ending ' || nullif(v ->> 'card_last4', '----'), ' on your card') end);$n$);
update notification_catalogue set variables = variables || '[{"name": "deposit_line", "type": "string"}]'::jsonb, updated_at = now()
 where code = 'renter_rental_started' and not variables @> '[{"name": "deposit_line"}]'::jsonb;
