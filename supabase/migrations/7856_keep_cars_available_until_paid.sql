-- 7856 (Abbas, 2026-12-26): "Never mark a car as unavailable if it just has an offer out. Only mark it as unavailable once
-- the payment comes in." An accepted offer with no money in no longer holds the car anywhere, and accepting one no longer
-- withdraws the other offers on the car. The first to pay gets it: confirming locks the car, the others are pushed back
-- with their email and a To do (app.booking_request_after), and their card authorization is released, not captured.
-- No data is changed and nothing is sent when this is applied.

alter table public.payment_requests add column capturing_at timestamp with time zone;
-- when money (or a card charge now running, or a reported e-Transfer) first came in for a booking; null: none
create function app.booking_money_at(b public.bookings) returns timestamp with time zone
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select least(
    (select min(p.created_at) from payments p where p.booking_id = b.id and p.kind in ('charge', 'hold')
       and (p.status in ('succeeded', 'authorized') or (p.status in ('pending', 'requires_action') and p.created_at > now() - interval '30 minutes'))),
    (select min(q.capturing_at) from payment_requests q where q.booking_id = b.id and q.status = 'open' and q.capturing_at > now() - interval '10 minutes'),
    (select min(m.recorded_at) from manual_payments m where m.booking_id = b.id and m.voided_at is null),
    -- the renter says the e-Transfer is sent and staff have not matched it yet
    (select min(r.created_at) from etransfer_reports r where r.booking_id = b.id and r.status = 'open'))
$$;

-- does the accepted booking take the car: nothing to collect, or money in. The first money wins: when two accepted bookings
-- on the same car and dates both have money, only the earlier one takes it, so it can be confirmed and they never
-- wait on each other (the later one is pushed back then, with a To do).
create function app.booking_money_in(b public.bookings) returns boolean
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(b.renter_due_at_booking_cents, 0) <= 0
      or b.rental_pay_method in ('insurer', 'platform_payout')
      or (app.booking_money_at(b) is not null and not exists (
            select 1 from bookings o where o.vehicle_id = b.vehicle_id and o.id <> b.id and o.status = 'pending_payment' and o.blocks_calendar
               and o.pickup_at < b.return_at and o.return_at > b.pickup_at
               and (app.booking_money_at(o), o.id) < (app.booking_money_at(b), b.id)))
$$;
revoke all on function app.booking_money_at(public.bookings) from public;
revoke all on function app.booking_money_in(public.bookings) from public;
grant execute on function app.booking_money_at(public.bookings) to service_role;
grant execute on function app.booking_money_in(public.bookings) to service_role;

-- every availability check reads "not app.unpaid_hold_over(x)": true now means "accepted and not paid, holds nothing".
-- app.unpaid_hold_until is unchanged: it is still when an unpaid acceptance lapses (app.expire_unpaid).
create or replace function app.unpaid_hold_over(b public.bookings, p_now timestamp with time zone default now()) returns boolean
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select coalesce(b.status = 'pending_payment' and b.booking_type::text <> 'owner' and not coalesce(b.is_placeholder, false)
                  and b.offer_approved_at is not null and not app.booking_money_in(b), false)
$$;
comment on function app.unpaid_hold_until(public.bookings) is 'When an accepted, unpaid card booking lapses (app.expire_unpaid). It does not hold the car in the meantime (7856).';

-- the calendar: a time here means "not paid, lapses then"; none means the booking takes the car
create or replace function app.booking_hold_until(b public.bookings) returns timestamp with time zone
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when b.status = 'offered' then b.offer_expires_at
              when app.unpaid_hold_over(b) then coalesce(app.unpaid_hold_until(b), b.offer_expires_at, b.offer_approved_at) end
$$;

