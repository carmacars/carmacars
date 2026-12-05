-- REQ-487: a foreign licence is allowed on an additional driver when the main driver holds an Ontario licence; a main driver
-- with a foreign licence is moved to additional and the booking waits for an Ontario main driver (migration 0602). Fixtures
-- start with "f487". Fake people and numbers, example.test only.
select test.suite('99 req487 foreign licence');
select test.mk_user('f487_admin', 'admin');
select test.mk_owner('f487_o');
select test.mk_vehicle('F487A', 'f487_o'); select test.mk_vehicle('F487B', 'f487_o');
select test.mk_renter('f487_ona'); select test.mk_renter('f487_ned'); select test.mk_renter('f487_fay');
create function test.f487_read(p_booking text, p_driver text, p_issuer text, p_number text) returns jsonb language sql as $$
  select app.licence_read_record(jsonb_build_object('booking_id', test.id('booking:' || p_booking), 'driver_id', test.id('driver:' || p_driver),
    'side', 'licence_back', 'source', 'barcode', 'quality', 'ok', 'last_name', 'Test', 'date_of_birth', '1990-05-05', 'licence_number', p_number,
    'licence_class', 'G', 'expires_on', '2033-05-05', 'issuer', p_issuer)) $$;
create function test.f487_check(p_booking text, p_driver text, p_key text) returns text language sql stable as $$
  select (c ->> 'ok') from jsonb_array_elements(app.licence_checks(test.id('booking:' || p_booking), test.id('driver:' || p_driver))) c where c ->> 'key' = p_key $$;

-- booking F487-1: an Ontario main driver and an additional driver with a New York licence
select test.mk_booking('F487-1', 'F487A', 'f487_ona', '2031-03-02 10:00', '2031-03-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:F487-1'), test.id('driver:f487_ona'), 'renter', 'Test Ona', date '1990-05-05', 40, '26_plus'),
       (test.id('booking:F487-1'), test.id('driver:f487_ned'), 'additional', 'Test Ned', date '1990-05-05', 40, '26_plus');
select test.f487_read('F487-1', 'f487_ona', 'ON', 'T1234-56789-00505');
select test.f487_read('F487-1', 'f487_ned', 'NY', 'N1234567');
select test.eq('additional foreign driver: stays an additional driver, no swap, no Ontario main driver needed',
  (select string_agg(role::text, ',' order by role) from booking_drivers where booking_id = test.id('booking:F487-1')) || '/' || app.primary_ontario_needed(test.id('booking:F487-1'))::text,
  'additional,renter/false');
select test.eq('additional foreign driver: the readiness does not list the Ontario main-driver step',
  (select coalesce(bool_or(m = 'primary_driver_ontario_licence'), false)::text from jsonb_array_elements_text(app.booking_readiness(test.id('booking:F487-1')) -> 'missing') m), 'false');
select test.eq('the Ontario main-driver check is the main driver''s only: it passes for the Ontario main driver and is not asked of the additional driver',
  coalesce(test.f487_check('F487-1', 'f487_ona', 'ontario_primary'), 'none') || '/' || coalesce(test.f487_check('F487-1', 'f487_ned', 'ontario_primary'), 'none'), 'true/none');

-- booking F487-2, made by an Admin on the renter's behalf: a main driver with a New York licence is moved to additional
select test.mk_booking('F487-2', 'F487B', 'f487_fay', '2031-04-02 10:00', '2031-04-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:F487-2'), test.id('driver:f487_fay'), 'renter', 'Test Fay', date '1990-05-05', 40, '26_plus');
update bookings set source = 'staff', created_by = test.id('f487_admin') where id = test.id('booking:F487-2');
select test.f487_read('F487-2', 'f487_fay', 'NY', 'F1234567');
select test.eq('foreign main driver on an Admin booking: moved to additional, the booking needs an Ontario main driver',
  (select role from booking_drivers where booking_id = test.id('booking:F487-2') and driver_id = test.id('driver:f487_fay')) || '/' || app.primary_ontario_needed(test.id('booking:F487-2'))::text, 'additional/true');
update booking_drivers set identity_verified_on = date '2031-03-01' where booking_id = test.id('booking:F487-2');
select test.throws('foreign main driver: pickup is blocked', $$update bookings set status = 'on_rent' where id = test.id('booking:F487-2')$$, 'Primary driver: Ontario licence needed');
