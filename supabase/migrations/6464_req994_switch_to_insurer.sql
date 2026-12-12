-- 6464 (REQ-994, Abbas Dec 11 2026: "Make sure there is a way to switch a regular request and offer into an insurance
-- replacement."). SCHEMA_MARKER 6464.
-- A request, an offer or an unpaid offer waiting for payment becomes an insurance replacement: Insurance replacements > Add
-- opens with the renter, the car and the dates of that booking filled in (from_booking); the person picks the insurer and
-- types the claim and the billing. On Add, in one transaction, the old booking closes (declined, event switched_to_insurer,
-- which sends the renter nothing) and the insurer rental is made as Add always makes it (5120, 5560, 5674): the renter gets the
-- agreement to sign, Finance and the Admins are told, nothing is sent to the insurer. Who: Admins, Finance and customer
-- service (app.insurer_assert). A booking with money taken is refused: the payment is moved or refunded first.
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

-- the booking's history names the switch (no renter notice listens to this kind)
do $$
declare d text;
begin
  select pg_get_constraintdef(oid) into d from pg_constraint where conrelid = 'booking_events'::regclass and conname = 'booking_events_kind_check';
  if d is not null and d not like '%switched_to_insurer%' then
    if position('ARRAY[' in d) = 0 then raise exception 'booking_events_kind_check is no longer an ARRAY[...] list: add switched_to_insurer by hand (%)', d; end if;
    execute 'alter table booking_events drop constraint booking_events_kind_check';
    execute 'alter table booking_events add constraint booking_events_kind_check ' || replace(d, 'ARRAY[', 'ARRAY[''switched_to_insurer''::text, ');
  end if;
end $$;

-- ================================================================ which booking can switch
-- the booking by id or number, locked; refused with the reason the person reads
create function app.insurer_switch_booking(p_by uuid, p_booking text, p_lock boolean default false) returns bookings
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare b bookings;
begin
  perform app.insurer_assert(p_by);
  if p_lock then
    select * into b from bookings where id::text = p_booking or booking_number = p_booking for update;
  else
    select * into b from bookings where id::text = p_booking or booking_number = p_booking;
  end if;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.booking_type = 'owner' then raise exception 'An Owner Booking cannot become an insurance replacement' using errcode = '23514'; end if;
  if b.status not in ('requested', 'offered', 'pending_payment') then
    raise exception 'Booking % is %: only a request or an offer not yet paid switches to an insurance replacement', b.booking_number, b.status using errcode = '23514';
  end if;
  if b.bill_to in ('insurer', 'split') and b.insurer_id is not null and b.status = 'pending_payment' then
    raise exception 'Booking % is already billed to an insurer: open it from Insurance replacements', b.booking_number using errcode = '23514';
  end if;
  if exists (select 1 from payments p where p.booking_id = b.id and p.kind = 'charge' and p.status = 'succeeded') then
    raise exception 'Booking % has a payment: move or refund it first, then switch', b.booking_number using errcode = '23514';
  end if;
  return b;
end $$;
revoke all on function app.insurer_switch_booking(uuid, text, boolean) from public, anon, authenticated;
grant execute on function app.insurer_switch_booking(uuid, text, boolean) to service_role;

-- what Add fills in: the renter, the car and the dates (Toronto time is the screen's job)
create function app.insurer_switch_source(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings := app.insurer_switch_booking(p_by, coalesce(p ->> 'booking', ''));
  r renters;
begin
  select * into r from renters where id = b.renter_id;
  return jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'status', b.status,
    'renter_name', r.legal_name, 'renter_email', r.email, 'renter_phone', r.mobile,
    'vehicle_id', (select v.id from vehicles v where v.id = b.vehicle_id and not v.outside_fleet),
    'pickup_at', b.pickup_at, 'return_at', b.return_at,
    'insurer_id', b.insurer_id, 'claim_number', b.insurer_claim_number,
    'adjuster_name', b.insurer_adjuster_name, 'adjuster_email', b.insurer_adjuster_email, 'adjuster_phone', b.insurer_adjuster_phone);
end $$;
revoke all on function app.insurer_switch_source(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.insurer_switch_source(uuid, jsonb) to service_role;

-- ================================================================ Add, with from_booking
alter function app.insurer_rental_create(uuid, jsonb) rename to insurer_rental_create_pre6464;
create function app.insurer_rental_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  q jsonb := coalesce(p, '{}'::jsonb);
  b bookings;
  s jsonb;
  v jsonb;
  k text;
  v_note text;
begin
  if nullif(q ->> 'from_booking', '') is null then
    return app.insurer_rental_create_pre6464(p_by, q - 'from_booking');
  end if;
  b := app.insurer_switch_booking(p_by, q ->> 'from_booking', true);
  s := app.insurer_switch_source(p_by, jsonb_build_object('booking', b.id));
  -- what the caller left out comes from the booking (the connector and the app may send only the insurer and claim)
  foreach k in array array['renter_name', 'renter_email', 'renter_phone', 'pickup_at', 'return_at'] loop
    if nullif(q ->> k, '') is null and nullif(s ->> k, '') is not null then q := q || jsonb_build_object(k, s ->> k); end if;
  end loop;
  if nullif(q ->> 'vehicle_id', '') is null and jsonb_typeof(q -> 'car') is distinct from 'object' and nullif(s ->> 'vehicle_id', '') is not null then
    q := q || jsonb_build_object('vehicle_id', s ->> 'vehicle_id');
  end if;
  -- the old booking closes first, so its car and dates are free for the replacement; the renter is told nothing about it
  v_note := 'Switched to an insurance replacement';
  perform app.close_offer(b.id, p_by, v_note, 'withdrawn', 'declined', 'switched_to_insurer', true);
  -- its open pay links stop: the insurer pays the new rental
  update payment_requests set status = 'cancelled', last_error = 'Cancelled: the booking was switched to an insurance replacement'
   where booking_id = b.id and status = 'open';
  v := app.insurer_rental_create_pre6464(p_by, q - 'from_booking');
  -- booking_events is append-only: the old booking's history gets a second line naming the new rental
  perform app.log_booking_event(b.id, 'switched_to_insurer', 'declined', 'declined', null, 'Switched to ' || (v ->> 'booking_number'), p_by, 'staff',
    jsonb_build_object('to_booking', v ->> 'booking_number', 'to_booking_id', v ->> 'booking_id'));
  perform app.log_booking_event((v ->> 'booking_id')::uuid, 'switched_to_insurer', b.status::text, v ->> 'status', null,
    'Switched from ' || b.booking_number, p_by, 'staff', jsonb_build_object('from_booking', b.booking_number, 'from_booking_id', b.id));
  perform app.insurer_log(p_by, (v ->> 'booking_id')::uuid, format('Switched from %s %s (%s closed, the renter was told nothing about it)',
    case b.status when 'requested' then 'request' else 'offer' end, b.booking_number, b.booking_number));
  return v || jsonb_build_object('from_booking', b.booking_number);
end $$;
select pg_temp.copy_grants('app.insurer_rental_create(uuid, jsonb)'::regprocedure, 'app.insurer_rental_create_pre6464(uuid, jsonb)'::regprocedure);

-- ================================================================ the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6464;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name = 'insurer_switch_source' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.insurer_switch_source(p_user, v);
  end if;
  return app.door_pre6464(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6464(uuid, text, text, text, jsonb)'::regprocedure);
