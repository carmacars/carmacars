-- 99: an Admin records a pickup or a past trip on a car whose plate is not on file (migration 5621, REQ-775). Fixtures
-- start with "mp" and "MP". Its own owner, cars and bookings only; it changes no setting.
select test.suite('99 REQ-775 admin passes a missing plate');
select set_config('app.paper_fixture', 'on', false);
select test.mk_user('m775_admin', 'admin');
select test.mk_user('m775_fleet', 'va', 'fleet');
select test.mk_owner('mp_o');
select test.mk_vehicle('MPA', 'mp_o');
select test.mk_vehicle('MPB', 'mp_o');
select test.mk_renter('mp_r');
update vehicles set plate = null where id in (test.id('vehicle:MPA'), test.id('vehicle:MPB'));
create function test.mp_do(p_user text, p jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', 'ops_do', 'handover_override', p) $$;
create function test.mp_at(p_hours int) returns text language sql as $$
  select to_char((now() + make_interval(hours => p_hours)) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
select test.mk_booking('CC-MP1', 'MPA', 'mp_r', test.mp_at(-5), test.mp_at(70), 'confirmed');
select test.mk_booking('CC-MP2', 'MPB', 'mp_r', test.mp_at(-120), test.mp_at(-30), 'confirmed');

select test.ok('the pickup lists the plate', app.handover_blockers(test.id('m775_admin'), test.id('booking:CC-MP1'), 'pickup') @> '[{"code": "plate"}]');
select test.ok('a past trip lists it too', app.handover_blockers(test.id('m775_admin'), test.id('booking:CC-MP2'), 'past_trip',
  jsonb_build_object('pickup_at', now() - interval '120 hours', 'return_at', now() - interval '30 hours')) @> '[{"code": "plate"}]');
select test.throws('Fleet cannot pass it', $$select test.mp_do('m775_fleet', jsonb_build_object('booking', 'CC-MP1', 'kind', 'pickup', 'reason', 'Renter has the car'))$$, '%Only an Admin records a car without its plate%');
select test.throws('outside an override the handover is still refused', $$update bookings set status = 'on_rent', handed_over_at = now() where id = test.id('booking:CC-MP1')$$, 'Plate needed%');

-- the Admin records the past trip with no plate; the plate stays missing
create temp table mp_p as select test.mp_do('m775_admin', jsonb_build_object('booking', 'CC-MP2', 'kind', 'past_trip', 'pickup_at', now() - interval '120 hours',
  'return_at', now() - interval '30 hours', 'reason', 'Trip happened, owner says leave the plate blank')) r;
select test.eq('the past trip is recorded', (select status::text from bookings where id = test.id('booking:CC-MP2')), 'returned');
select test.ok('its override lists the plate and keeps the reason', exists (select 1 from booking_overrides where booking_id = test.id('booking:CC-MP2')
  and 'plate' = any (checks) and status = 'used' and reason like '%leave the plate blank%'));
select test.ok('the plate is still missing, and still asked', (select app.plate_needed(v) from vehicles v where v.id = test.id('vehicle:MPB')));

-- the pickup
create temp table mp_q as select test.mp_do('m775_admin', jsonb_build_object('booking', 'CC-MP1', 'kind', 'pickup', 'at', now() - interval '4 hours',
  'reason', 'Renter has the car, owner says leave the plate blank')) r;
select test.eq('the pickup is recorded', (select status::text from bookings where id = test.id('booking:CC-MP1')), 'on_rent');
-- publishing stays refused
select test.eq('not published without its plate', app.listing_auto_publish(test.id('vehicle:MPA')) ->> 'reason', 'Plate needed');