drop trigger bookings_accepted_takes_car on public.bookings;
drop function app.booking_accepted_takes_car();

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_n integer default 1) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_n then raise exception '7856: "%" is not % time(s) in %', p_old, p_n, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the linked calendars (Turo and others) are told a car is busy only for what takes it
select pg_temp.patch_fn('app.calendar_export_ics(text, text, timestamptz)'::regprocedure,
  $o$b.status in ('pending_payment', 'confirmed', 'on_rent')$o$,
  $n$b.status in ('pending_payment', 'confirmed', 'on_rent') and not app.unpaid_hold_over(b)$n$);
-- an owner booking their own car is not refused for a renter who has not paid
select pg_temp.patch_fn('app.owner_booking_blocked(uuid, timestamptz, timestamptz)'::regprocedure,
  $o$b.status::text in ('confirmed', 'on_rent', 'pending_payment', 'awaiting_payment')$o$,
  $n$b.status::text in ('confirmed', 'on_rent', 'pending_payment', 'awaiting_payment') and not app.unpaid_hold_over(b)$n$);
-- the request review's "what else is on these dates"
select pg_temp.patch_fn('app.booking_date_conflicts_pre3810(uuid)'::regprocedure,
  $o$when o.blocks_calendar and o.status in ('pending_payment', 'confirmed', 'on_rent') then 'booked'$o$,
  $n$when app.unpaid_hold_over(o) then 'request'
                          when o.blocks_calendar and o.status in ('pending_payment', 'confirmed', 'on_rent') then 'booked'$n$);
select pg_temp.patch_fn('app.booking_date_conflicts_pre3810(uuid)'::regprocedure,
  $o$and o.blocks_calendar and o.status in ('pending_payment', 'confirmed', 'on_rent')) as x$o$,
  $n$and o.blocks_calendar and o.status in ('pending_payment', 'confirmed', 'on_rent') and not app.unpaid_hold_over(o)) as x$n$);
-- Fleet's board: an unpaid car is free and is nobody's "next" booking
select pg_temp.patch_fn('app.fleet_board(timestamptz)'::regprocedure,
  $o$nb.status::text in ('pending_payment', 'confirmed') and nb.pickup_at > p_now$o$,
  $n$nb.status::text in ('pending_payment', 'confirmed') and nb.pickup_at > p_now and not app.unpaid_hold_over(nb)$n$);
select pg_temp.patch_fn('app.fleet_board(timestamptz)'::regprocedure,
  $o$cb.status::text in ('pending_payment', 'confirmed') and cb.blocks_calendar$o$,
  $n$cb.status::text in ('pending_payment', 'confirmed') and cb.blocks_calendar and not app.unpaid_hold_over(cb)$n$);
-- the availability search's bars say which accepted bookings do not hold the car
select pg_temp.patch_fn('app.fleet_availability(uuid, jsonb)'::regprocedure,
  $o$when b.status::text in ('confirmed', 'pending_payment') then 'booked'$o$,
  $n$when app.unpaid_hold_over(b) then 'offer' when b.status::text in ('confirmed', 'pending_payment') then 'booked'$n$);
select pg_temp.patch_fn('app.fleet_availability(uuid, jsonb)'::regprocedure,
  $o$when b.status::text = 'pending_payment' then 'Booked, payment due'$o$,
  $n$when app.unpaid_hold_over(b) then 'Accepted, not paid (does not hold the car)'
                                     when b.status::text = 'pending_payment' then 'Booked, payment due'$n$);
