-- 99: the booking's calendar link (migration 0215). Fixtures start with "bcal".
select test.suite('99 booking calendar');
select test.mk_owner('bcal_owner');
select test.mk_vehicle('bcal_car', 'bcal_owner');
select test.mk_renter('bcal_rita');
select test.mk_booking('BCAL-1', 'bcal_car', 'bcal_rita', '2026-12-01 10:00', '2026-12-03 10:00', 'confirmed', 20000);
select test.mk_booking('BCAL-2', 'bcal_car', 'bcal_rita', '2026-12-10 10:00', '2026-12-12 10:00', 'closed', 20000);
select test.eq('a confirmed booking''s calendar facts by its token',
  public.server_booking_calendar((select calendar_token from bookings where booking_number = 'BCAL-1')) ->> 'number', 'BCAL-1');
select test.ok('none once the booking is over', public.server_booking_calendar((select calendar_token from bookings where booking_number = 'BCAL-2')) is null);
select test.ok('the confirmation email carries the calendar link',
  app.notification_payload('renter_booking_confirmed', jsonb_populate_record(null::app_events, jsonb_build_object('id', 1, 'code', 'renter_booking_confirmed', 'entity', 'booking', 'entity_id', test.id('booking:BCAL-1'), 'payload', jsonb_build_object('booking_id', test.id('booking:BCAL-1')))), '{}'::jsonb) ->> 'calendar_url'
    like '%/api/booking-ics/' || (select calendar_token from bookings where booking_number = 'BCAL-1'));
select test.throws('the calendar function is not for the public', $$set local role anon; select public.server_booking_calendar(gen_random_uuid())$$);

-- REQ-925 (6443): the booking confirmation carries the renter's calendar invite itself, so the calendar adds it without a click
select test.eq('the invite is one file, method REQUEST',
  (app.booking_invite_files(test.id('booking:BCAL-1'), 'rita@example.test', 'Rita') -> 0 ->> 'content_type'), 'text/calendar; method=REQUEST; charset=UTF-8');
create function test.bcal_ics() returns text language sql as $$
  select replace(app.booking_invite_files(test.id('booking:BCAL-1'), 'rita@example.test', 'Rita') -> 0 ->> 'content', E'\r\n ', '') $$;   -- unfolded
select test.ok('it has pickup and return with the same ids as the link''s file, and the renter as attendee',
  test.bcal_ics() like '%UID:BCAL-1-pickup@carmacars.ca%' and test.bcal_ics() like '%UID:BCAL-1-return@carmacars.ca%' and test.bcal_ics() like '%mailto:rita@example.test%');
select test.eq('none for a booking that is over', jsonb_array_length(app.booking_invite_files(test.id('booking:BCAL-2'), 'rita@example.test', 'Rita')), 0);

-- REQ-1425 (7797): the car of each booking asked for, for the app's rows; an unknown number gives nothing; the server only
select test.eq('7797: each booking its own car', public.server_booking_cars(array['BCAL-1', 'BCAL-NONE']), jsonb_build_object('BCAL-1', test.id('vehicle:bcal_car')));
select test.ok('7797: the server only', not has_function_privilege('authenticated', 'public.server_booking_cars(text[])', 'execute')
  and not has_function_privilege('anon', 'public.server_booking_cars(text[])', 'execute'));
