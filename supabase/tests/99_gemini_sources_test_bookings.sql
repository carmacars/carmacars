-- 99: migration 7219 (REQ-1201): the Gemini studio never offers the check-in or check-out photos of a test or stand-in booking
-- as a source of a car's views (Abbas, Dec 14: an Escalade listing mixed with another car's interior). Fixtures start with "gs19_".
select test.suite('99 gemini sources skip test bookings (7219)');

select test.mk_owner('gs19_olive');
select test.mk_vehicle('gs19_car', 'gs19_olive');
select test.mk_renter('gs19_real', false);
select test.mk_renter('gs19_dummy', false);
update renters set email = 'verify-gs19dummy@carmacars.ca' where id = test.id('renter:gs19_dummy');

select test.mk_booking('GS19-1', 'gs19_car', 'gs19_real', '2026-01-05 10:00', '2026-01-06 10:00');
select test.mk_booking('GS19-2', 'gs19_car', 'gs19_dummy', '2026-01-07 10:00', '2026-01-08 10:00');

set session_replication_role = replica;
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_by_role, performed_at)
values (test.id('gs19_cr1'), test.id('vehicle:gs19_car'), test.id('booking:GS19-1'), 'pickup', 'field', timestamptz '2026-01-05 10:00-05'),
       (test.id('gs19_cr2'), test.id('vehicle:gs19_car'), test.id('booking:GS19-2'), 'pickup', 'field', timestamptz '2026-01-07 10:00-05');
insert into condition_report_photos (condition_report_id, seq, shot, storage_path)
values (test.id('gs19_cr1'), 1, 'front_left', 'bookings/gs19/real-front-left.jpg'),
       (test.id('gs19_cr2'), 1, 'front_left', 'bookings/gs19/dummy-front-left.jpg');
set session_replication_role = origin;

select test.ok('the real booking\'s check-in photo is offered',
  (app.photo_r48_refs(test.id('vehicle:gs19_car'), 'front_left')::text like '%real-front-left.jpg%'));
select test.ok('the test booking\'s check-in photo is never offered',
  (app.photo_r48_refs(test.id('vehicle:gs19_car'), 'front_left')::text not like '%dummy-front-left.jpg%'));