-- the lapse of an unpaid acceptance no longer speaks of a hold (the text it sends is 7853's)
select pg_temp.patch_fn('app.expire_unpaid(timestamptz, boolean)'::regprocedure,
  'The booking was not paid in time: the hold on the car ended', 'The booking was not paid in time');
select pg_temp.patch_fn('app.expire_unpaid(timestamptz, boolean)'::regprocedure,
  'The hold on the car ended because payment did not come in time. The car is still free: pay to book it.',
  'Payment did not come in time. The car is still free: pay to book it.');
select pg_temp.patch_fn('app.expire_unpaid(timestamptz, boolean)'::regprocedure,
  'Toronto): the hold on the car ended. The car was still free', 'Toronto). The car was still free');
select pg_temp.patch_fn('app.expire_unpaid(timestamptz, boolean)'::regprocedure,
  'Toronto): the hold on the car ended and the booking expired%s.', 'Toronto): the booking expired%s.');
-- A rental pay link never takes money for a car somebody else has. Just before the capture the server asks here: the car
-- is locked, a booking whose car is gone is refused, and a booking that may be charged claims the car, so a second renter
-- asking seconds later is refused before being charged.
alter function public.server_payreq_still_owed(uuid) rename to server_payreq_still_owed_pre7856;
create function public.server_payreq_still_owed(p_id uuid) returns jsonb
    language plpgsql volatile security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  q payment_requests;
  b bookings;
  v jsonb;
begin
  select * into q from payment_requests where id = p_id;
  if q.id is not null and q.status <> 'paid' and q.kind = 'charge' and q.covers in ('rental', 'fees', 'balance') then
    perform 1 from vehicles where id = (select vehicle_id from bookings where id = q.booking_id) for no key update;
    select * into b from bookings where id = q.booking_id;
    if b.status in ('requested', 'offered', 'expired', 'declined')
       or (b.status = 'pending_payment' and b.blocks_calendar and not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id)) then
      return jsonb_build_object('ok', false, 'message', 'This car is no longer held for this link: nothing was charged. Your booking page shows what is next.');
    end if;
  end if;
  v := public.server_payreq_still_owed_pre7856(p_id);
  if b.status = 'pending_payment' and coalesce((v ->> 'ok')::boolean, false) then
    update payment_requests set capturing_at = now() where id = p_id;
  end if;
  return v;
end $$;
revoke all on function public.server_payreq_still_owed(uuid) from public, anon, authenticated;
grant execute on function public.server_payreq_still_owed(uuid) to service_role;
-- staff charging a saved card: the same refusal before the charge
select pg_temp.patch_fn('app.card_charge_begin(uuid, jsonb)'::regprocedure,
  $o$perform app.owner_use_card_guard(p); end if;$o$,
  $n$perform app.owner_use_card_guard(p); end if;
  perform 1 from vehicles where id = (select vehicle_id from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', '')))) for no key update;
  if exists (select 1 from bookings b where (b.id::text = p ->> 'booking' or b.booking_number = upper(btrim(coalesce(p ->> 'booking', ''))))
              and b.status = 'pending_payment' and b.blocks_calendar and not app.vehicle_is_available(b.vehicle_id, b.pickup_at, b.return_at, b.id)) then
    raise exception 'Somebody else has paid for this car on these dates: nothing was charged. Offer another car or other dates' using errcode = '23514';
  end if;$n$);
-- the pushed-back booking's To do says money is in however it came (card, cash, e-Transfer)
select pg_temp.patch_fn('app.booking_request_after()'::regprocedure,
  $o$v_paid := exists (select 1 from payments p where p.booking_id = r.id and p.purpose = 'booking_total'
                           and p.kind = 'charge' and p.status = 'succeeded');$o$,
  $n$v_paid := (select app.booking_money_at(x) is not null from bookings x where x.id = r.id);$n$);
-- a rolling rental's next booking, and the car's own calendar, count an accepted booking only once it is paid
select pg_temp.patch_fn('app.rolling_set(uuid, jsonb)'::regprocedure,
  $o$o.status in ('confirmed', 'on_rent', 'pending_payment') and o.pickup_at >= b.return_at$o$,
  $n$o.status in ('confirmed', 'on_rent', 'pending_payment') and o.pickup_at >= b.return_at and not app.unpaid_hold_over(o)$n$);
select pg_temp.patch_fn('app.vehicle_calendar(uuid, timestamptz, timestamptz)'::regprocedure,
  $o$(b.blocks_calendar and b.status::text in ('pending_payment', 'confirmed', 'on_rent')) as is_blocking$o$,
  $n$(b.blocks_calendar and b.status::text in ('pending_payment', 'confirmed', 'on_rent') and not app.unpaid_hold_over(b)) as is_blocking$n$);
