-- 99: an Admin override passes the owner's Schedule A gate on a pickup or a past trip, and a paid Protection Plan confirms
-- the coverage by itself (migration 5620, REQ-733, REQ-734). Fixtures start with "sg" and "SG". Its own owner, cars and
-- bookings only; it changes no setting.
select test.suite('99 REQ-733 owner sign override');
select set_config('app.paper_fixture', 'on', false);
select test.mk_user('sg_admin', 'admin');
select test.mk_user('sg_fleet', 'va', 'fleet');
select test.mk_owner('sg_o');
select test.mk_vehicle('SGA', 'sg_o');
select test.mk_vehicle('SGB', 'sg_o');
select test.mk_vehicle('SGC', 'sg_o');
select test.mk_renter('sg_r');
create function test.sg_do(p_user text, p jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', 'ops_do', 'handover_override', p) $$;
create function test.sg_at(p_hours int) returns text language sql as $$
  select to_char((now() + make_interval(hours => p_hours)) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;

-- the Jetta of Dec 4: rented while its Schedule A entry waits for the owner; the car is still onboarding
select test.mk_booking('CC-SG1', 'SGA', 'sg_r', test.sg_at(-5), test.sg_at(70), 'confirmed');
select test.mk_booking('CC-SG2', 'SGB', 'sg_r', test.sg_at(-120), test.sg_at(-30), 'confirmed');
update vehicle_schedules set signed_at = null where vehicle_id in (test.id('vehicle:SGA'), test.id('vehicle:SGB'), test.id('vehicle:SGC'));
update vehicles set status = 'onboarding' where id in (test.id('vehicle:SGA'), test.id('vehicle:SGB'), test.id('vehicle:SGC'));

-- ================================================================ 1. the gate is named among the checks
select test.ok('the gate is closed: the car waits for the owner', app.owner_sign_gate(test.id('vehicle:SGA')) like '%waits for the owner''s signature%');
select test.ok('the pickup lists owner_sign with the gate''s words',
  app.handover_blockers(test.id('sg_admin'), test.id('booking:CC-SG1'), 'pickup') @> '[{"code": "owner_sign"}]'
  and (select x ->> 'label' from jsonb_array_elements(app.handover_blockers(test.id('sg_admin'), test.id('booking:CC-SG1'), 'pickup')) x where x ->> 'code' = 'owner_sign') like '%Schedule A%');
select test.eq('the plain words of the check', app.override_label('owner_sign'), 'The owner has not signed the car''s agreement or its Schedule A entry');
select test.throws('outside an override the car still cannot go live', $$update vehicles set status = 'available' where id = test.id('vehicle:SGC')$$, '%waits for the owner''s signature%');

-- ================================================================ 2. an Admin overrides the pickup
create temp table sg_p1 as select test.sg_do('sg_admin', jsonb_build_object('booking', 'CC-SG1', 'kind', 'pickup', 'at', now() - interval '4 hours',
  'reason', 'Rented Dec 4, owner approved recording it')) r;
select test.eq('the pickup is recorded: on rent, the car on rent',
  (select status::text from bookings where id = test.id('booking:CC-SG1')) || '/' || (select status::text from vehicles where id = test.id('vehicle:SGA')), 'on_rent/on_rent');
select test.ok('the override lists owner_sign and keeps the reason', exists (select 1 from booking_overrides where booking_id = test.id('booking:CC-SG1')
  and 'owner_sign' = any (checks) and status = 'used' and reason = 'Rented Dec 4, owner approved recording it'));
select test.ok('in the booking history', exists (select 1 from booking_events where booking_id = test.id('booking:CC-SG1') and kind = 'handover_override'));
select test.ok('the gate stays closed for the owner''s other cars', app.owner_sign_gate(test.id('vehicle:SGC')) is not null);
select test.throws('the next update of another gated car is still refused', $$update vehicles set status = 'available' where id = test.id('vehicle:SGC')$$, '%waits for the owner''s signature%');

-- ================================================================ 3. a past trip on a gated car
create temp table sg_p2 as select test.sg_do('sg_admin', jsonb_build_object('booking', 'CC-SG2', 'kind', 'past_trip', 'pickup_at', now() - interval '120 hours',
  'return_at', now() - interval '30 hours', 'reason', 'Trip happened, never recorded')) r;
select test.eq('the past trip is recorded', (select status::text from bookings where id = test.id('booking:CC-SG2')), 'returned');
select test.ok('its override lists owner_sign', exists (select 1 from booking_overrides where booking_id = test.id('booking:CC-SG2') and 'owner_sign' = any (checks) and status = 'used'));

-- ================================================================ 4. staff still ask an Admin
select test.mk_booking('CC-SG3', 'SGC', 'sg_r', test.sg_at(-2), test.sg_at(40), 'confirmed');
select test.eq('Fleet asks: nothing is recorded until an Admin approves',
  (test.sg_do('sg_fleet', jsonb_build_object('booking', 'CC-SG3', 'kind', 'pickup', 'reason', 'Renter has the car')) ->> 'status')
  || '/' || (select status::text from bookings where id = test.id('booking:CC-SG3')), 'requested/confirmed');

-- ================================================================ 5. the connector tool
select test.eq('override_handover runs the override', app.api_action('override_handover') ->> 'name', 'handover_override');
select test.eq('record_past_trip still does', app.api_action('record_past_trip') ->> 'name', 'handover_override');

-- ================================================================ 6. a paid Protection Plan confirms the coverage
select test.mk_vehicle('SGD', 'sg_o');
select test.mk_booking('CC-SG4', 'SGD', 'sg_r', '2031-04-02 10:00', '2031-04-05 10:00', 'confirmed');
update bookings set coverage_option = 3, coverage_confirmed_at = null where id = test.id('booking:CC-SG4');
select test.ok('without its Protection Plan line nothing is confirmed', (select coverage_confirmed_at is null from bookings where id = test.id('booking:CC-SG4')));
insert into booking_line_items (booking_id, charge_type, unit_amount_cents, amount_cents, hst_applies, revenue_class, charged_to_renter, stage)
values (test.id('booking:CC-SG4'), 'coverage_sold', 4500, 4500, true, 'booking', true, 'booking');
select test.ok('the line on a confirmed booking: the coverage is confirmed', (select coverage_confirmed_at is not null from bookings where id = test.id('booking:CC-SG4')));
select test.eq('with the plan''s proof row and the history line',
  (select count(*) from coverage_proofs where booking_id = test.id('booking:CC-SG4') and coverage_option = 3 and status = 'confirmed' and activation_ref = 'paid') || '/'
  || (select count(*) from booking_events where booking_id = test.id('booking:CC-SG4') and note = 'Protection Plan confirmed: bought and paid with the booking'), '1/1');
select test.ok('the coverage check no longer blocks the pickup',
  not (app.handover_blockers(test.id('sg_admin'), test.id('booking:CC-SG4'), 'pickup') @> '[{"code": "coverage"}]'));
-- not paid yet: not confirmed; confirmed once the booking is
select test.mk_vehicle('SGE', 'sg_o');
select test.mk_booking('CC-SG5', 'SGE', 'sg_r', '2031-05-02 10:00', '2031-05-05 10:00', 'pending_payment');
update bookings set coverage_option = 3 where id = test.id('booking:CC-SG5');
insert into booking_line_items (booking_id, charge_type, unit_amount_cents, amount_cents, hst_applies, revenue_class, charged_to_renter, stage)
values (test.id('booking:CC-SG5'), 'coverage_sold', 4500, 4500, true, 'booking', true, 'booking');
select test.ok('waiting for payment: not confirmed', (select coverage_confirmed_at is null from bookings where id = test.id('booking:CC-SG5')));
select test.eq('another option is never confirmed by itself', app.protection_plan_autoconfirm(test.id('booking:CC-SG1')), false);

select test.finish();
