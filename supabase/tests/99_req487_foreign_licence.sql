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

-- REQ-1434: the moved renter is one signer, not two, and their line says why the booking waits
create function test.f487_agreement(p_booking text) returns void language sql as $$
  insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
  values (test.id('doc:' || p_booking), 'rental_agreement', 'Rental agreement', 'agreements', p_booking || '/ag.pdf', 'application/pdf', 'records_7y', test.id('booking:' || p_booking));
  insert into signature_requests (id, document_id, provider, provider_envelope, status) values (test.id('sr:' || p_booking), test.id('doc:' || p_booking), 'builtin', p_booking, 'sent');
  insert into rental_agreements (id, booking_id, agreement_number, template_version, document_id, document_sha256, signature_request_id, countersigner_name)
  values (test.id('ag:' || p_booking), test.id('booking:' || p_booking), 'RA-' || p_booking, 't', test.id('doc:' || p_booking), repeat('0', 64), test.id('sr:' || p_booking), 'Staff');
  insert into rental_agreement_signers (agreement_id, signer_role, signer_name) values (test.id('ag:' || p_booking), 'renter', 'Test Fay') $$;
create function test.f487_second(p_booking text) returns void language sql as $$
  insert into rental_agreement_signers (agreement_id, signer_role, booking_driver_id, driver_id, signer_name)
  select test.id('ag:' || p_booking), 'additional_driver', d.id, d.driver_id, d.full_name from booking_drivers d
   where d.booking_id = test.id('booking:' || p_booking) and d.driver_id = test.id('driver:f487_fay') $$;
create function test.f487_lines(p_booking text) returns text language sql stable as $$
  select string_agg(signer_role, ',' order by signer_role desc) from rental_agreement_signers where agreement_id = test.id('ag:' || p_booking) $$;
select test.f487_agreement('F487-2');
select test.f487_second('F487-2');
select test.eq('a moved renter gets no second signing line', test.f487_lines('F487-2'), 'renter');
insert into signature_records (id, signature_request_id, signer_role, signer_name, typed_name, document_sha256, consent_text, signed_at)
values (test.id('rec:f487'), test.id('sr:F487-2'), 'renter', 'Test Fay', 'Test Fay', repeat('0', 64), 'x', now());
update rental_agreement_signers set signed_at = now(), signature_record_id = test.id('rec:f487') where agreement_id = test.id('ag:F487-2') and signer_role = 'renter';
select test.ok('the moved renter''s one signature is their acceptance as a driver',
  (select accepted_at is not null from booking_drivers where booking_id = test.id('booking:F487-2') and driver_id = test.id('driver:f487_fay')));
select test.eq('the renter line shows their own licence and why the booking waits',
  (select (g ->> 'driver_id' = test.id('driver:f487_fay')::text)::text || '/' || (g ->> 'outside_ontario')
     from jsonb_array_elements(app.in_person_signing(test.id('f487_admin'), test.id('booking:F487-2')) -> 'signers') g), 'true/NY');
select test.mk_vehicle('F487C', 'f487_o');
select test.mk_booking('F487-3', 'F487C', 'f487_fay', '2031-05-02 10:00', '2031-05-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:F487-3'), test.id('driver:f487_fay'), 'renter', 'Test Fay', date '1990-05-05', 40, '26_plus');
select test.f487_agreement('F487-3');
select test.f487_second('F487-3');
update booking_drivers set role = 'additional' where booking_id = test.id('booking:F487-3');
update booking_drivers set role = 'renter' where booking_id = test.id('booking:F487-3');
select test.eq('main driver again: an old second line is removed', test.f487_lines('F487-3'), 'renter');

-- REQ-1437: the person in front of the staff member, their original licence seen, is the face match
select test.mk_vehicle('F487D', 'f487_o');
select test.mk_booking('F487-4', 'F487D', 'f487_ona', '2031-06-02 10:00', '2031-06-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:F487-4'), test.id('driver:f487_ona'), 'renter', 'Test Ona', date '1990-05-05', 40, '26_plus');
insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
select test.id('doc:f487-' || k), (case k when 'licence_front' then 'id_front' when 'licence_back' then 'id_back' else 'face_photo' end)::document_kind, k, 'identity', 'f487/' || k || '.jpg', 'image/jpeg', 'records_7y', test.id('booking:F487-4')
  from unnest(array['licence_front', 'licence_back', 'selfie']) k;
insert into verification_uploads (booking_id, driver_id, kind, document_id)
select test.id('booking:F487-4'), test.id('driver:f487_ona'), k, test.id('doc:f487-' || k) from unnest(array['licence_front', 'licence_back', 'selfie']) k;
select test.eq('no name read on the photos: a person still says it is a match',
  app.in_person_face_match(test.id('f487_admin'), test.id('booking:F487-4'), test.id('driver:f487_ona'))::text, '0');
select app.licence_read_record(jsonb_build_object('booking_id', test.id('booking:F487-4'), 'driver_id', test.id('driver:f487_ona'), 'side', 'licence_back', 'source', 'barcode',
  'quality', 'ok', 'first_name', 'Test', 'last_name', 'Ona', 'date_of_birth', '1990-05-05', 'licence_number', 'O1234-56789-00505', 'licence_class', 'G', 'expires_on', '2033-05-05', 'issuer', 'ON'));
select app.in_person_face_match(test.id('f487_admin'), test.id('booking:F487-4'), test.id('driver:f487_ona'));
select test.eq('seen in person: the photos are matched, by that staff member',
  (select count(*)::text || '/' || bool_and(reviewed_by = test.id('f487_admin'))::text from verification_uploads where booking_id = test.id('booking:F487-4') and status = 'approved'), '3/true');


-- a main driver added for the moved renter keeps their signing line, although their role is the renter's
select test.mk_vehicle('F487E', 'f487_o');
select test.mk_booking('F487-5', 'F487E', 'f487_fay', '2031-07-02 10:00', '2031-07-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:F487-5'), test.id('driver:f487_fay'), 'additional', 'Test Fay', date '1990-05-05', 40, '26_plus');
select test.f487_agreement('F487-5');
insert into rental_agreement_signers (agreement_id, signer_role, booking_driver_id, driver_id, signer_name, is_primary_driver)
select test.id('ag:F487-5'), 'additional_driver', d.id, d.driver_id, d.full_name, true from booking_drivers d where d.booking_id = test.id('booking:F487-5');
update booking_drivers set role = 'renter' where booking_id = test.id('booking:F487-5');
select test.eq('the main driver''s own line is never removed', (select count(*)::text from rental_agreement_signers where agreement_id = test.id('ag:F487-5') and is_primary_driver), '1');
