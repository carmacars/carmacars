-- REQ-1433: a check-in starts from the car's last check-out: the renter sees it, it charges nothing by itself. Fixtures
-- start with "q1433". Fake people, example.test only.
select test.suite('99 req1433 carried check-in');
select test.mk_user('q1433_admin', 'admin');
select test.mk_owner('q1433_o');
select test.mk_vehicle('Q1433A', 'q1433_o');
select test.mk_renter('q1433_old'); select test.mk_renter('q1433_new'); select test.mk_renter('q1433_other');
select test.mk_booking('Q1433-1', 'Q1433A', 'q1433_old', '2031-04-02 10:00', '2031-04-05 10:00', 'closed');
select test.mk_booking('Q1433-2', 'Q1433A', 'q1433_new', '2031-04-08 10:00', '2031-04-12 10:00', 'confirmed');
insert into condition_reports (vehicle_id, booking_id, kind, performed_by, odometer_km, fuel_pct, completed_at)
values (test.id('vehicle:Q1433A'), test.id('booking:Q1433-1'), 'return', test.id('q1433_admin'), 41000, 75, '2031-04-05 10:00-04');

select test.eq('the renter is shown the last check-out, without the earlier booking number',
  (select concat_ws('/', r ->> 'found', r ->> 'odometer_km', r ->> 'fuel_pct', coalesce(r ->> 'booking_number', 'none'))
     from public.server_renter_carry_source(test.id('q1433_new'), test.id('booking:Q1433-2')) r), 'true/41000/75/none');
select test.throws('another renter is not shown it',
  format($$select public.server_renter_carry_source(%L, %L)$$, test.id('q1433_other'), test.id('booking:Q1433-2')), 'renter of the booking');

insert into condition_reports (vehicle_id, booking_id, kind, performed_by, completed_at)
values (test.id('vehicle:Q1433A'), test.id('booking:Q1433-2'), 'pickup', test.id('q1433_admin'), '2031-04-08 10:00-04');
select test.eq('a check-in with no reading says what it starts from',
  (select (notes like '%Starts from the check-out of%41000 km, fuel 75%. The renter has not confirmed it.%')::text
     from condition_reports where booking_id = test.id('booking:Q1433-2') and kind = 'pickup'), 'true');
select test.eq('and writes no reading to the booking, so no km is charged against it',
  (select coalesce(odometer_out_km::text, 'none') from bookings where id = test.id('booking:Q1433-2')), 'none');
