-- 6392 (REQ-996, Dec 11 2026): a booking confirmed with nothing paid no longer sends "paid $0.00".
-- CC-10856: an Admin override confirmed the booking and recorded the pickup before the cash payments were entered.
-- The confirm trigger (0023) sent the renter "Confirmed ... your payment went through, Paid: $0.00" and Admins and staff
-- "Confirmed and paid: ... paid $0.00. Start verification". Payments themselves were right ($184.02 + $1,326.21 cash).
-- Now: when a renter booking is confirmed with an amount due and no payment yet, the two paid notices
-- (renter_booking_confirmed, staff_offer_approved_paid) wait. They go out when the first payment succeeds while the
-- booking is still confirmed (same dedupe keys, so never twice). If the car is already out by then, the renter gets the
-- payment receipt instead (0023 sends none for a booking_total payment, because the confirmation carries it).

create or replace function app.booking_paid_cents(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- the same sum the notices print as amount_paid (0023 ntf_booking): rental money paid, less refunds paid
  select coalesce((select sum(p.amount_cents) from payments p
                    where p.booking_id = p_booking and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose <> 'deposit'), 0)
       - coalesce((select sum(f.amount_cents) from refunds f where f.booking_id = p_booking and f.status = 'paid'), 0)
$$;
revoke execute on function app.booking_paid_cents(uuid) from public, anon, authenticated;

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
  if b.status = 'confirmed' then
    perform app.ntf_paid_notices(b.id, b.pickup_at);
  elsif b.status in ('on_rent', 'returned', 'closed') and new.purpose = 'booking_total' and new.renter_id is not null
        and not exists (select 1 from app_events e where e.entity_id = b.id and e.code = 'renter_booking_confirmed') then
    perform app.ntf_emit('renter_payment_receipt', 'payment', new.id, 'succeeded', jsonb_build_object('booking_id', b.id, 'renter_id', new.renter_id));
  end if;
  return null;
end $$;
create trigger payments_confirm_notice after insert or update of status on payments
  for each row execute function app.ntf_payments_confirm_after();
