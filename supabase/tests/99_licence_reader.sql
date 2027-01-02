-- 99: the driver's licence reader (migration 0602, docs/changes/2026-11-07-licence-reader.md): each read recorded, the
-- checks (expiry, class, age, the driver's name and date of birth, the Ontario number, front and back, the photo), the
-- driver's empty fields filled, automatic approval when every check passes (off by default), and the main driver's
-- Ontario licence: the swap to additional driver, the pickup blocked, a new main driver, an Admin's undo and override.
-- Fixtures start with "lic"; fake people, fake numbers, example.test only.
select test.suite('99 licence reader');
select test.mk_user('lic_admin', 'admin');
select test.mk_user('lic_sales', 'va', 'sales');
select test.mk_owner('lic_olga');
select test.mk_vehicle('LICCAR', 'lic_olga');
select test.mk_vehicle('LICCAR2', 'lic_olga');
select test.mk_renter('lic_rita');
select test.mk_renter('lic_quinn');
select test.mk_booking('LIC-1', 'LICCAR', 'lic_rita', '2031-03-02 10:00', '2031-03-05 10:00', 'confirmed');
select test.mk_booking('LIC-2', 'LICCAR2', 'lic_quinn', '2031-04-02 10:00', '2031-04-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:LIC-1'), test.id('driver:lic_rita'), 'renter', 'Lic Rita', date '1990-05-05', 40, '26_plus'),
       (test.id('booking:LIC-2'), test.id('driver:lic_quinn'), 'renter', 'Lic Quinn', date '1990-05-05', 41, '26_plus');
update drivers set licence_number = null, licence_class = null, licence_issuer = null, licence_expiry = null where id = test.id('driver:lic_rita');

create or replace function test.lic_read(p_booking text, p_driver text, p jsonb) returns jsonb language sql as $$
  select app.licence_read_record(jsonb_build_object('booking_id', test.id('booking:' || p_booking), 'driver_id', test.id('driver:' || p_driver)) || p) $$;
create or replace function test.lic_check(p_booking text, p_driver text, p_key text) returns text language sql stable as $$
  select (c ->> 'ok') || coalesce(': ' || (c ->> 'detail'), '') from jsonb_array_elements(app.licence_checks(test.id('booking:' || p_booking), test.id('driver:' || p_driver))) c
   where c ->> 'key' = p_key $$;

-- ================================================================ the Ontario number (pure)
select test.eq('Ontario: a letter and 14 digits, the family name''s letter, the date of birth last (month + 50 too)',
  app.ontario_licence_check('R1234-56789-00505', 'Rita', date '1990-05-05')::text || ' ' || app.ontario_licence_check('R1234-56789-05505', 'Rita', date '1990-05-05')::text
  || ' ' || app.ontario_licence_check('X1234-56789-00506', 'Rita', date '1990-05-05')::text || ' ' || app.ontario_licence_check('R1234-5678-00505', 'Rita', date '1990-05-05')::text,
  '{"birth": true, "format": true, "letter": true} {"birth": true, "format": true, "letter": true} {"birth": false, "format": true, "letter": false} {"birth": null, "format": false, "letter": null}');

-- ================================================================ a good Ontario licence: every check passes
create temp table lic_r1 as select test.lic_read('LIC-1', 'lic_rita', '{"side": "licence_back", "source": "barcode", "quality": "ok", "first_name": "Lr", "last_name": "Rita",
  "full_name": "Lic Rita", "date_of_birth": "1990-05-05", "licence_number": "R1234-56789-00505", "licence_class": "G", "issued_on": "2024-05-05",
  "expires_on": "2032-05-05", "issuer": "ON", "country": "CAN"}'::jsonb) r;
select test.ok('the back''s barcode: every check passes', (select (r ->> 'all_pass')::boolean from lic_r1), (select r::text from lic_r1));
select test.eq('the driver''s empty licence fields are filled from the read',
  (select licence_number || '/' || licence_class || '/' || licence_issuer || '/' || licence_expiry from drivers where id = test.id('driver:lic_rita')), 'R1234-56789-00505/G/ON/2032-05-05');
select test.eq('it never names another driver''s fields', (select licence_number from drivers where id = test.id('driver:lic_quinn')), (select 'L' || upper(substr(md5('lic_quinn'), 1, 14))));

update program_settings set licence_auto_approve = false;
-- ================================================================ each flag
select test.lic_read('LIC-1', 'lic_rita', '{"side": "licence_front", "source": "vision", "quality": "blurry", "model": "fake"}'::jsonb);
select test.eq('a blurry front: flagged, a new photo is needed', test.lic_check('LIC-1', 'lic_rita', 'photo'), 'false: The front is blurry: ask the renter for a new photo');
select test.lic_read('LIC-1', 'lic_rita', '{"side": "licence_front", "source": "vision", "quality": "not_licence", "model": "fake"}'::jsonb);
select test.eq('a photo of something else, in words', test.lic_check('LIC-1', 'lic_rita', 'photo'), 'false: The front is not a licence: ask the renter for a new photo');
select test.lic_read('LIC-1', 'lic_rita', '{"side": "licence_front", "source": "vision", "quality": "ok", "last_name": "Rita", "date_of_birth": "1990-05-05",
  "licence_number": "R1234-56789-00599", "expires_on": "2031-03-03", "issuer": "ON", "model": "fake"}'::jsonb);
select test.eq('front and back not the same licence', test.lic_check('LIC-1', 'lic_rita', 'front_back'), 'false');
update licence_reads set expires_on = '2031-03-03' where driver_id = test.id('driver:lic_rita') and source = 'barcode';
select test.eq('expires before the return', test.lic_check('LIC-1', 'lic_rita', 'expiry'), 'false: Expires Mon, Mar 3, 2031, before the return Wed, Mar 5, 2031');
update licence_reads set expires_on = '2031-01-01' where driver_id = test.id('driver:lic_rita') and source = 'barcode';
select test.eq('expired', test.lic_check('LIC-1', 'lic_rita', 'expiry'), 'false: Expired on Wed, Jan 1, 2031');
update licence_reads set licence_class = 'G1' where driver_id = test.id('driver:lic_rita') and source = 'barcode';
select test.eq('a class not accepted', test.lic_check('LIC-1', 'lic_rita', 'class'), 'false: Class G1 (accepted: G, G2)');
update licence_reads set date_of_birth = '2015-05-05' where driver_id = test.id('driver:lic_rita') and source = 'barcode';
select test.ok('under the minimum age at pickup', test.lic_check('LIC-1', 'lic_rita', 'age') like 'false: 15 at pickup');
select test.ok('the date of birth is not the driver''s', test.lic_check('LIC-1', 'lic_rita', 'match') like 'false: Licence %, booking Sat, May 5, 1990');
update licence_reads set date_of_birth = '1990-05-05', last_name = 'Someone' where driver_id = test.id('driver:lic_rita') and source = 'barcode';
select test.eq('the name is not the driver''s', test.lic_check('LIC-1', 'lic_rita', 'match'), 'false: Licence Lic Rita, booking Lic Rita');
update licence_reads set last_name = 'Rita', licence_number = 'R1234-56789-00506' where driver_id = test.id('driver:lic_rita') and source = 'barcode';
select test.eq('the Ontario number does not carry the date of birth', test.lic_check('LIC-1', 'lic_rita', 'ontario_number'), 'false: The last six digits are not the date of birth');

-- ================================================================ REQ-1377 (7669): the website approves a clear licence, on by default (off above and in REQ-1282 and REQ-1291 below: they test the checks themselves)
select test.eq('REQ-1377: on in what ships', (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'licence_auto_approve'), 'true');
select test.throws('only an Admin turns it on', format($$select app.door(%L, 'aal2', 'ops_do', 'licence_settings', '{"auto_approve": true}')$$, test.id('lic_sales')), '');

-- both sides read sharp and whole and every check passing: approved, with no person's name on it
select test.mk_renter('lic_walt');
select test.mk_vehicle('LICCAR4', 'lic_olga');
select test.mk_booking('LIC-4', 'LICCAR4', 'lic_walt', '2031-06-02 10:00', '2031-06-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:LIC-4'), test.id('driver:lic_walt'), 'renter', 'Lic Walt', date '1990-05-05', 41, '26_plus');
insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
values (test.id('doc:lic4f'), 'id_front', 'Licence front', 'identity', 'lic/4f.jpg', 'image/jpeg', 'id_face_90d', test.id('booking:LIC-4')),
       (test.id('doc:lic4b'), 'id_back', 'Licence back', 'identity', 'lic/4b.jpg', 'image/jpeg', 'id_face_90d', test.id('booking:LIC-4'));
insert into verification_uploads (booking_id, driver_id, kind, document_id)
values (test.id('booking:LIC-4'), test.id('driver:lic_walt'), 'licence_front', test.id('doc:lic4f')), (test.id('booking:LIC-4'), test.id('driver:lic_walt'), 'licence_back', test.id('doc:lic4b'));
-- REQ-1047 (6585): the read after a web upload runs once, only on the registered newest file of that side
select test.eq('REQ-1047: due for the uploaded file, not for another path',
  public.server_licence_check_due(test.id('booking:LIC-4'), test.id('driver:lic_walt'), 'licence_front', 'lic/4f.jpg')::text || '/'
  || public.server_licence_check_due(test.id('booking:LIC-4'), test.id('driver:lic_walt'), 'licence_front', 'lic/other.jpg')::text, 'true/false');
select test.ok('REQ-1047: the check is the server''s only', not has_function_privilege('authenticated', 'public.server_licence_check_due(uuid, uuid, text, text)', 'execute'));
select app.door(test.id('lic_admin'), 'aal2', 'admin_do', 'licence_settings', '{"auto_approve": true}');
select test.lic_read('LIC-4', 'lic_walt', '{"side": "licence_back", "source": "barcode", "quality": "ok", "first_name": "Lic", "last_name": "Walt", "date_of_birth": "1990-05-05",
  "licence_number": "W1234-56789-00505", "licence_class": "G", "expires_on": "2033-05-05", "issuer": "ON"}'::jsonb);
select test.eq('one side read: nothing approved yet', (select count(*) from verification_uploads where booking_id = test.id('booking:LIC-4') and status = 'approved'), 0::bigint);
select test.lic_read('LIC-4', 'lic_walt', '{"side": "licence_front", "source": "vision", "quality": "ok", "first_name": "Lic", "last_name": "Walt", "date_of_birth": "1990-05-05", "licence_number": "W1234-56789-00505", "licence_class": "G", "issued_on": "2028-05-05", "expires_on": "2033-05-05", "issuer": "ON", "model": "fake"}'::jsonb);
select test.eq('REQ-1377: both sides read and every check passing: approved by the website, in nobody''s name',
  (select count(*) || '/' || bool_and(reviewed_by is null and auto_approved_at is not null)::text from verification_uploads where booking_id = test.id('booking:LIC-4') and status = 'approved'), '2/true');
select app.door(test.id('lic_admin'), 'aal2', 'admin_do', 'licence_settings', '{"auto_approve": false}');
select test.eq('REQ-1047: once read, not due again (no second model call for the same upload)',
  public.server_licence_check_due(test.id('booking:LIC-4'), test.id('driver:lic_walt'), 'licence_front', 'lic/4f.jpg'), false);

-- ================================================================ REQ-1531 (7954): an additional driver is replaced before the pickup
select test.mk_booking('LIC-R', 'LICCAR4', 'lic_walt', '2031-07-02 10:00', '2031-07-05 10:00', 'confirmed');
update bookings set request_details = '{}'::jsonb where id = test.id('booking:LIC-R');
insert into drivers (id, renter_id, full_name, date_of_birth, email) select test.id('driver:lic_old'), renter_id, 'Old Friend', date '2008-01-05', 'old@example.test' from bookings where id = test.id('booking:LIC-R');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:LIC-R'), test.id('driver:lic_walt'), 'renter', 'Lic Walt', date '1990-05-05', 41, '26_plus'), (test.id('booking:LIC-R'), test.id('driver:lic_old'), 'additional', 'Old Friend', date '2008-01-05', 23, '21_to_25');
select app.sync_booking_price(test.id('booking:LIC-R'));
insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
values (test.id('doc:lic-r'), 'rental_agreement', 'Rental agreement', 'agreements', 'lic/r.pdf', 'application/pdf', 'records_7y', test.id('booking:LIC-R'));
insert into signature_requests (id, document_id, provider, provider_envelope, status) values (test.id('sr:lic-r'), test.id('doc:lic-r'), 'builtin', 'lic-r', 'sent');
insert into rental_agreements (id, booking_id, agreement_number, template_version, document_id, document_sha256, signature_request_id, countersigner_name)
values (test.id('ag:lic-r'), test.id('booking:LIC-R'), 'RA-LIC-R', 't', test.id('doc:lic-r'), repeat('0', 64), test.id('sr:lic-r'), 'Staff');
insert into rental_agreement_signers (agreement_id, signer_role, booking_driver_id, driver_id, signer_name, signer_email)
select test.id('ag:lic-r'), 'additional_driver', d.id, d.driver_id, d.full_name, 'old@example.test' from booking_drivers d where d.booking_id = test.id('booking:LIC-R') and d.role = 'additional';
create temp table lic_r as select total_due_at_booking_cents c from bookings where id = test.id('booking:LIC-R');
create function pg_temp.swap(p_who uuid, p jsonb) returns jsonb language sql as $$ select app.door(p_who, 'aal2', 'ops_do', 'booking_driver_replace', jsonb_build_object('booking', test.id('booking:LIC-R')) || p) $$;
select test.ok('REQ-1531: the old driver is charged as a young additional driver', (select count(*) = 2 from booking_line_items where booking_id = test.id('booking:LIC-R') and driver_id = test.id('driver:lic_old') and voided_at is null));
select test.throws('REQ-1531: the renter cannot call it', format($$select pg_temp.swap(%L, '{"full_name": "New Friend", "date_of_birth": "2007-03-03", "email": "new@example.test", "mobile": "6475550113"}')$$, test.id('lic_walt')), '');
select test.throws('REQ-1531: a date of birth is needed', format($$select pg_temp.swap(%L, '{"full_name": "New Friend", "email": "new@example.test", "mobile": "6475550113"}')$$, test.id('lic_admin')), 'date of birth');
select test.eq('REQ-1531: same age band, same total', (select (r ->> 'new_driver') || '/' || ((r ->> 'total_after_cents')::bigint = (select c from lic_r))::text
  from pg_temp.swap(test.id('lic_admin'), '{"full_name": "New Friend", "date_of_birth": "2007-03-03", "email": "New@Example.test", "mobile": "6475550112"}') r), 'New Friend/true');
select test.eq('REQ-1531: the new driver is on the booking, unchecked; the old one is gone', (select string_agg(full_name || ':' || role || ':' || (identity_verified_on is null)::text, ',' order by role desc) from booking_drivers
  where booking_id = test.id('booking:LIC-R')), 'Lic Walt:renter:true,New Friend:additional:true');
select test.eq('REQ-1531: the fee lines carry the new name', (select count(*) || '/' || bool_and(description not like '%Old Friend%')::text from booking_line_items l join drivers d on d.id = l.driver_id
  where l.booking_id = test.id('booking:LIC-R') and l.voided_at is null and d.full_name = 'New Friend'), '2/true');
select test.eq('REQ-1531: the unsigned signing line is the new driver''s and the old link is dead', (select string_agg(signer_name || ':' || signer_email || ':' || link_version, ',') from rental_agreement_signers
  where agreement_id = test.id('ag:lic-r')), 'New Friend:new@example.test:2');
select app.sync_booking_price(test.id('booking:LIC-R'));
select test.eq('REQ-1531: a later price run changes nothing', (select total_due_at_booking_cents from bookings where id = test.id('booking:LIC-R')), (select c from lic_r));
-- the new one signs, then is replaced by somebody older: the signature stays in the record, the young driver fee goes
insert into signature_records (id, signature_request_id, signer_role, signer_name, typed_name, document_sha256, consent_text, signed_at)
values (test.id('rec:lic-r'), test.id('sr:lic-r'), 'additional_driver', 'New Friend', 'New Friend', repeat('0', 64), 'I agree', now());
update rental_agreement_signers set signed_at = now(), signature_record_id = test.id('rec:lic-r') where agreement_id = test.id('ag:lic-r');
select test.eq('REQ-1531: an older driver costs less', (select ((r ->> 'total_after_cents')::bigint < (r ->> 'total_before_cents')::bigint)::text
  from pg_temp.swap(test.id('lic_admin'), '{"full_name": "Older Friend", "date_of_birth": "1985-03-03", "email": "older@example.test", "mobile": "6475550113"}') r), 'true');
select test.eq('REQ-1531: a given signature is kept, the new driver signs too', (select string_agg(signer_name || ':' || (signed_at is not null)::text, ',' order by signer_name) from rental_agreement_signers
  where agreement_id = test.id('ag:lic-r')), 'New Friend:true,Older Friend:false');
select test.throws('REQ-1531: a higher total waits for the renter''s yes', format($$select pg_temp.swap(%L, '{"full_name": "Third Friend", "date_of_birth": "2007-03-03", "email": "third@example.test", "mobile": "6475550113"}')$$, test.id('lic_admin')), 'Tell the renter');
select test.eq('REQ-1531: nothing changed by the refusal', (select full_name from booking_drivers where booking_id = test.id('booking:LIC-R') and role = 'additional'), 'Older Friend');
select test.throws('REQ-1531: a mobile is needed (and a booking number works)', $$select app.booking_driver_replace(test.id('lic_admin'), jsonb_build_object('booking', (select booking_number from bookings where id = test.id('booking:LIC-R')),
  'full_name', 'Fourth Friend', 'date_of_birth', '1985-03-03', 'email', 'fourth@example.test', 'mobile', '12'))$$, 'mobile number is needed');
-- an offer that is out takes the new total in its next version
select test.mk_renter('lic_offer');
select test.mk_booking('LIC-O', 'LICCAR4', 'lic_offer', '2031-08-02 10:00', '2031-08-05 10:00', 'requested');
update bookings set request_details = '{}'::jsonb where id = test.id('booking:LIC-O');
insert into drivers (id, renter_id, full_name, date_of_birth, email) select test.id('driver:lic_old2'), renter_id, 'Older Pal', date '1980-01-05', 'pal@example.test' from bookings where id = test.id('booking:LIC-O');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:LIC-O'), test.id('driver:lic_offer'), 'renter', 'Lic Offer', date '1990-05-05', 41, '26_plus'), (test.id('booking:LIC-O'), test.id('driver:lic_old2'), 'additional', 'Older Pal', date '1980-01-05', 51, '26_plus');
select app.sync_booking_price(test.id('booking:LIC-O'));
select app.send_offer(test.id('booking:LIC-O'), test.id('lic_admin'));
create temp table lic_o as select (r ->> 'total_after_cents')::bigint > (r ->> 'total_before_cents')::bigint as up
  from app.booking_driver_replace(test.id('lic_sales'), jsonb_build_object('booking', test.id('booking:LIC-O'), 'full_name', 'Young Pal', 'date_of_birth', '2008-01-05', 'email', 'young@example.test', 'mobile', '6475550114', 'fee_agreed', true)) r;
select test.eq('REQ-1531: with an offer out and the renter''s yes, the next version goes with the higher total',
  (select (select up from lic_o)::text || '/' || status::text || '/' || current_offer_version from bookings where id = test.id('booking:LIC-O')), 'true/offered/2');
select test.ok('REQ-1531: the connector tool runs it, and customer service''s agent may use it', app.api_action('replace_driver') ->> 'name' = 'booking_driver_replace'
  and position('replace_driver' in pg_get_functiondef('app.agent_guard_pre7313(text,text,boolean)'::regprocedure)) = 0);

-- ================================================================ the main driver's Ontario licence
select test.lic_read('LIC-2', 'lic_quinn', '{"side": "licence_back", "source": "barcode", "quality": "ok", "last_name": "Quinn", "date_of_birth": "1990-05-05",
  "licence_number": "Q1234567", "licence_class": "D", "expires_on": "2033-01-01", "issuer": "NY", "country": "USA"}'::jsonb);
select test.eq('a main driver with a New York licence becomes an additional driver (the upload and checks kept)',
  (select role from booking_drivers where booking_id = test.id('booking:LIC-2') and driver_id = test.id('driver:lic_quinn')) || '/' || app.primary_ontario_needed(test.id('booking:LIC-2'))::text
  || '/' || (select count(*) from licence_reads where booking_id = test.id('booking:LIC-2'))::text, 'additional/true/1');
select test.eq('the booking says so', (app.booking_readiness(test.id('booking:LIC-2')) ->> 'primary_ontario_needed') || '/' || (app.booking_readiness(test.id('booking:LIC-2')) ->> 'ready_for_handover'), 'true/false');
update booking_drivers set identity_verified_on = date '2031-03-01' where booking_id = test.id('booking:LIC-2');
select test.throws('pickup is blocked until it is met', $$update bookings set status = 'on_rent' where id = test.id('booking:LIC-2')$$, 'Primary driver: Ontario licence needed');
select test.eq('the check line', test.lic_check('LIC-2', 'lic_quinn', 'ontario_primary'), 'false: Issued by NY');
-- REQ-1289 (7422): until a main driver is added, the one person on the booking is priced as the main driver, never as an additional one
select test.eq('REQ-1289: the moved main driver is priced as the main driver',
  (select string_agg(d ->> 'role', ',') from jsonb_array_elements(app.booking_price_spec(test.id('booking:LIC-2')) -> 'drivers') d), 'renter');
-- the renter adds a main driver
select test.throws('the new main driver needs a date of birth', format($$select public.renter_primary_driver_add(%L, %L, '{"full_name": "Ona Main", "email": "ona@example.test"}')$$,
  test.id('booking:LIC-2'), test.id('lic_quinn')), 'date of birth');
-- as a booking from the site (the per-driver fees are charged on those)
update bookings set request_details = '{}'::jsonb where id = test.id('booking:LIC-2') and request_details is null;
create temp table lic_add as select public.renter_primary_driver_add(test.id('booking:LIC-2'), test.id('lic_quinn'),
  '{"full_name": "Ona Main", "email": "ona@example.test", "mobile": "+16475550111", "date_of_birth": "1992-02-02"}') r;
select test.eq('the new main driver is on the booking as the main driver; the first stays as an additional driver',
  (select string_agg(full_name || ':' || role, ',' order by role desc) from booking_drivers where booking_id = test.id('booking:LIC-2')), 'Ona Main:renter,Lic Quinn:additional');
select test.ok('REQ-1289: with a main driver added, the first person is charged as an additional driver',
  exists (select 1 from booking_line_items where booking_id = test.id('booking:LIC-2') and charge_type = 'additional_driver' and voided_at is null));
select test.ok('still needed until their Ontario licence is read', app.primary_ontario_needed(test.id('booking:LIC-2')));
select app.licence_read_record(jsonb_build_object('booking_id', test.id('booking:LIC-2'), 'driver_id', (select (r ->> 'driver_id')::uuid from lic_add),
  'side', 'licence_back', 'source', 'barcode', 'quality', 'ok', 'last_name', 'Main', 'date_of_birth', '1992-02-02', 'licence_number', 'M1234-56789-20202',
  'licence_class', 'G', 'expires_on', '2033-02-02', 'issuer', 'ON'));
select test.eq('the new main driver''s Ontario licence settles it: pickup can go ahead',
  app.primary_ontario_needed(test.id('booking:LIC-2'))::text || '/' || (select state from booking_primary_swaps where booking_id = test.id('booking:LIC-2')), 'false/resolved');

-- the agreement opened after the swap: the account holder signs as the renter, the new main driver on their own link as
-- the primary driver, nobody twice
insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
values (test.id('doc:lic-ag'), 'rental_agreement', 'Rental agreement', 'agreements', 'lic/ag.pdf', 'application/pdf', 'records_7y', test.id('booking:LIC-2'));
insert into signature_requests (id, document_id, provider, provider_envelope, status) values (test.id('sr:lic'), test.id('doc:lic-ag'), 'builtin', 'lic', 'sent');
insert into rental_agreements (id, booking_id, agreement_number, template_version, document_id, document_sha256, signature_request_id, countersigner_name)
values (test.id('ag:lic'), test.id('booking:LIC-2'), 'RA-LIC-2', 't', test.id('doc:lic-ag'), repeat('0', 64), test.id('sr:lic'), 'Staff');
insert into rental_agreement_signers (agreement_id, signer_role, booking_driver_id, driver_id, signer_name)
select test.id('ag:lic'), 'renter', d.id, d.driver_id, d.full_name from booking_drivers d where d.booking_id = test.id('booking:LIC-2') and d.role = 'renter';
insert into rental_agreement_signers (agreement_id, signer_role, booking_driver_id, driver_id, signer_name)
select test.id('ag:lic'), 'additional_driver', d.id, d.driver_id, d.full_name from booking_drivers d where d.booking_id = test.id('booking:LIC-2') and d.role = 'additional';
select test.eq('the agreement: the account holder signs as the renter, the new main driver as the primary driver, nobody twice',
  (select string_agg(signer_role || ':' || coalesce((select full_name from drivers where id = x.driver_id), '?') || ':' || is_primary_driver::text, ',' order by signer_role desc)
     from rental_agreement_signers x where agreement_id = test.id('ag:lic')), 'renter:Lic Quinn:false,additional_driver:Ona Main:true');
-- what the renter sees, and confirms
select test.eq('the renter sees the licence read for them to confirm',
  (select (d ->> 'read') || '/' || coalesce(d ->> 'confirmed_at', 'none') from jsonb_array_elements(public.renter_licence_read(test.id('booking:LIC-1'), test.id('lic_rita')) -> 'drivers') d), 'true/none');
select public.renter_licence_confirm(test.id('booking:LIC-1'), test.id('lic_rita'), test.id('driver:lic_rita'));
select test.ok('confirmed', (select licence_read_confirmed_at is not null from drivers where id = test.id('driver:lic_rita')));
select test.throws('only the booking''s renter', format($$select public.renter_licence_read(%L, %L)$$, test.id('booking:LIC-1'), test.id('lic_quinn')), 'Not permitted');

-- an Admin: undo, or let it go with a reason
select test.mk_renter('lic_ursa');
select test.mk_vehicle('LICCAR3', 'lic_olga');
select test.mk_booking('LIC-3', 'LICCAR3', 'lic_ursa', '2031-05-02 10:00', '2031-05-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:LIC-3'), test.id('driver:lic_ursa'), 'renter', 'Lic Ursa', date '1990-05-05', 41, '26_plus');
select test.lic_read('LIC-3', 'lic_ursa', '{"side": "licence_back", "source": "barcode", "quality": "ok", "last_name": "Ursa", "date_of_birth": "1990-05-05", "issuer": "QC"}'::jsonb);
select test.throws('only an Admin decides', format($$select app.door(%L, 'aal2', 'ops_do', 'primary_swap_decide', %L)$$, test.id('lic_sales'),
  jsonb_build_object('booking', test.id('booking:LIC-3'), 'action', 'undo')), '');
select test.throws('letting it go needs a reason', format($$select app.door(%L, 'aal2', 'admin_do', 'primary_swap_decide', %L)$$, test.id('lic_admin'),
  jsonb_build_object('booking', test.id('booking:LIC-3'), 'action', 'override')), 'Say why');
select app.door(test.id('lic_admin'), 'aal2', 'admin_do', 'primary_swap_decide', jsonb_build_object('booking', test.id('booking:LIC-3'), 'action', 'override', 'reason', 'Moving to Ontario, licence exchange booked'));
select test.eq('overridden: the main driver back, pickup free, never moved again by a later read',
  (select role from booking_drivers where booking_id = test.id('booking:LIC-3') and driver_id = test.id('driver:lic_ursa')) || '/' || app.primary_ontario_needed(test.id('booking:LIC-3'))::text, 'renter/false');
select test.lic_read('LIC-3', 'lic_ursa', '{"side": "licence_front", "source": "vision", "quality": "ok", "last_name": "Ursa", "issuer": "QC"}'::jsonb);
select test.eq('a later read leaves the decision', (select role from booking_drivers where booking_id = test.id('booking:LIC-3') and driver_id = test.id('driver:lic_ursa')), 'renter');

-- REQ-662 (5720): staff (sales here) let one booking keep a licence from outside Ontario, with a reason; undo stays an Admin's
select test.mk_renter('lic_zeke');
select test.mk_vehicle('LICCAR9', 'lic_olga');
select test.mk_booking('LIC-9', 'LICCAR9', 'lic_zeke', '2031-06-02 10:00', '2031-06-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:LIC-9'), test.id('driver:lic_zeke'), 'renter', 'Lic Zeke', date '1990-05-05', 41, '26_plus');
select test.lic_read('LIC-9', 'lic_zeke', '{"side": "licence_back", "source": "barcode", "quality": "ok", "last_name": "Zeke", "date_of_birth": "1990-05-05", "issuer": "QC"}'::jsonb);
select test.throws('staff need a reason to let it go', format($$select app.door(%L, 'aal2', 'ops_do', 'primary_swap_decide', %L)$$, test.id('lic_sales'),
  jsonb_build_object('booking', test.id('booking:LIC-9'), 'action', 'override')), 'Say why');
select app.door(test.id('lic_sales'), 'aal2', 'ops_do', 'primary_swap_decide', jsonb_build_object('booking', test.id('booking:LIC-9'), 'action', 'override', 'reason', 'International licence, agreed with the renter'));
select test.eq('staff let it go: the main driver stays, pickup is free, who and when are recorded',
  (select role from booking_drivers where booking_id = test.id('booking:LIC-9') and driver_id = test.id('driver:lic_zeke')) || '/' || app.primary_ontario_needed(test.id('booking:LIC-9'))::text
  || '/' || (select (decided_by = test.id('lic_sales') and decided_at is not null)::text from booking_primary_swaps where booking_id = test.id('booking:LIC-9')), 'renter/false/true');

-- ================================================================ staff only, the image's retention
select test.ok('signed-in users reach the reads only through the admin policy', (select count(*) = 1 from pg_policies where tablename = 'licence_reads'));
select test.ok('the server''s door is the service key''s', not has_function_privilege('authenticated', 'public.server_licence_read_record(jsonb)', 'execute'));
insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
values (test.id('doc:lic'), 'id_back', 'Licence back', 'identity', 'lic/back.jpg', 'image/jpeg', 'id_face_90d', test.id('booking:LIC-1'));
update licence_reads set document_id = test.id('doc:lic') where booking_id = test.id('booking:LIC-1') and source = 'barcode';
update documents set purged_at = now(), storage_path = null where id = test.id('doc:lic');
select test.eq('the read goes with its image', (select count(*) from licence_reads where document_id = test.id('doc:lic')), 0::bigint);
select test.ok('the audit log never has the number', not exists (select 1 from audit_log where entity_table = 'licence_reads' and (coalesce(before::text, '') || coalesce(after::text, '')) like '%R1234-56789%'));

-- ================================================================ REQ-1282 (7401): the ID check approves clear IDs in the customer service agent's name
select test.mk_user('lic_agent', 'admin');
create temp table lic_ar as select role, user_id, enabled from agent_roles where role = 'cs';
update agent_roles set user_id = test.id('lic_agent'), enabled = true where role = 'cs';
create or replace function test.lic_up(p_n text, p_kind text, p_file text, p_at timestamptz default now() - interval '1 hour') returns uuid language plpgsql as $$
begin
  insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
  values (test.id('doc:' || p_file), case p_kind when 'licence_front' then 'id_front' when 'licence_back' then 'id_back' else 'face_photo' end::document_kind, p_kind, 'identity', 'lic/' || p_file, 'image/jpeg', 'id_face_90d', test.id('booking:' || p_n));
  update verification_uploads set status = 'replaced' where booking_id = test.id('booking:' || p_n) and kind = p_kind and status in ('submitted', 'approved');
  insert into identity_verifications (id, driver_id, booking_id, method) values (test.id('iv:' || p_n), test.id('driver:' || p_n), test.id('booking:' || p_n), 'staff_review')
  on conflict (id) do update set status = 'pending', verified_at = null, verified_by = null;
  insert into verification_uploads (id, booking_id, driver_id, kind, document_id, identity_verification_id, uploaded_at)
  values (test.id('up:' || p_file), test.id('booking:' || p_n), test.id('driver:' || p_n), p_kind, test.id('doc:' || p_file), test.id('iv:' || p_n), p_at);
  return test.id('up:' || p_file);
end $$;
-- a renter with the three photos in and both sides read; p changes what the front says
create or replace function test.lic_id(p_n text, p_front jsonb default '{}') returns void language plpgsql as $$
declare v jsonb := '{"quality": "ok", "source": "vision", "first_name": "Lic", "last_name": "Idee", "full_name": "Lic Idee", "date_of_birth": "1990-05-05", "licence_number": "I1234-56789-00505", "licence_class": "G", "issued_on": "2028-05-05", "expires_on": "2033-05-05", "issuer": "ON"}';
begin
  perform test.mk_renter(p_n);
  perform test.mk_vehicle('CAR' || p_n, 'lic_olga');
  perform test.mk_booking(p_n, 'CAR' || p_n, p_n, '2031-08-02 10:00', '2031-08-05 10:00', 'confirmed');
  insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
  values (test.id('booking:' || p_n), test.id('driver:' || p_n), 'renter', 'Lic Test Idee', date '1990-05-05', 41, '26_plus');
  perform test.lic_up(p_n, 'licence_front', p_n || 'f'), test.lic_up(p_n, 'licence_back', p_n || 'b');
  perform test.lic_read(p_n, p_n, v || '{"side": "licence_back", "source": "barcode"}');
  perform test.lic_read(p_n, p_n, v || '{"side": "licence_front"}' || p_front);
  perform test.lic_up(p_n, 'selfie', p_n || 's');
end $$;
create or replace function test.lic_decide(p_n text, p_face text) returns text language sql as $$
  select app.id_review_record((select d from jsonb_array_elements(app.id_review_claim(10)) d where d ->> 'booking' = test.id('booking:' || p_n)::text) || jsonb_build_object('face', p_face, 'model', 'm1')) ->> 'decision' $$;
create or replace function test.lic_state(p_n text) returns text language sql volatile as $$
  select (select status::text from identity_verifications where id = test.id('iv:' || p_n)) || '/' || (select count(*) from verification_uploads where booking_id = test.id('booking:' || p_n) and status = 'approved')
      || '/' || (select (identity_verified_on is not null)::text from booking_drivers where booking_id = test.id('booking:' || p_n)) $$;

-- the gate: nothing is due or approved before the comparison is proven, and one mismatched pair called "same" closes it
select test.lic_id('LID1');
select test.eq('REQ-1282: not proven, no ID is due', app.id_review_due(10), '[]'::jsonb);
create or replace function test.lic_direct(p_model text) returns text language sql as $$
  select app.id_review_record(jsonb_build_object('booking', test.id('booking:LID1'), 'driver', test.id('driver:LID1'), 'front', test.id('up:LID1f'), 'back', test.id('up:LID1b'),
    'selfie', test.id('up:LID1s'), 'face', 'same', 'model', p_model)) ->> 'decision' $$;
select test.eq('REQ-1282: not proven, a "same" approves nobody', test.lic_direct('m1') || ' ' || test.lic_state('LID1'), 'not_proven pending/0/false');
create temp table lic_m as select 'm1'::text as m;
-- different pairs: the uploads are left empty here, so each row counts as its own pair
create or replace function test.lic_trials(p_kind text, p_n integer, p_answer text) returns void language sql as $$
  insert into id_face_trials (kind, model, answer) select p_kind, 'm1', p_answer from generate_series(1, p_n) $$;
insert into id_face_trials (kind, front_upload, selfie_upload, model, answer) select 'mismatch', test.id('up:LID1f'), test.id('up:LID1s'), 'm1', 'different' from generate_series(1, 80);
select test.lic_trials('match', 10, 'same');
select test.ok('REQ-1282: the same pair tried 80 times counts once', not app.id_face_proven('m1'));
delete from id_face_trials where kind = 'mismatch';
select test.lic_trials('mismatch', 59, 'different'), test.lic_trials('mismatch', 20, 'no_answer');
select test.ok('REQ-1282: 59 answered mismatched pairs are not enough', not app.id_face_proven((select m from lic_m)));
select test.lic_trials('mismatch', 1, 'same');
select test.ok('REQ-1282: one mismatched pair called the same person closes it', not app.id_face_proven((select m from lic_m)));
update id_face_trials set answer = 'different' where kind = 'mismatch' and answer = 'same';
select test.ok('REQ-1282: proven for the model that was tried', app.id_face_proven((select m from lic_m)) and not app.id_face_proven('another model'));
select test.eq('REQ-1282: an answer of another model approves nobody', test.lic_direct('another model') || ' ' || test.lic_state('LID1'), 'not_proven pending/0/false');
select test.eq('REQ-1282: a clear ID is approved', test.lic_decide('LID1', 'same') || ' ' || test.lic_state('LID1'), 'approved verified/3/true');
select test.ok('REQ-1282: in the agent''s name', (select bool_and(reviewed_by = test.id('lic_agent')) from verification_uploads where booking_id = test.id('booking:LID1') and status = 'approved'));
-- the Dec 12 case: a new selfie after the approval
select test.lic_up('LID1', 'selfie', 'LID1s2');
select test.eq('REQ-1282: a new selfie after the approval is checked again, not left pending', test.lic_decide('LID1', 'same') || ' ' || test.lic_state('LID1'), 'approved verified/3/true');

-- nothing but a certain "same" approves, and a licence that is not clear is never approved whatever the face says
select test.lic_id('LID2');
select test.eq('REQ-1282: another face goes to a person', test.lic_decide('LID2', 'different') || ' ' || test.lic_state('LID2'), 'person pending/0/false');
select test.ok('REQ-1282: the To do says why', (select detail like '%different person%' from tasks where dedupe_key = 'verify_renter:' || test.id('booking:LID2') and status = 'open'));
select test.eq('REQ-1282: decided once for the same photos', (select count(*)::integer from jsonb_array_elements(app.id_review_due(10)) d where d ->> 'booking' = test.id('booking:LID2')::text), 0);
select test.lic_id('LID3');
select test.eq('REQ-1282: unsure goes to a person', test.lic_decide('LID3', 'unsure') || ' ' || test.lic_state('LID3'), 'person pending/0/false');
select test.lic_id('LID4', '{"licence_number": "I1234-56789-10505"}');
select test.eq('REQ-1282: two different numbers', test.lic_decide('LID4', 'same') || ' ' || test.lic_state('LID4'), 'person pending/0/false');
select test.lic_id('LID5', '{"expires_on": "2031-08-05"}');
select test.eq('REQ-1282: a licence ending on the return day', test.lic_decide('LID5', 'same') || ' ' || test.lic_state('LID5'), 'person pending/0/false');
select test.lic_id('LID6');
update booking_drivers set full_name = 'Sam Idee' where booking_id = test.id('booking:LID6');
select test.eq('REQ-1282: a relative''s licence (the same last name)', test.lic_decide('LID6', 'same') || ' ' || test.lic_state('LID6'), 'person pending/0/false');
-- a front that was replaced: the read of the old one does not count
select test.lic_id('LID7');
select test.lic_up('LID7', 'licence_front', 'LID7f2');
create or replace function test.lic_missed(p_n text) returns integer language sql volatile as $$
  select count(*)::integer from jsonb_array_elements(public.server_licence_read_due(10)) d where d ->> 'upload' = test.id('up:' || p_n)::text $$;
select test.eq('REQ-1282: 7409: a photo never read is read first, once in 10 minutes', test.lic_missed('LID7f2') || '/' || test.lic_missed('LID7f2') || '/' ||
  (select count(*) from jsonb_array_elements(app.id_review_due(10)) d where d ->> 'booking' = test.id('booking:LID7')::text), '1/0/0');
update licence_read_tries set tries = 3, tried_at = now() - interval '11 minutes' where upload_id = test.id('up:LID7f2');
select test.eq('REQ-1282: 7409: three tries at most', test.lic_missed('LID7f2'), 0);
-- 7734 (REQ-1377): a model that is down or out of allowance never uses up a try
update documents set sha256 = repeat('b', 64) where id = (select document_id from verification_uploads where id = test.id('up:LID7f2'));
create or replace function test.lic_no_read(p_n text, p_side text, p_error text) returns text language sql volatile as $$
  select public.server_licence_read_record(jsonb_build_object('booking_id', test.id('booking:' || p_n), 'driver_id', test.id('driver:' || p_n), 'side', p_side,
    'source', 'none', 'quality', 'unreadable', 'call_only', true, 'error', p_error, 'sha256', repeat('b', 64)))::text $$;
select test.lic_no_read('LID7', 'licence_front', 'unavailable');
select test.eq('REQ-1377: 7734: no answer from the model gives the try back, and waits an hour', (select tries || '/' || (tried_at > now() + interval '40 minutes') from licence_read_tries where upload_id = test.id('up:LID7f2')) || '/' || test.lic_missed('LID7f2'), '2/true/0');
update licence_read_tries set tries = 3 where upload_id = test.id('up:LID7f2');
select test.lic_no_read('LID7', 'licence_front', 'invalid_output');
select test.eq('REQ-1377: 7734: a photo the model could not read counts', (select tries from licence_read_tries where upload_id = test.id('up:LID7f2')), 3);
select test.eq('REQ-1282: a new front that was not read', test.lic_decide('LID7', 'same') || ' ' || test.lic_state('LID7'), 'person pending/0/false');
select test.lic_read('LID7', 'LID7', '{"side": "licence_front", "quality": "ok", "source": "vision", "first_name": "Lic", "last_name": "Idee", "full_name": "Lic Idee", "date_of_birth": "1990-05-05", "licence_number": "I1234-56789-00505", "licence_class": "G", "expires_on": "2033-05-05", "issuer": "ON"}');
update id_reviews set created_at = created_at - interval '11 minutes' where booking_id = test.id('booking:LID7');
select test.eq('REQ-1282: 7409: a read that comes later is decided again, once', test.lic_decide('LID7', 'same') || ' ' || test.lic_state('LID7'), 'approved verified/3/true');
select test.lic_id('LID13');
select test.lic_decide('LID13', 'different');
select test.lic_read('LID13', 'LID13', '{"side": "licence_back", "quality": "ok", "source": "barcode", "licence_number": "I1234-56789-00505"}');
update licence_reads set created_at = now() + interval '1 minute' where booking_id = test.id('booking:LID13') and side = 'licence_back';
select test.eq('REQ-1282: 7409: another face stays with the person', (select count(*)::integer from jsonb_array_elements(app.id_review_due(10)) d where d ->> 'booking' = test.id('booking:LID13')::text), 0);
update licence_read_tries set tries = 3 where upload_id = test.id('up:LID7f2');
update bookings set pickup_at = now() + interval '2 hours', return_at = now() + interval '2 hours' + (return_at - pickup_at) where id = test.id('booking:LID7');
select test.lic_no_read('LID7', 'licence_front', 'unavailable');
select test.eq('REQ-1377: 7734: close to the pickup a person takes over', (select tries from licence_read_tries where upload_id = test.id('up:LID7f2')), 3);
-- 7736 (REQ-1377): the day's AI amount is used up: one To do on the website list, closed by the next read
select test.lic_no_read('LID7', 'licence_front', 'allowance'), test.lic_no_read('LID7', 'licence_front', 'allowance');
select test.eq('REQ-1377: 7736: licences that wait for the day''s AI amount are shown once', (select count(*) || '/' || min(queue) from tasks where dedupe_key = 'licences_wait_for_ai' and status = 'open'), '1/tech');
select app.licence_read_record(jsonb_build_object('booking_id', test.id('booking:LID7'), 'driver_id', test.id('driver:LID7'), 'side', 'licence_front', 'source', 'vision', 'quality', 'unreadable', 'model', 'm'));
select test.eq('REQ-1377: 7736: and closed when a licence is read again', (select count(*)::integer from tasks where dedupe_key = 'licences_wait_for_ai' and status = 'open'), 0);
delete from app.ai_served where at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
insert into app.ai_served (purpose, provider, ok, ms, usd) values ('handover_sort', 'workers_ai', true, 1, 0.043);
select test.eq('REQ-1377: 7736: background reads keep going below their part of the day', app.ai_spend() ->> 'day_share_used', 'false');
insert into app.ai_served (purpose, provider, ok, ms, usd) values ('licence_read', 'workers_ai', true, 1, 0.002);
select test.eq('REQ-1377: 7736: and stop at it', app.ai_spend() ->> 'day_share_used', 'true');
-- 7734 (REQ-1377): a back read without its barcode is handed out once more, for the barcode only, and holds nothing up
insert into licence_read_tries (upload_id, tries, tried_at, again) values (test.id('up:LID13b'), 0, now() - interval '11 minutes', true);
select test.eq('REQ-1377: 7734: the barcode is tried once more, once', (select d ->> 'again' from jsonb_array_elements(public.server_licence_read_due(10)) d where d ->> 'upload' = test.id('up:LID13b')::text)
  || '/' || app.licence_read_open(test.id('up:LID13b')) || '/' || test.lic_missed('LID13b'), 'true/false/0');
update licence_read_tries set tried_at = now() - interval '11 minutes' where upload_id = test.id('up:LID13b');
select test.eq('REQ-1377: 7734: and never a second time', test.lic_missed('LID13b'), 0);
select test.lic_id('LID12');
select test.lic_up('LID12', 'licence_front', 'LID12f2');
update bookings set handed_over_at = now() where id = test.id('booking:LID12');
select test.eq('REQ-1282: 7409: never once the car is handed over', test.lic_missed('LID12f2'), 0);
-- no answer: asked again later, then a person
select test.lic_id('LID8');
select test.eq('REQ-1282: no answer never approves and is asked again', test.lic_decide('LID8', 'no_answer') || ' ' || test.lic_state('LID8'), 'retry pending/0/false');
select test.eq('REQ-1282: photos changed during the check: nothing is decided', app.id_review_record(jsonb_build_object('booking', test.id('booking:LID8'), 'driver', test.id('driver:LID8'),
  'front', test.id('up:LID8f'), 'back', test.id('up:LID8b'), 'selfie', test.id('up:LID1s'), 'face', 'same')) ->> 'decision', 'changed');
update id_reviews set created_at = now() - interval '11 minutes' where booking_id = test.id('booking:LID8');
select test.eq('REQ-1282: a second try', test.lic_decide('LID8', 'no_answer'), 'retry');
update id_reviews set created_at = now() - interval '11 minutes' where booking_id = test.id('booking:LID8');
select jsonb_array_length(app.id_review_claim(10));   -- the third run dies before it answers
update id_reviews set created_at = now() - interval '11 minutes' where booking_id = test.id('booking:LID8');
select app.id_review_claim(10);
select test.eq('REQ-1282: 3 tries without an answer, then a person', (select string_agg(decision, ',' order by decision) from id_reviews where booking_id = test.id('booking:LID8')), 'person,retry,retry,retry');
-- a read of the old front that ends after the new front came belongs to the old one
select test.lic_id('LID9');
update documents set sha256 = repeat('a', 64) where id = test.id('doc:LID9f');
select test.lic_up('LID9', 'licence_front', 'LID9f2');
update documents set sha256 = repeat('b', 64) where id = test.id('doc:LID9f2');
select test.lic_read('LID9', 'LID9', jsonb_build_object('side', 'licence_front', 'quality', 'ok', 'source', 'vision', 'licence_number', 'I1234-56789-00505', 'sha256', repeat('a', 64)));
select test.ok('REQ-1282: a late read is not the new photo''s', not exists (select 1 from licence_reads where upload_id = test.id('up:LID9f2')));
-- the front sent as the back, and an older barcode that says another class than the licence on file now
select test.lic_id('LID10');
update licence_reads set source = 'vision' where upload_id = test.id('up:LID10b');
select test.eq('REQ-1282: the front sent twice', test.lic_decide('LID10', 'same') || ' ' || test.lic_state('LID10'), 'person pending/0/false');
select test.lic_id('LID11');
select test.lic_up('LID11', 'licence_back', 'LID11b2');
select test.lic_read('LID11', 'LID11', '{"side": "licence_back", "quality": "ok", "source": "vision", "licence_number": "I1234-56789-00505", "licence_class": "G1"}');
select test.eq('REQ-1282: an old barcode does not vouch for a new licence', test.lic_decide('LID11', 'same') || ' ' || test.lic_state('LID11'), 'person pending/0/false');
-- a new selfie: the To do keeps one line for the driver
select test.lic_up('LID3', 'selfie', 'LID3s2');
select test.lic_decide('LID3', 'different');
select test.eq('REQ-1282: one line for each driver, the newest', (select regexp_count(detail, 'a person must look') || '/' || (detail like '%different person%') from tasks where dedupe_key = 'verify_renter:' || test.id('booking:LID3')), '1/true');
-- the pairs it is tried on: two people whose IDs a person approved give their own pair and the crossed ones
select test.lic_id('LT1'), test.lic_id('LT2');
update booking_drivers set full_name = 'Other Person', date_of_birth = date '1991-01-01', licence_number = 'P0000-00000-10101' where booking_id = test.id('booking:LT2');
select app.review_verification_upload(u.id, test.id('lic_admin'), true, null) from verification_uploads u where u.booking_id in (test.id('booking:LT1'), test.id('booking:LT2')) and u.status = 'submitted' order by u.uploaded_at, u.id;
select test.ok('REQ-1282: a claimed pair is not given out twice', (select jsonb_array_length(app.id_face_trial_claim(1))) = 1
  and not exists (select 1 from id_face_trials t, jsonb_array_elements(app.id_face_trial_due(20)) d where t.front_upload = (d ->> 'front')::uuid and t.selfie_upload = (d ->> 'selfie')::uuid and t.answer = 'no_answer'));
delete from id_face_trials where answer = 'no_answer' and front_upload is not null;
create temp table lic_t as select x ->> 'kind' as kind, (x ->> 'front')::uuid as f, (x ->> 'selfie')::uuid as s from generate_series(1, 1) g, jsonb_array_elements(app.id_face_trial_due(20)) x;
select test.ok('REQ-1282: a mismatched pair is never one person''s own', not exists (select 1 from lic_t t join verification_uploads a on a.id = t.f join verification_uploads b on b.id = t.s
  where t.kind = 'mismatch' and a.driver_id = b.driver_id) and not exists (select 1 from lic_t t join verification_uploads a on a.id = t.f join verification_uploads b on b.id = t.s where t.kind = 'match' and a.driver_id <> b.driver_id));
select test.ok('REQ-1282: an ID the agent approved proves nothing', not exists (select 1 from lic_t t join verification_uploads a on a.id in (t.f, t.s) where a.reviewed_by = test.id('lic_agent')));
select test.ok('REQ-1282: the crossed pair is tried', exists (select 1 from lic_t where kind = 'mismatch'));
-- 7408: the comparison failed: the licence is checked and a person compares the face; nothing is approved
select test.lic_trials('mismatch', 1, 'same');
select test.lic_id('LF1'), test.lic_id('LF2', '{"licence_number": "Z9999-99999-90505"}');
select test.eq('REQ-1282: a failed comparison is not asked', (select count(*)::integer from jsonb_array_elements(app.id_review_claim(10)) d where d ->> 'booking' in (test.id('booking:LF1')::text, test.id('booking:LF2')::text)), 0);
select test.eq('REQ-1291: a clear licence approves nobody and leaves no To do: the face is compared at the handover', test.lic_state('LF1') || ' ' || app.licence_clear(test.id('booking:LF1')) || ' '
  || (select count(*) from tasks where dedupe_key = 'verify_renter:' || test.id('booking:LF1') and status in ('open', 'in_progress', 'waiting')), 'pending/0/false true 0');
select test.eq('REQ-1282: what is wrong on the licence is said too', test.lic_state('LF2') || ' ' || (select (detail like '%number does not fit%Compare the selfie%')::text from tasks where dedupe_key = 'verify_renter:' || test.id('booking:LF2') and status = 'open'), 'pending/0/false true');
select test.lic_up('LF1', 'selfie', 'LF1s2');
select test.eq('REQ-1282: a "same" of the failed model approves nobody', (app.id_review_record(jsonb_build_object('booking', test.id('booking:LF1'), 'driver', test.id('driver:LF1'), 'front', test.id('up:LF1f'), 'back', test.id('up:LF1b'), 'selfie', test.id('up:LF1s2'), 'face', 'same', 'model', 'm1')) ->> 'decision') || ' ' || test.lic_state('LF1'), 'person pending/0/false');
select test.eq('REQ-1282: no more pairs are sent to a failed model', app.id_face_trial_due(20), '[]'::jsonb);
delete from id_face_trials where kind = 'mismatch' and answer = 'same';
-- the switch, and who may call it
update agent_roles set enabled = false where role = 'cs';
select test.eq('REQ-1282: the agent switched off: nothing is due', app.id_review_due(10), '[]'::jsonb);
update agent_roles set enabled = true where role = 'cs';
select test.ok('REQ-1282: the server''s only', not has_function_privilege('authenticated', 'public.server_id_review_record(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.server_id_review_record(jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.server_id_review_due(integer)', 'execute'));
insert into api_keys (user_id, name, key_hash, prefix, scopes) values (test.id('lic_agent'), 'lic agent', repeat('7', 64), 'cc_lic', array['admin:write']);
select test.ok('REQ-1282: review_document is refused to an agent''s key', app.agent_guard(repeat('7', 64), 'review_document', true) like 'This tool is not allowed for an agent%');

-- the pickup is near and the ID still waits: an urgent To do, and one alert before the pickup (REQ-1529: it rang every 10 minutes)
select app.id_pickup_sweep(timestamptz '2031-08-02 07:30 America/Toronto');
select test.eq('REQ-1282: 2.5 hours before the pickup, no alert yet', (select count(*)::integer from tasks where task_type = 'renter_id_pickup'), 0);
select app.id_pickup_sweep(timestamptz '2031-08-02 08:31 America/Toronto');
select app.id_pickup_sweep(timestamptz '2031-08-02 08:35 America/Toronto');
select app.id_pickup_sweep(timestamptz '2031-08-02 08:42 America/Toronto');
select test.eq('REQ-1282: within 2 hours, urgent, one alert',
  (select priority || '/' || queue from tasks where task_type = 'renter_id_pickup' and booking_id = test.id('booking:LID2'))
  || '/' || (select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'renter_waiting_at_pickup' and payload ->> 'booking_id' = test.id('booking:LID2')::text), 'urgent/cs/1');
select app.review_verification_upload(u.id, test.id('lic_admin'), true, null) from verification_uploads u where u.booking_id = test.id('booking:LID2') and u.status = 'submitted';
select app.id_pickup_sweep(timestamptz '2031-08-02 08:55 America/Toronto');
select test.eq('REQ-1282: a person decided: it closes', (select status || '/' || completion_note from tasks where task_type = 'renter_id_pickup' and booking_id = test.id('booking:LID2')), 'done/The ID was decided');
update agent_roles a set user_id = r.user_id, enabled = r.enabled from lic_ar r where a.role = r.role;

-- ================================================================ REQ-1291 (7428): the renter is asked for the exact thing, the face is compared at the handover, an Admin sees exceptions only
create or replace function test.lic_ask(p_n text, p_front jsonb, p_back jsonb default null) returns text language plpgsql as $$
begin
  perform test.lic_id(p_n, p_front);
  if p_back is not null then
    delete from licence_reads where upload_id = test.id('up:' || p_n || 'b');
    perform test.lic_read(p_n, p_n, '{"side": "licence_back", "source": "vision", "quality": "ok"}' || p_back);
  else
    delete from licence_reads where upload_id = test.id('up:' || p_n || 'b');
    perform test.lic_read(p_n, p_n, '{"side": "licence_back", "source": "vision", "quality": "ok", "last_name": "Highway Traffic"}');
  end if;
  update verification_uploads set uploaded_at = timestamptz '2031-07-30 12:00+00' where booking_id = test.id('booking:' || p_n);
  return app.licence_issue(test.id('booking:' || p_n), test.id('driver:' || p_n)) ->> 'code';
end $$;
select test.eq('REQ-1291: each thing that is wrong has its own code; a back read without its barcode is not used',
  coalesce(test.lic_ask('LQ1', '{}'), 'clear') || '/' || coalesce(test.lic_ask('LQ2', '{"licence_class": "G1"}'), 'clear') || '/' || coalesce(test.lic_ask('LQ3', '{"expires_on": "2031-08-04"}'), 'clear')
  || '/' || coalesce(test.lic_ask('LQ4', '{"quality": "blurry"}'), 'clear') || '/' || coalesce(test.lic_ask('LQ5', '{}', '{"quality": "blurry"}'), 'clear') || '/' || coalesce(test.lic_ask('LQ6', '{"issuer": "PAKISTAN", "licence_number": "PK-1"}'), 'clear')
  || '/' || coalesce(test.lic_ask('LQ7', '{"first_name": "Sam"}'), 'clear') || '/' || coalesce(test.lic_ask('LQ8', '{"licence_class": null}'), 'clear'),
  'clear/class/expired/front_photo/back_photo/not_ontario/name/unread');
select test.eq('REQ-1291: a class above G is fine, the return day itself is too short, a G1 is found behind a bad back, the front sent twice is seen',
  coalesce(test.lic_ask('LR1', '{"licence_class": "DZ"}'), 'clear') || '/' || coalesce(test.lic_ask('LR2', '{"expires_on": "2031-08-05"}'), 'clear') || '/' || coalesce(test.lic_ask('LR3', '{"licence_class": "G1"}', '{"quality": "blurry"}'), 'clear')
  || '/' || coalesce(test.lic_ask('LR4', '{}', '{"last_name": "Idee", "date_of_birth": "1990-05-05", "licence_number": "I1234-56789-00505"}'), 'clear'), 'clear/expired/class/back_photo');
select test.eq('REQ-1291: a temporary licence paper is for a person to look at, also when its title was read as the class; nobody is asked, and staff at the car may approve it',
  coalesce(test.lic_ask('LR5', '{"licence_class": "M1"}'), 'clear') || '/' || coalesce(test.lic_ask('LR6', '{"issued_on": "2031-07-20", "expires_on": "2031-10-18"}'), 'clear')
  || '/' || (app.licence_issue(test.id('booking:LR6'), test.id('driver:LR6')) ? 'ask'), 'unread/paper/false');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
values (test.id('booking:LR1'), test.id('driver:LQ1'), 'additional', 'Second Driver', date '1990-05-05', 41, '26_plus');
select test.ok('REQ-1291: a second driver who sent nothing: not clear', not app.licence_clear(test.id('booking:LR1')) and app.licence_clear(test.id('booking:LQ1')));
create or replace function test.lic_asked(p_n text) returns text language sql volatile as $$
  select (select count(*) from licence_asks where booking_id = test.id('booking:' || p_n)) || '/' || (select count(*) from app_events where code = 'renter_identity_rejected' and entity_id = test.id('booking:' || p_n))
      || '/' || (select count(*) from tasks where task_type = 'licence_exception' and booking_id = test.id('booking:' || p_n) and status = 'open') $$;
select app.licence_ask_sweep(timestamptz '2031-07-30 12:05+00');
select test.eq('REQ-1291: nobody is asked in the first 10 minutes', test.lic_asked('LQ2'), '0/0/0');
select app.licence_ask_sweep(timestamptz '2031-07-30 12:15+00'), app.licence_ask_sweep(timestamptz '2031-07-30 12:20+00');
select test.eq('REQ-1291: what the renter can fix is asked once; a clear licence and a name for staff are not', test.lic_asked('LQ1') || ' ' || test.lic_asked('LQ2') || ' ' || test.lic_asked('LQ3') || ' ' || test.lic_asked('LQ4') || ' ' || test.lic_asked('LQ6') || ' ' || test.lic_asked('LQ7'),
  '0/0/0 1/1/0 1/1/0 1/1/0 1/1/0 0/0/0');
select test.ok('REQ-1291: a G1 is asked for the G or G2', (select message like '%G1 driver cannot drive a rental alone%G or G2 licence%' or message like '%G2 or G licence%' from licence_asks where booking_id = test.id('booking:LQ2')));
select test.eq('REQ-1288, REQ-1291: the photos keep their status, so nothing waits on the answer', (select string_agg(distinct status, ',') from verification_uploads where booking_id = test.id('booking:LQ2')), 'submitted');
select test.ok('REQ-1291: the renter''s page shows it', (select d ->> 'ask' like 'This is a G1%' from jsonb_array_elements(public.renter_licence_read(test.id('booking:LQ2'), test.id('LQ2')) -> 'drivers') d));
select app.licence_ask_sweep(timestamptz '2031-08-01 15:00+00');
select test.eq('REQ-1291: within a day of the pickup customer service calls about a licence that may not drive (REQ-1377: not an Admin), never a blurry photo', test.lic_asked('LQ2') || ' ' || test.lic_asked('LQ4')
  || ' ' || (select queue from tasks where task_type = 'licence_exception' and booking_id = test.id('booking:LQ2')), '1/1/1 1/1/0 cs');
update tasks set status = 'done', completed_at = now(), created_at = timestamptz '2031-08-01 15:00+00' where task_type = 'licence_exception' and booking_id = test.id('booking:LQ2');
select app.licence_ask_sweep(timestamptz '2031-08-01 15:03+00');
select test.eq('REQ-1291: an Admin who closed it is not asked again about the same photos', test.lic_asked('LQ2'), '1/1/0');
update tasks set status = 'open', completed_at = null where task_type = 'licence_exception' and booking_id = test.id('booking:LQ2');
insert into booking_primary_swaps (booking_id, from_driver_id, state, issuer) values (test.id('booking:LQ2'), test.id('driver:LQ2'), 'overridden', 'X');
delete from licence_asks where booking_id = test.id('booking:LQ2');
select app.licence_ask_sweep(timestamptz '2031-08-01 15:05+00');
select test.eq('REQ-1291: a licence let go for the booking is never asked about again and the To do closes', test.lic_asked('LQ2') || '/' || coalesce(app.licence_issue(test.id('booking:LQ2'), test.id('driver:LQ2')) ->> 'code', 'clear'), '0/1/0/clear');
select app.review_verification_upload(u.id, test.id('lic_admin'), true, null) from verification_uploads u where u.booking_id = test.id('booking:LQ3') and u.status = 'submitted';
select app.licence_ask_sweep(timestamptz '2031-08-01 15:10+00');
select test.eq('REQ-1291: a licence a person approved is settled', test.lic_asked('LQ3'), '1/1/0');
-- the handover: field staff compare the face; a G1 is never approved at the car
select test.mk_user('lic_field', 'field', null, 'driver');
create or replace function test.lic_job(p_n text) returns uuid language plpgsql as $$
begin
  update bookings set pickup_at = now() + interval '1 hour', return_at = now() + interval '3 days' where id = test.id('booking:' || p_n);
  insert into field_jobs (id, kind, booking_id, vehicle_id, scheduled_at, assigned_to, status)
  values (test.id('fj:' || p_n), 'handover', test.id('booking:' || p_n), (select vehicle_id from bookings where id = test.id('booking:' || p_n)), now() + interval '1 hour', test.id('lic_field'), 'scheduled');
  return test.id('fj:' || p_n);
end $$;
create or replace function test.lic_door(p_name text, p_n text, p jsonb default '{}') returns jsonb language sql volatile as $$
  select app.door(test.id('lic_field'), 'aal2', case when p_name = 'licence_review' then 'field_read' else 'field_do' end, p_name, jsonb_build_object('job', test.id('fj:' || p_n)) || p) $$;
select test.lic_job('LQ1'), test.lic_job('LQ6');
update licence_reads set licence_class = 'G1', issuer = 'ON', licence_number = 'I1234-56789-00505' where booking_id = test.id('booking:LQ6') and side = 'licence_front';
select test.eq('REQ-1291: the handover screen asks only for the face when the licence agrees', (test.lic_door('licence_review', 'LQ1') ->> 'face_only') || '/' || (test.lic_door('licence_review', 'LQ6') ->> 'face_only'), 'true/false');
select test.eq('REQ-1291: a message to a renter never asks for a photo by a time that has passed',
  (select (app.ntf_booking(b.id) ->> 'verify_by' = app.fmt_at(b.pickup_at))::text from bookings b where b.id = test.id('booking:LQ1'))
  || '/' || (select (app.ntf_booking(b.id) ->> 'verify_by' = app.fmt_at(b.pickup_at - interval '24 hours'))::text from bookings b where b.id = test.id('booking:LQ3')), 'true/true');
select app.id_pickup_sweep(now());
select test.eq('REQ-1291: no alert before the pickup while a person is on the handover and only the face is left', (select count(*)::integer from tasks where task_type = 'renter_id_pickup' and booking_id = test.id('booking:LQ1')), 0);
select test.eq('REQ-1291: not sure about the face: nothing is approved and an Admin is told', (test.lic_door('licence_approve_all', 'LQ1', '{"face": "unsure"}') ->> 'told') || ' ' || test.lic_state('LQ1'), 'true pending/0/false');
select test.eq('REQ-1291: the Admin''s To do is there', (select queue || '/' || status from tasks where task_type = 'licence_exception' and booking_id = test.id('booking:LQ1')), 'admin/open');
select test.eq('REQ-1291: the same person: the ID is approved', (test.lic_door('licence_approve_all', 'LQ1') ->> 'approved') || ' ' || test.lic_state('LQ1'), '3 verified/3/true');
select test.eq('REQ-1291: a G1 is not approved at the car', (test.lic_door('licence_approve_all', 'LQ6') ->> 'approved') || ' ' || test.lic_state('LQ6'), '0 pending/0/false');

-- ================================================================ REQ-1377 (7669): what the website may approve, and what it never does
update program_settings set licence_auto_approve = true;
create or replace function test.lic_auto(p_n text) returns text language sql volatile as $$
  select test.lic_state(p_n) || '/' || (select count(*) from verification_uploads where booking_id = test.id('booking:' || p_n) and status = 'approved' and auto_approved_at is not null and reviewed_by is null and kind <> 'selfie') $$;
select test.lic_id('LA1'), test.lic_ask('LA2', '{"expires_on": "2031-08-04"}'), test.lic_ask('LA3', '{"licence_class": "G1"}'), test.lic_ask('LA4', '{"first_name": "Sam"}'),
       test.lic_id('LA5', '{"quality": "blurry"}'), test.lic_id('LA6', '{"date_of_birth": "1991-05-05"}'),
       test.lic_id('LC1', '{"expires_on": "2032-05-05"}'), test.lic_id('LC2', '{"last_name": "Other"}');
select test.eq('REQ-1377: a front that says another expiry or last name than the barcode is for a person', test.lic_auto('LC1') || ' ' || test.lic_auto('LC2'), 'pending/0/false/0 pending/0/false/0');
select test.eq('REQ-1377: a clear licence: front and back approved, the selfie and the person are not', test.lic_auto('LA1'), 'pending/2/false/2');
select test.eq('REQ-1377: an expired, G1, other name, blurry or other date of birth licence is never approved',
  test.lic_auto('LA2') || ' ' || test.lic_auto('LA3') || ' ' || test.lic_auto('LA4') || ' ' || test.lic_auto('LA5') || ' ' || test.lic_auto('LA6'),
  'pending/0/false/0 pending/0/false/0 pending/0/false/0 pending/0/false/0 pending/0/false/0');
select app.licence_ask_sweep(now());
select test.eq('REQ-1377: nor by the sweep', test.lic_auto('LA2') || ' ' || test.lic_auto('LA3') || ' ' || test.lic_auto('LA4'), 'pending/0/false/0 pending/0/false/0 pending/0/false/0');
-- a licence from elsewhere, one let go by staff, and one with a selfie a person decided wait for a person
update program_settings set licence_auto_approve = false;
select test.lic_id('LA7'), test.lic_id('LA8'), test.lic_id('LA9'), test.lic_id('LB1');
update program_settings set licence_auto_approve = true;
update licence_reads set issuer = 'QC' where booking_id = test.id('booking:LA7');
insert into booking_primary_swaps (booking_id, from_driver_id, state, issuer) values (test.id('booking:LA8'), test.id('driver:LA8'), 'overridden', 'X');
update verification_uploads set status = 'approved', reviewed_by = test.id('lic_admin'), reviewed_at = now() where id = test.id('up:LA9s');
select test.eq('REQ-1377: another province, let go, a selfie decided by a person: left to a person',
  app.licence_auto_approve(test.id('booking:LA7'), test.id('driver:LA7')) || '/' || app.licence_auto_approve(test.id('booking:LA8'), test.id('driver:LA8')) || '/' || app.licence_auto_approve(test.id('booking:LA9'), test.id('driver:LA9')), 'false/false/false');
select app.licence_ask_sweep(now());
select test.eq('REQ-1377: a licence that waited is approved by the sweep', test.lic_auto('LB1'), 'pending/2/false/2');
-- the rental and the licence no longer fit each other: taken back, once
update licence_reads set expires_on = date '2031-08-04' where booking_id = test.id('booking:LB1');
select test.eq('REQ-1377: the licence no longer fits the dates: the approval is taken back, once', app.licence_auto_recheck(now()) || '/' || app.licence_auto_recheck(now()) || ' ' || test.lic_auto('LB1'), '1/0 pending/0/false/0');
-- the back read without its barcode says another person
select test.lic_id('LC3', '{"quality": "blurry"}');
update licence_reads set quality = 'ok' where booking_id = test.id('booking:LC3') and side = 'licence_front';
update licence_reads set source = 'vision', last_name = 'Other', date_of_birth = '1970-01-01', licence_number = 'O1234-56789-00101' where booking_id = test.id('booking:LC3') and side = 'licence_back';
select test.eq('REQ-1377: a back that shows another licence is for a person', app.licence_auto_approve(test.id('booking:LC3'), test.id('driver:LC3'))::text || ' ' || test.lic_auto('LC3'), 'false pending/0/false/0');
-- a person sees what the website missed
select test.lic_id('LC4');
select app.review_verification_upload(test.id('up:LC4f'), test.id('lic_admin'), false, 'The card looks changed');
select test.eq('REQ-1377: a person may reject a photo the website approved', (select status || '/' || (auto_approved_at is null) || '/' || (reviewed_by = test.id('lic_admin')) from verification_uploads where id = test.id('up:LC4f')), 'rejected/true/true');
-- what a separate review broke (Dec 25): each of these was approved, or stayed approved, by the first version
select test.lic_up('LC4', 'licence_front', 'LC4f2');
select test.lic_read('LC4', 'LC4', '{"side": "licence_front", "quality": "ok", "source": "vision", "first_name": "Lic", "last_name": "Idee", "full_name": "Lic Idee", "date_of_birth": "1990-05-05", "licence_number": "I1234-56789-00505", "licence_class": "G", "issued_on": "2028-05-05", "expires_on": "2033-05-05", "issuer": "ON"}');
select test.eq('REQ-1377: a person refused a photo of this driver: the same card sent again waits for a person',
  (select status from verification_uploads where id = test.id('up:LC4f2')) || '/' || app.licence_auto_fits(test.id('booking:LC4'), test.id('driver:LC4'))::text, 'submitted/true');
select test.lic_id('LD1', '{"issued_on": null}'), test.lic_id('LD2', '{"issued_on": "2033-03-05"}');
select test.eq('REQ-1377: a front without its issue date, or a temporary paper, is for a person', test.lic_auto('LD1') || ' ' || test.lic_auto('LD2'), 'pending/0/false/0 pending/0/false/0');
update program_settings set licence_auto_approve = false;
select test.lic_id('LD3');
update program_settings set licence_auto_approve = true;
update licence_reads set source = 'vision' where booking_id = test.id('booking:LD3') and side = 'licence_back';
select test.eq('REQ-1421: a back that reads a name may be the front twice: a person', app.licence_auto_approve(test.id('booking:LD3'), test.id('driver:LD3')), false);
update licence_reads set first_name = null, last_name = null, full_name = null, date_of_birth = null, licence_number = null, licence_class = null, expires_on = null, issuer = null where booking_id = test.id('booking:LD3') and side = 'licence_back';
select test.eq('REQ-1421: a sharp back whose barcode was not read does not wait for a person', app.licence_auto_approve(test.id('booking:LD3'), test.id('driver:LD3')), true);
select test.eq('REQ-1421: the renter is told at once, once', (select count(*)::text from app_events where code = 'renter_licence_approved' and entity_id = test.id('booking:LD3')), '1');
select test.eq('REQ-1421: the selfie still waiting is nothing the renter waits on', (select string_agg(i ->> 'status', ',' order by i ->> 'key')
  from jsonb_array_elements(app.renter_still_needed(test.id('booking:LD3')) -> 'items') i where i ->> 'key' ~ '^(licence|selfie):'), 'done,done');
select test.eq('REQ-1421: nor does the booking page say the licence is being checked', app.booking_readiness(test.id('booking:LD3')) ->> 'identity_state', 'verified');
update licence_reads set expires_on = date '2030-01-01' where booking_id = test.id('booking:LD3') and side = 'licence_back';
select test.eq('REQ-1421: a back that reads another expiry than the front is for a person', app.licence_auto_fits(test.id('booking:LD3'), test.id('driver:LD3')), false);
update licence_reads set expires_on = null, issuer = 'QC' where booking_id = test.id('booking:LD3') and side = 'licence_back';
select test.eq('REQ-1421: and one that reads another province', app.licence_auto_fits(test.id('booking:LD3'), test.id('driver:LD3')), false);
update licence_reads set issuer = null where booking_id = test.id('booking:LD3') and side = 'licence_back';
select test.lic_id('LD4'), test.lic_id('LD5'), test.lic_id('LD6'), test.lic_id('LD7');
update licence_reads set issuer = 'QC' where booking_id = test.id('booking:LD4');
update licence_reads set last_name = 'Other' where booking_id = test.id('booking:LD5') and side = 'licence_front';
select app.licence_auto_recheck(now());
select test.eq('REQ-1377: read again as another province or another name on the front: taken back', test.lic_auto('LD4') || ' ' || test.lic_auto('LD5') || ' ' || test.lic_auto('LD6'), 'pending/0/false/0 pending/0/false/0 pending/2/false/2');
-- the face matched early, then the driver's name changes: at once, without a sweep
select app.review_verification_upload(test.id('up:LD6s'), test.id('lic_admin'), true, null);
select test.ok('REQ-1377: the face matched by a person: the driver is verified', test.lic_state('LD6') like '%/3/true');
update booking_drivers set full_name = 'Someone Else' where booking_id = test.id('booking:LD6');
select test.eq('REQ-1377: another name on the booking after that: verified no more, the licence waits for a person', (select (identity_verified_on is not null)::text from booking_drivers where booking_id = test.id('booking:LD6'))
  || '/' || (select count(*) from verification_uploads where booking_id = test.id('booking:LD6') and status = 'approved' and kind <> 'selfie'), 'false/0');
-- another booking of the same driver: a website approval there verifies nobody here
select test.mk_vehicle('CARLD8', 'lic_olga');
select test.mk_booking('LD8', 'CARLD8', 'LD7', '2031-09-02 10:00', '2031-09-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band, licence_expiry)
values (test.id('booking:LD8'), test.id('driver:LD7'), 'renter', 'Lic Test Idee', date '1990-05-05', 41, '26_plus', date '2033-05-05');
insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
values (test.id('doc:LD8s'), 'face_photo', 'selfie', 'identity', 'lic/LD8s', 'image/jpeg', 'id_face_90d', test.id('booking:LD8'));
insert into verification_uploads (id, booking_id, driver_id, kind, document_id) values (test.id('up:LD8s'), test.id('booking:LD8'), test.id('driver:LD7'), 'selfie', test.id('doc:LD8s'));
select app.review_verification_upload(test.id('up:LD8s'), test.id('lic_admin'), true, null);
select app.booking_driver_verify_sync(test.id('booking:LD7')), app.booking_driver_verify_sync(test.id('booking:LD8'));
select test.eq('REQ-1377: a selfie approved on one booking and a website approval on another verify nobody', (select string_agg((identity_verified_on is not null)::text, '/') from booking_drivers where driver_id = test.id('driver:LD7')), 'false/false');
select test.eq('REQ-1377: a booking whose own photos wait is not verified by the sync', app.booking_driver_verify_sync(test.id('booking:LD6')), 0);
-- the driver is verified by a person on LE1; on LE2 other photos wait, under another name, and nothing on LE1 verifies LE2
select test.lic_id('LE1');
select app.review_verification_upload(test.id('up:LE1s'), test.id('lic_admin'), true, null);
select test.mk_vehicle('CARLE2', 'lic_olga');
select test.mk_booking('LE2', 'CARLE2', 'LE1', '2031-09-02 10:00', '2031-09-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band, licence_expiry)
values (test.id('booking:LE2'), test.id('driver:LE1'), 'renter', 'Someone Else', date '1990-05-05', 41, '26_plus', date '2033-05-05');
insert into documents (id, kind, title, storage_bucket, storage_path, mime_type, retention, booking_id)
select test.id('doc:LE2' || k), 'id_front', k, 'identity', 'lic/LE2' || k, 'image/jpeg', 'id_face_90d', test.id('booking:LE2') from unnest(array['f', 'b', 's']) k;
insert into verification_uploads (booking_id, driver_id, kind, document_id) values (test.id('booking:LE2'), test.id('driver:LE1'), 'licence_front', test.id('doc:LE2f')),
  (test.id('booking:LE2'), test.id('driver:LE1'), 'licence_back', test.id('doc:LE2b')), (test.id('booking:LE2'), test.id('driver:LE1'), 'selfie', test.id('doc:LE2s'));
select app.booking_driver_verify_sync(test.id('booking:LE2'));
select test.eq('REQ-1377: verified on one booking, photos waiting on the other: only the first is verified',
  (select string_agg((d.identity_verified_on is not null)::text, '/' order by b.booking_number) from booking_drivers d join bookings b on b.id = d.booking_id where d.driver_id = test.id('driver:LE1')), 'true/false');
-- the same licence on two bookings: a person refuses it on one, the website's approval goes on both
update verification_uploads set status = 'submitted', reviewed_by = null, reviewed_at = null where id = test.id('up:LD8s');
insert into verification_uploads (booking_id, driver_id, kind, document_id, status, auto_approved_at)
values (test.id('booking:LD8'), test.id('driver:LD7'), 'licence_front', test.id('doc:LD7f'), 'approved', now()), (test.id('booking:LD8'), test.id('driver:LD7'), 'licence_back', test.id('doc:LD7b'), 'approved', now());
select app.review_verification_upload(test.id('up:LD7f'), test.id('lic_admin'), false, 'The card looks changed');
select test.eq('REQ-1377: a licence refused by a person loses the website''s approval on every booking', (select count(*) from verification_uploads where driver_id = test.id('driver:LD7') and auto_approved_at is not null), 0::bigint);
-- a driver of 19 on a car that no longer takes them: the dates can still change, and the approval is taken back
select test.lic_id('LD9');
set session_replication_role = replica;
update vehicles set allows_18_to_20 = false where id = test.id('vehicle:CARLD9');
update booking_drivers set age_band = '18_to_20', age_at_pickup = 19, identity_verified_on = app.today() where booking_id = test.id('booking:LD9');
set session_replication_role = default;
update licence_reads set last_name = 'Other' where booking_id = test.id('booking:LD9') and side = 'licence_front';
select app.licence_auto_recheck(now(), test.id('booking:LD9'));
select test.eq('REQ-1377: a rule about the car does not stop the take-back', (select (identity_verified_on is not null)::text from booking_drivers where booking_id = test.id('booking:LD9')), 'false');
-- a returning renter: photos reused from a verified booking verify the next one; refused on the first, both lose it
select test.lic_id('LE3');
select app.review_verification_upload(test.id('up:LE3s'), test.id('lic_admin'), true, null);
update identity_verifications set id_front_document_id = test.id('doc:LE3f'), id_back_document_id = test.id('doc:LE3b'), face_document_id = test.id('doc:LE3s') where id = test.id('iv:LE3');
select test.mk_vehicle('CARLE4', 'lic_olga');
select test.mk_booking('LE4', 'CARLE4', 'LE3', '2031-09-02 10:00', '2031-09-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band, licence_expiry)
values (test.id('booking:LE4'), test.id('driver:LE3'), 'renter', 'Lic Test Idee', date '1990-05-05', 41, '26_plus', date '2033-05-05');
select app.licence_reuse(test.id('booking:LE4'), test.id('driver:LE3'));
create or replace function test.lic_both(p_n text) returns text language sql volatile as $$
  select string_agg((d.identity_verified_on is not null)::text || '/' || (select count(*) from verification_uploads u where u.booking_id = b.id and u.status = 'approved' and u.kind = 'licence_front'), ' ' order by b.booking_number)
    from booking_drivers d join bookings b on b.id = d.booking_id where d.driver_id = test.id('driver:' || p_n) $$;
select test.eq('REQ-1377: a returning renter is not checked again', test.lic_both('LE3'), 'true/1 true/1');
select app.review_verification_upload(test.id('up:LE3f'), test.id('lic_admin'), false, 'Card altered');
select test.eq('REQ-1377: refused later: the booking that reused the photo loses it too', split_part(test.lic_both('LE3'), ' ', 2), 'false/0');
select test.throws('REQ-1377: a driver of 19 is still not verified on a car that does not take them', format($$update booking_drivers set identity_verified_on = app.today() where booking_id = %L$$, test.id('booking:LD9')), '18 to 20');
select test.throws('REQ-1377: nobody can mark a selfie as approved by the website', $$update verification_uploads set status = 'approved', auto_approved_at = now() where id = test.id('up:LB1s')$$, 'verification_uploads_auto');
select test.lic_job('LA1');
select test.eq('REQ-1377: the handover asks only for the face', test.lic_door('licence_review', 'LA1') ->> 'face_only', 'true');
select test.eq('REQ-1377: the same face at the car settles it', (test.lic_door('licence_approve_all', 'LA1') ->> 'approved') || ' ' || test.lic_state('LA1'), '1 verified/3/true');
select test.ok('REQ-1377: the server''s only', not has_function_privilege('authenticated', 'app.licence_auto_approve(uuid, uuid)', 'execute') and not has_function_privilege('anon', 'app.licence_auto_recheck(timestamptz, uuid, uuid)', 'execute'));

-- ================================================================ REQ-1377 (7671): a To do reaches an Admin only with a written reason
select test.throws('REQ-1377: an Admin rule without a reason is refused', $$insert into task_rules (task_type, queue, title, auto_close, auto_close_note) values ('zz_new_kind', 'admin', 'x', 'person', 'x')$$, 'task_rules_admin_says_why');
select test.eq('REQ-1377: every kind a function raises for an Admin has a rule that says why, or goes to staff or the website''s list', (
  select string_agg(distinct c.kind, ', ') from (
    select substring(x.call from $x$p_type\s*=>\s*'([a-z0-9_]+)'$x$) as kind from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace and ns.nspname in ('app', 'public')
      cross join lateral regexp_split_to_table(p.prosrc, 'raise_task\(') x(call)
     where p.prosrc like '%raise_task(%' and x.call ~ $x$p_queue\s*=>\s*'admin'$x$) c
   where not exists (select 1 from task_rules t where t.task_type = c.kind) and not app.todo_site_settles(c.kind)), null);
create or replace function test.lic_routed(p_type text, p_dedupe text) returns text language plpgsql as $$
declare v text;
begin
  perform app.raise_task(p_type => p_type, p_title => 'Route ' || p_type, p_detail => 'x', p_queue => 'admin', p_dedupe => p_dedupe);
  select queue into v from tasks where dedupe_key = p_dedupe;
  return coalesce(v, 'none');
end $$;
select test.eq('REQ-1377: staff work to staff, a site fault to the website''s list, money out to an Admin, what the site settles nowhere, an escalation to an Admin',
  test.lic_routed('daily_check_problem', 'zz1') || '/' || test.lic_routed('job_failed', 'zz2') || '/' || test.lic_routed('payout_problem', 'zz3') || '/' || test.lic_routed('verify_staff_payout', 'zz4') || '/' || test.lic_routed('daily_check_problem', 'escalated:zz5'),
  'fleet/tech/admin/none/admin');

-- ================================================================ REQ-1377 (7672): accepted, not paid, close to the pickup
select test.mk_renter('lic_unpaid');
select test.mk_vehicle('LICCARU', 'lic_olga');
select test.mk_booking('LIC-U', 'LICCARU', 'lic_unpaid', '2031-09-02 10:00', '2031-09-05 10:00', 'pending_payment');
update booking_line_items set payment_id = null where booking_id = test.id('booking:LIC-U');
alter table payments disable trigger user;
delete from payments where booking_id = test.id('booking:LIC-U');
alter table payments enable trigger user;
create or replace function test.lic_near(p_n text) returns text language sql volatile as $$
  select (select count(*) from field_jobs where booking_id = test.id('booking:' || p_n) and status <> 'cancelled') || '/' || coalesce((select (instructions like 'Not paid yet%')::text from field_jobs where booking_id = test.id('booking:' || p_n) and kind in ('handover', 'delivery') and status <> 'cancelled'), 'none')
      || '/' || (select count(*) from app_events where code = 'renter_recovery_pay' and entity_id = test.id('booking:' || p_n)) $$;
update program_settings set field_jobs_auto = true;
select app.unpaid_pickup_sweep(timestamptz '2031-08-30 10:00-04');
select test.eq('REQ-1377: days ahead: no job, no reminder', test.lic_near('LIC-U'), '0/none/0');
select app.unpaid_pickup_sweep(timestamptz '2031-09-01 12:00-04'), app.unpaid_pickup_sweep(timestamptz '2031-09-01 12:05-04');
select test.eq('REQ-1377: a day before the pickup: the link to pay, once', test.lic_near('LIC-U'), '0/none/1');
select app.unpaid_pickup_sweep(timestamptz '2031-09-02 03:00-04');
select test.eq('REQ-1377: never at night', test.lic_near('LIC-U'), '0/none/1');
select app.unpaid_pickup_sweep(timestamptz '2031-09-02 08:00-04'), app.unpaid_pickup_sweep(timestamptz '2031-09-02 08:05-04');
select test.eq('REQ-1377: and once more within 3 hours', test.lic_near('LIC-U'), '0/none/2');
update bookings set pickup_at = now() + interval '5 hours', return_at = now() + interval '3 days 5 hours' where id = test.id('booking:LIC-U');
select test.eq('REQ-1377: close to the pickup: one handover job that says the keys stay', (select split_part(test.lic_near('LIC-U'), '/', 1) || '/' || split_part(test.lic_near('LIC-U'), '/', 2)), '1/true');
select test.throws('REQ-1377: an unpaid booking is never handed over', $$update bookings set status = 'on_rent' where id = test.id('booking:LIC-U')$$, '');
update bookings set status = 'requested' where id = test.id('booking:LIC-U');
select test.eq('REQ-1377: released: nobody is sent to the pickup', split_part(test.lic_near('LIC-U'), '/', 1), '0');
alter table bookings disable trigger user;
update bookings set status = 'pending_payment' where id = test.id('booking:LIC-U');
alter table bookings enable trigger user;
select app.unpaid_pickup_sweep(now());
select test.eq('REQ-1377: accepted again: the job is made again', split_part(test.lic_near('LIC-U'), '/', 1), '1');
select test.mk_booking('LIC-W', 'LICCARU', 'lic_unpaid', '2031-11-02 10:00', '2031-11-05 10:00', 'confirmed');
update field_jobs f set instructions = u.instructions from field_jobs u where u.booking_id = test.id('booking:LIC-U') and u.kind in ('handover', 'delivery') and f.booking_id = test.id('booking:LIC-W') and f.kind in ('handover', 'delivery');
select test.ok('REQ-1377: the note is on the job', test.lic_near('LIC-W') like '2/true/%');
select app.field_jobs_sync(test.id('booking:LIC-W'));
select test.ok('REQ-1377: paid: the note goes', test.lic_near('LIC-W') like '2/false/%');
select test.mk_booking('LIC-V', 'LICCARU', 'lic_unpaid', '2031-10-02 10:00', '2031-10-05 10:00', 'pending_payment');
update bookings set pickup_at = now() + interval '100 hours', return_at = now() + interval '3 days 100 hours' where id = test.id('booking:LIC-V');
update bookings set pickup_at = now() + interval '99 hours', return_at = now() + interval '3 days 99 hours' where id = test.id('booking:LIC-V');
select test.eq('REQ-1377: an unpaid booking days away has no job', split_part(test.lic_near('LIC-V'), '/', 1), '0');
select test.eq('REQ-1377: late or longer is seen, other words are not', (select string_agg(app.says_late_or_longer(x)::text, '/' order by o) from unnest(array['Hi, I will be late about an hour', 'Can I extend until Sunday?', 'need it two more days', 'Can I keep the car a bit longer', 'What is the late fee?', 'Where do I park?', null]) with ordinality y(x, o)), 'true/true/true/true/false/false/false');

-- ================================================================ REQ-1377 (7674): prepared money closes when it has moved
insert into deposits (id, booking_id, amount_cents, method, paid_method, status, taken_at) values (test.id('dep:LIC-W'), test.id('booking:LIC-W'), 30000, 'offline', 'e_transfer', 'held', now() - interval '2 days');
insert into tasks (queue, task_type, title, status, booking_id, dedupe_key) values ('admin', 'api_prepared_money', 'Prepared by Claude: deposit release of $300.00 on LIC-W', 'open', test.id('booking:LIC-W'), 'zz_prepared');
select app.job_todo_sweep(now());
select test.eq('REQ-1377: a deposit still held: the To do stays', (select status from tasks where dedupe_key = 'zz_prepared'), 'open');
alter table deposits disable trigger user;
update deposits set status = 'settled', captured_cents = 30000, released_cents = 30000, released_at = now() where id = test.id('dep:LIC-W');
set session_replication_role = replica;
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status)
  select id, renter_id, 'deposit', 'refund', 'card', 30000, 'pending' from bookings where id = test.id('booking:LIC-W');
set session_replication_role = default;
select app.job_todo_sweep(now());
select test.eq('REQ-1377: the refund still waits for the card processor: the To do stays', (select status from tasks where dedupe_key = 'zz_prepared'), 'open');
set session_replication_role = replica;
update payments set status = 'succeeded' where booking_id = test.id('booking:LIC-W') and purpose = 'deposit' and kind = 'refund';
set session_replication_role = default;
alter table deposits enable trigger user;
select app.job_todo_sweep(now());
select test.eq('REQ-1377: given back: it closes', (select status || '/' || completion_note from tasks where dedupe_key = 'zz_prepared'), 'done/Already released: $300.00');

-- ================================================================ REQ-1377 (7674): the insurer's days run out while the car is out
create function test.insurer_days(p_day integer) returns text language sql as $$
  -- noon in Toronto, so many days after the pickup day
  select app.insurer_days_sweep((((pickup_at at time zone 'America/Toronto')::date + p_day) + time '12:00') at time zone 'America/Toronto') from bookings where id = test.id('booking:LIC-W');
  select coalesce(string_agg(queue || '/' || status, ',' order by created_at, status), 'none') from tasks where task_type = 'insurer_days_over' and booking_id = test.id('booking:LIC-W');
$$;
insert into insurers (name) values ('LIC insurer') on conflict do nothing;
alter table bookings disable trigger user;
update bookings set status = 'on_rent', bill_to = 'insurer', insurer_id = (select id from insurers where name = 'LIC insurer'), blocks_calendar = true, insurer_authorized_until = null, insurer_authorized_days = 5 where id = test.id('booking:LIC-W');
select test.eq('REQ-1377: the last authorized day: nothing yet', test.insurer_days(5), 'none');
select test.eq('REQ-1377: the day after: an Admin is told (REQ-1458)', test.insurer_days(6), 'admin/open');
select test.eq('REQ-1377: once per authorization', test.insurer_days(7), 'admin/open');
update bookings set insurer_authorized_days = 10 where id = test.id('booking:LIC-W');
select test.eq('REQ-1377: more days authorized: it closes', test.insurer_days(7), 'admin/done');
select test.insurer_days(11);
update bookings set status = 'returned' where id = test.id('booking:LIC-W');
select test.eq('REQ-1377: the car is back: the second one closes too', test.insurer_days(11), 'admin/done,admin/done');
update bookings set status = 'on_rent' where id = test.id('booking:LIC-W');
select test.ok('REQ-1377: the return is undone: the Admins are told again', test.insurer_days(11) like '%admin/open%');
alter table bookings enable trigger user;

-- ================================================================ REQ-1527 (7948): the province's answer
create function test.lic_prov(p_n text, p_result text, p_number text default 'I1234-56789-00505') returns text language sql volatile as $$
  select public.server_licence_province_record(jsonb_build_object('booking_id', test.id('booking:' || p_n), 'driver_id', test.id('driver:' || p_n), 'licence_number', p_number, 'result', p_result, 'source', 'test service')) ->> 'held' $$;
create function test.lic_line(p_booking text, p_driver text) returns text language sql volatile as $$
  select (c ->> 'label') || case when c ->> 'ok' is null then ', not a pass or a flag' else ', ' || (c ->> 'ok') end || ': ' || (c ->> 'detail')
    from jsonb_array_elements(app.licence_checks(test.id('booking:' || p_booking), test.id('driver:' || p_driver))) c where c ->> 'key' = 'province' $$;
create function test.lic_code(p_n text) returns text language sql volatile as $$
  select coalesce(app.licence_issue(test.id('booking:' || p_n), test.id('driver:' || p_n)) ->> 'code', 'none') $$;
update program_settings set licence_auto_approve = false;
select test.lic_id('LPV');
select test.eq('REQ-1527: nobody asked yet: nothing waits, staff read that it is not checked', test.lic_code('LPV') || '/' || test.lic_line('LPV', 'LPV'), 'none/Not checked with the province, not a pass or a flag: no answer yet');
select test.ok('REQ-1527: nor the release of the car', app.licence_province_why(test.id('booking:LPV'), test.id('driver:LPV')) is null);
create temp table lic_held (held text);
insert into lic_held select test.lic_prov('LPV', 'valid');   -- its own statement: a stable function does not see a row added in the same one
select test.eq('REQ-1527: valid: shown to staff, nothing held', (select held from lic_held) || '/' || test.lic_code('LPV') || '/' || left(test.lic_check('LPV', 'LPV', 'province'), 12), '0/none/true: asked ');
update licence_province_checks set checked_at = now() - interval '5 hours' where driver_id = test.id('driver:LPV');
update verification_uploads set status = 'approved', reviewed_by = test.id('lic_admin'), reviewed_at = now() where booking_id = test.id('booking:LPV');
update booking_drivers set identity_verified_on = app.today() where booking_id = test.id('booking:LPV');
update lic_held set held = test.lic_prov('LPV', 'not_valid');
select test.eq('REQ-1527: suspended since: an approval is taken back, also a person''s', (select held from lic_held) || '/' || test.lic_code('LPV') || '/' ||
  (select count(*) from verification_uploads where booking_id = test.id('booking:LPV') and kind <> 'selfie' and status = 'submitted') || '/' ||
  (select (identity_verified_on is null)::text from booking_drivers where booking_id = test.id('booking:LPV')), '1/province/2/true');
select test.ok('REQ-1527: the website does not approve it', not app.licence_auto_fits(test.id('booking:LPV'), test.id('driver:LPV')));
select test.ok('REQ-1527: nor is it on file for another rental', not app.driver_licence_approved_for(test.id('driver:LPV'), test.id('booking:LPV')));
select test.throws('REQ-1527: the car is not released', format('update bookings set status = ''on_rent'' where id = %L', test.id('booking:LPV')), 'The province says this licence is not valid');
update bookings set pickup_at = now() + interval '5 hours', return_at = now() + interval '3 days' where id = test.id('booking:LPV');
select app.licence_ask_sweep(now());
select app.licence_ask_sweep(now());
select test.eq('REQ-1527: the renter is asked once, and no To do yet', (select count(*) from licence_asks where booking_id = test.id('booking:LPV') and code = 'province') || '/' ||
  (select count(*) from tasks where booking_id = test.id('booking:LPV') and task_type = 'licence_exception'), '1/0');
select app.licence_ask_sweep(now() + interval '2 hours');
select test.eq('REQ-1527: not put right: one To do for the Fleet team', (select string_agg(queue || '/' || status, ',') from tasks where booking_id = test.id('booking:LPV') and task_type = 'licence_exception'), 'fleet/open');
select app.licence_ask_sweep(now() + interval '3 hours');
select test.eq('REQ-1527: not a second one', (select count(*)::text from tasks where booking_id = test.id('booking:LPV') and task_type = 'licence_exception'), '1');
select test.ok('REQ-1527: it is on the list an Admin overrides', app.handover_blockers(test.id('lic_admin'), test.id('booking:LPV'), 'pickup', '{}') @> '[{"code": "licence_province"}]');
insert into booking_overrides (id, booking_id, action, checks, reason, status) values (test.id('ov:LPV'), test.id('booking:LPV'), 'pickup', array['licence_province'], 'The renter showed the paper', 'applying');
select test.ok('REQ-1527: an Admin''s written override is known to the release', set_config('app.booking_override', test.id('ov:LPV')::text, true) is not null and app.override_skips(test.id('booking:LPV'), 'licence_province'));
delete from booking_overrides where id = test.id('ov:LPV');
-- staff who are no Admin cannot go past it by recording the pickup late; the booked time has passed, the licence is refused
update bookings set booked_at = now() - interval '2 days', pickup_at = now() - interval '1 hour', return_at = now() + interval '71 hours' - interval '1 minute' where id = test.id('booking:LPV');
select test.mk_user('lpv_fleet', 'va', 'fleet');
select test.throws('REQ-1527: staff cannot record the pickup at the booked time past the province', format('select app.pickup_record_booked_time(%L, %L, ''staff'')', test.id('lpv_fleet'), test.id('booking:LPV')), 'The province says this licence is not valid');
update bookings set pickup_at = now() + interval '5 hours', return_at = now() + interval '3 days' where id = test.id('booking:LPV');
-- a To do that closed by itself comes back when the same refusal counts again
update tasks set status = 'done', completed_at = now(), completion_note = 'Settled: the licence is valid, the driver is off the booking, or the booking ended' where booking_id = test.id('booking:LPV') and task_type = 'licence_exception';
select app.licence_province_sweep(now() + interval '3 hours');
select test.ok('REQ-1527: a To do that closed by itself comes back', exists (select 1 from tasks where booking_id = test.id('booking:LPV') and task_type = 'licence_exception' and status = 'open'));
select test.mk_vehicle('CARLPX', 'lic_olga');
select test.mk_booking('LPX', 'CARLPX', 'LPV', '2031-09-02 10:00', '2031-09-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
  values (test.id('booking:LPX'), test.id('driver:LPV'), 'renter', 'Lic Test Idee', date '1990-05-05', 41, '26_plus');
update drivers set licence_number = 'I9999-99999-00505' where id = test.id('driver:LPV');
select test.ok('REQ-1527: the next booking, no photo yet and an old number on the record: refused too', app.licence_province_why(test.id('booking:LPX'), test.id('driver:LPV')) is not null);
update bookings set pickup_at = now() + interval '4 days 5 hours', return_at = now() + interval '7 days' where id = test.id('booking:LPX');
select app.licence_province_sweep(now() + interval '4 days');
select test.eq('REQ-1527: no photo on the booking: the Fleet team still gets the To do', (select string_agg(queue || '/' || status, ',') from tasks where booking_id = test.id('booking:LPX') and task_type = 'licence_exception'), 'fleet/open');
update licence_province_checks set checked_at = now() - interval '4 hours' where driver_id = test.id('driver:LPV') and result = 'not_valid';
update lic_held set held = test.lic_prov('LPV', 'valid');
select test.eq('REQ-1527: a new answer settles it', (select held from lic_held) || '/' || test.lic_code('LPV'), '0/none');
select app.licence_province_sweep(now() + interval '4 days');
select test.eq('REQ-1527: and closes both To dos', (select string_agg(distinct status::text, ',') from tasks where booking_id in (test.id('booking:LPV'), test.id('booking:LPX')) and task_type = 'licence_exception'), 'done');
update licence_province_checks set checked_at = checked_at - interval '1 hour' where driver_id = test.id('driver:LPV');
update lic_held set held = test.lic_prov('LPV', 'interlock');
select test.eq('REQ-1527: interlock only and not found are refused too', (select held from lic_held) || '/' || test.lic_code('LPV'), '2/province');
update licence_reads set licence_number = 'I1234-56789-10505' where booking_id = test.id('booking:LPV');
select test.ok('REQ-1527: an answer for another number says nothing of a new licence', app.licence_province_why(test.id('booking:LPV'), test.id('driver:LPV')) is null);
select test.ok('REQ-1527: the number never reaches the audit log', not exists (select 1 from audit_log where entity_table = 'licence_province_checks'
  and regexp_replace(coalesce(before::text, '') || coalesce(after::text, ''), '[^A-Z0-9]', '', 'g') ~ '[A-Z][0-9]{14}'));
select test.ok('REQ-1527: who recorded an answer and when is in the audit log', exists (select 1 from audit_log where entity_table = 'licence_province_checks' and action = 'INSERT'));
select test.throws('REQ-1527: an answer we do not know is refused and prints no number', $q$select test.lic_prov('LPV', 'maybe')$q$, 'The answer or the name of the service is not one we know');
select test.ok('REQ-1527: only the server records an answer', not has_function_privilege('authenticated', 'public.server_licence_province_record(jsonb)', 'execute')
  and not has_table_privilege('authenticated', 'public.licence_province_checks', 'insert'));

-- ================================================================ REQ-1527 (8028): which licences are due for a check with the province
create function test.lic_due(p_n text, p_now timestamptz default now()) returns text language sql volatile as $$
  select coalesce((select province || '/' || licence_number from app.licence_province_due(100, p_now, array['ON', 'QC', 'NL']) where driver_id = test.id('driver:' || p_n)), 'no') $$;
select test.lic_id('LPD');
-- the photos and their reads, as old as said
create function test.lic_age(p_age interval) returns void language sql as $$
  update licence_reads set created_at = now() - p_age where driver_id = test.id('driver:LPD');
  update verification_uploads set uploaded_at = now() - p_age where driver_id = test.id('driver:LPD') $$;
select test.lic_age('1 hour');
select test.eq('REQ-1527: a pickup far away: not due', test.lic_due('LPD'), 'no');
update bookings set pickup_at = now() + interval '49 hours', return_at = now() + interval '121 hours' where id = test.id('booking:LPD');
select test.eq('REQ-1527: due from 48 hours before the pickup, not before', test.lic_due('LPD') || ' ' || test.lic_due('LPD', now() + interval '2 hours'), 'no ON/I12345678900505');
update bookings set pickup_at = now() + interval '30 hours', return_at = now() + interval '102 hours' where id = test.id('booking:LPD');
-- a second booking of the same driver: one check, for the first pickup
select test.mk_vehicle('CARLPE', 'lic_olga');
select test.mk_booking('LPE', 'CARLPE', 'LPD', '2031-10-02 10:00', '2031-10-05 10:00', 'confirmed');
insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth, age_at_pickup, age_band)
  values (test.id('booking:LPE'), test.id('driver:LPD'), 'renter', 'Lic Test Idee', date '1990-05-05', 41, '26_plus');
update bookings set pickup_at = now() + interval '40 hours', return_at = now() + interval '112 hours' where id = test.id('booking:LPE');
select test.eq('REQ-1527: two bookings of one driver are one paid check, for the first pickup', (select count(*) || '/' || min(booking_id::text) from app.licence_province_due(100) where driver_id = test.id('driver:LPD')), '1/' || test.id('booking:LPD'));
-- only what a province can answer
update licence_reads set issuer = 'PAKISTAN' where booking_id = test.id('booking:LPD');
select test.eq('REQ-1527: a licence from outside Canada is not asked about', test.lic_due('LPD'), 'no');
update licence_reads set issuer = 'NL', country = 'NLD' where booking_id = test.id('booking:LPD');
select test.eq('REQ-1527: a Dutch licence is not taken for Newfoundland', test.lic_due('LPD'), 'no');
update licence_reads set issuer = 'Québec', country = 'Canada' where booking_id = test.id('booking:LPD');
select test.eq('REQ-1527: another province is named as it is', split_part(test.lic_due('LPD'), '/', 1), 'QC');
select test.ok('REQ-1527: but not sent while the service does not cover it', not exists (select 1 from app.licence_province_due(100) where driver_id = test.id('driver:LPD')));
select test.ok('REQ-1527: it says so in plain words and never stands in the way of an approval', test.lic_line('LPD', 'LPD') = 'Not checked with the province, not a pass or a flag: there is no check for the place that issued it yet'
  and app.licence_all_pass('[{"key": "age", "ok": true}, {"key": "province", "ok": null}]') and not app.licence_all_pass('[{"key": "age", "ok": null}, {"key": "province", "ok": true}]') and not app.licence_all_pass('[{"key": "age", "ok": true}, {"key": "province", "ok": false}]'));
update licence_reads set issuer = 'FL', country = 'USA' where booking_id = test.id('booking:LPD');
select test.eq('REQ-1527: a Florida licence goes to Florida''s check', (select province from app.licence_province_due(100) where driver_id = test.id('driver:LPD')), 'US-FL');
update licence_reads set country = null where booking_id = test.id('booking:LPD');
select test.eq('REQ-1527: also when the photo gave no country', (select province from app.licence_province_due(100) where driver_id = test.id('driver:LPD')), 'US-FL');
update licence_reads set issuer = null where booking_id = test.id('booking:LPD');
select test.ok('REQ-1527: a place that was not read is said so', test.lic_line('LPD', 'LPD') like '%: we could not read where it was issued');
update licence_reads set issuer = 'NY', country = 'USA' where booking_id = test.id('booking:LPD');
select test.ok('REQ-1527: a state with no check is not sent anywhere', not exists (select 1 from app.licence_province_due(100) where driver_id = test.id('driver:LPD')));
update licence_reads set issuer = 'ON', country = 'CAN' where booking_id = test.id('booking:LPD');
-- a new photo is being read: wait for the other side
update licence_reads set created_at = now() - interval '1 minute' where booking_id = test.id('booking:LPD') and side = 'licence_back';
select test.eq('REQ-1527: not while the photos are coming in', test.lic_due('LPD'), 'no');
select test.lic_age('1 hour');
-- asked: not again for this rental, again after a week
update lic_held set held = test.lic_prov('LPD', 'valid');
select test.eq('REQ-1527: answered: not paid for twice', test.lic_due('LPD'), 'no');
update licence_province_checks set checked_at = now() - interval '8 days' where driver_id = test.id('driver:LPD');
select test.eq('REQ-1527: an answer of last week is asked again for a new rental', test.lic_due('LPD'), 'ON/I12345678900505');
-- refused: asked again only once the renter sent the licence again
update lic_held set held = test.lic_prov('LPD', 'not_valid');
update licence_province_checks set checked_at = now() - interval '30 minutes' where driver_id = test.id('driver:LPD') and result = 'not_valid';
select test.eq('REQ-1527: refused: not asked again by itself', test.lic_due('LPD'), 'no');
select test.lic_age('10 minutes');
select test.eq('REQ-1527: refused, then sent again: asked again', test.lic_due('LPD'), 'ON/I12345678900505');
select test.lic_age('1 hour');
update verification_uploads set uploaded_at = now() - interval '10 minutes' where driver_id = test.id('driver:LPD') and kind = 'licence_front';
select test.eq('REQ-1527: sent again while the reader could not read it: asked again too', test.lic_due('LPD'), 'ON/I12345678900505');
insert into licence_province_checks (driver_id, licence_number, result, source, checked_at)
  select test.id('driver:LPD'), 'I12345678900505', 'not_valid', 'test service', now() - interval '20 minutes' - n * interval '1 minute' from generate_series(1, 4) n;
select test.eq('REQ-1527: five answers a day for one driver is the most', test.lic_due('LPD'), 'no');
delete from licence_province_checks where driver_id = test.id('driver:LPD');
-- the job: a claim is written down before the service is asked; its answer replaces it
select test.lic_age('1 hour');
create temp table lic_ask (ask text);
create function test.lic_claim() returns void language sql as $$
  delete from lic_ask; insert into lic_ask select d ->> 'ask' from jsonb_array_elements(public.server_licence_province_claim('Verifik', 100)) d where d ->> 'number' = 'I12345678900505' $$;
create function test.lic_answer(p jsonb) returns text language sql volatile as $$ select public.server_licence_province_answer(p || jsonb_build_object('ask', (select ask from lic_ask limit 1))) ->> 'ok' $$;
create function test.lic_row() returns text language sql volatile as $$
  select string_agg(result || '/' || counts, ',' order by checked_at, result) from licence_province_checks where driver_id = test.id('driver:LPD') $$;
create function test.lic_open(p_type text) returns bigint language sql volatile as $$ select count(*) from tasks where task_type = p_type and status = 'open' $$;
select test.lic_claim();
select test.eq('REQ-1527: one claim a driver, and nothing is known yet', (select count(*) from lic_ask) || ' ' || test.lic_row() || ' ' || test.lic_code('LPD'), '1 failed/false none');
select test.eq('REQ-1527: claimed: a second run or a crash never pays again', test.lic_due('LPD') || ' ' || test.lic_due('LPD', now() + interval '7 hours'), 'no ON/I12345678900505');
select test.lic_answer('{"result": "valid", "reference": "826XY"}');
select test.eq('REQ-1527: valid: counts, shown to staff', test.lic_row() || ' ' || left(test.lic_check('LPD', 'LPD', 'province'), 4), 'valid/true true');
select test.throws('REQ-1527: one answer a claim', $q$select test.lic_answer('{"result": "not_valid"}')$q$, 'This ask is not open');
delete from licence_province_checks where driver_id = test.id('driver:LPD');
select test.lic_claim();
select test.lic_answer('{"result": "not_valid"}');
select test.eq('REQ-1527: a refusal by Verifik holds nothing while it is compared: one To do for a person, the licence stands',
  test.lic_row() || ' ' || test.lic_code('LPD') || ' ' || (app.licence_province_why(test.id('booking:LPD'), test.id('driver:LPD')) is null) || ' ' || test.lic_open('licence_province_confirm') || ' ' || test.lic_due('LPD'), 'not_valid/false none true 1 no');
insert into licence_province_checks (driver_id, licence_number, result, source, checked_at) values (test.id('driver:LPD'), 'I12345678900505', 'valid', 'Verifik', now() - interval '9 days');
select test.eq('REQ-1527: an older valid answer is not shown over a newer refusal a person still looks up', test.lic_line('LPD', 'LPD'), 'Not checked with the province, not a pass or a flag: a person looks it up first');
delete from licence_province_checks where driver_id = test.id('driver:LPD') and result = 'valid';
select test.ok('REQ-1527: the To do holds no licence number', not exists (select 1 from tasks where task_type = 'licence_province_confirm' and regexp_replace(title || detail, '[^A-Z0-9]', '', 'g') ~ '[A-Z][0-9]{14}'));
-- the first booking ends: the To do moves to the driver's other booking, unpaid; a person closes it: not raised again; valid closes it
create function test.lic_confirm() returns text language sql volatile as $$
  select coalesce(string_agg(b.booking_number || '/' || t.status, ',' order by t.created_at, b.booking_number), 'none') from tasks t join bookings b on b.id = t.booking_id where t.task_type = 'licence_province_confirm' $$;
create temp table lic_bn as select (select booking_number from bookings where id = test.id('booking:LPD')) as d, (select booking_number from bookings where id = test.id('booking:LPE')) as e;
set session_replication_role = replica;
update bookings set status = 'cancelled' where id = test.id('booking:LPD');
set session_replication_role = origin;
select app.licence_province_confirm_sweep();
select test.eq('REQ-1527: the booking ended: its To do closes and the driver''s next booking gets one, nothing is asked or paid again', test.lic_confirm() || ' ' || test.lic_due('LPD'), (select d || '/done,' || e || '/open no' from lic_bn));
update tasks set status = 'done', completed_at = now(), completion_note = 'Valid on Ontario''s page' where task_type = 'licence_province_confirm' and status = 'open';
select test.eq('REQ-1527: closed by a person: not raised again for the same answer', app.licence_province_confirm_sweep()::text, '0');
update tasks set status = 'open', completed_at = null, completion_note = null where task_type = 'licence_province_confirm' and booking_id = test.id('booking:LPE');
update lic_held set held = public.server_licence_province_record(jsonb_build_object('booking_id', test.id('booking:LPE'), 'driver_id', test.id('driver:LPD'), 'licence_number', 'I12345678900505', 'result', 'valid', 'source', 'Verifik')) ->> 'held';
update licence_province_checks set checked_at = now() + interval '1 second' where driver_id = test.id('driver:LPD') and result = 'valid';
select app.licence_province_confirm_sweep();
select test.eq('REQ-1527: a later valid answer closes the To do by itself', test.lic_open('licence_province_confirm')::text, '0');
set session_replication_role = replica;
update bookings set status = 'confirmed' where id = test.id('booking:LPD');
set session_replication_role = origin;
delete from licence_province_checks where driver_id = test.id('driver:LPD');
select test.lic_claim();
select test.lic_answer('{"result": "unclear", "words": "Pending"}');
select test.eq('REQ-1527: an unclear answer is paid too: not asked again after 7 hours', test.lic_row() || ' ' || test.lic_due('LPD', now() + interval '7 hours'), 'unclear/false no');
delete from licence_province_checks where driver_id = test.id('driver:LPD');
create or replace function app.licence_province_trusted(p_source text) returns boolean language sql immutable as $$ select true $$;
select test.lic_claim();
select test.lic_answer('{"result": "not_valid"}');
select test.eq('REQ-1527: once it is trusted a refusal holds the licence', test.lic_row() || ' ' || test.lic_code('LPD'), 'not_valid/true province');
delete from licence_province_checks where driver_id = test.id('driver:LPD');
select test.lic_claim();
select test.lic_answer('{"result": "failed", "reason": "down"}');
select test.eq('REQ-1527: no answer once: nobody is bothered', test.lic_row() || ' ' || test.lic_open('licence_service_down'), 'failed/false 0');
delete from licence_province_checks where driver_id = test.id('driver:LPD');
select test.lic_claim();
select test.lic_answer('{"result": "failed", "reason": "credits"}');
select test.eq('REQ-1527: no credits left: one To do for the owner', test.lic_open('licence_service_down')::text, '1');
delete from licence_province_checks where driver_id = test.id('driver:LPD');
select test.lic_claim();
select test.lic_answer('{"result": "valid"}');
select test.eq('REQ-1527: and it closes with the next answer', test.lic_open('licence_service_down')::text, '0');
delete from licence_province_checks where driver_id = test.id('driver:LPD');
-- not a paid booking, or not a real one
set session_replication_role = replica;   -- the switch itself needs a person and a reason; here only the list is tested
update bookings set is_placeholder = true where id in (test.id('booking:LPD'), test.id('booking:LPE'));
select test.eq('REQ-1527: a placeholder is never asked about', test.lic_due('LPD'), 'no');
update bookings set is_placeholder = false where id in (test.id('booking:LPD'), test.id('booking:LPE'));
update bookings set status = 'cancelled' where id in (test.id('booking:LPD'), test.id('booking:LPE'));
update bookings set status = 'pending_payment', offer_approved_version = null where id in (test.id('booking:LPD'), test.id('booking:LPE'));
select test.eq('REQ-1527: nor an offer nobody accepted', test.lic_due('LPD'), 'no');
update bookings set current_offer_version = 2, offer_approved_version = 2, offer_approved_at = now(), offer_approved_by = test.id('lic_admin') where id = test.id('booking:LPD');
select test.eq('REQ-1527: an accepted booking still to be paid is asked about', test.lic_due('LPD'), 'ON/I12345678900505');
update bookings set status = 'confirmed', handed_over_at = now() where id = test.id('booking:LPD');
select test.eq('REQ-1527: not once the car is out', test.lic_due('LPD'), 'no');
update bookings set handed_over_at = null where id = test.id('booking:LPD');
update renters set email = 'verify-lpd@carmacars.ca' where id = (select renter_id from bookings where id = test.id('booking:LPD'));
select test.eq('REQ-1527: a test booking is never paid for', test.lic_due('LPD'), 'no');
set session_replication_role = origin;
select test.eq('REQ-1527: nor a cancelled booking', test.lic_due('LPD'), 'no');
select test.ok('REQ-1527: only the server claims, answers and reads the list, they have licence numbers', not exists (
  select 1 from unnest(array['public.server_licence_province_claim(text, integer)', 'public.server_licence_province_answer(jsonb)', 'app.licence_province_due(integer, timestamptz, text[])']) f, unnest(array['anon', 'authenticated']) r
   where has_function_privilege(r, f, 'execute')) and has_function_privilege('service_role', 'public.server_licence_province_claim(text, integer)', 'execute'));
-- the last photo of the driver goes: so do the asks, also about a number no photo had
insert into licence_province_checks (driver_id, licence_number, result, source, counts) values (test.id('driver:LPD'), 'T12345678900505', 'failed', 'Verifik', false);
update documents set purged_at = now() where id in (select document_id from verification_uploads where driver_id = test.id('driver:LPD') union select document_id from licence_reads where driver_id = test.id('driver:LPD'));
select test.eq('REQ-1527: no photo left: no ask keeps a number', (select count(*) from licence_province_checks where driver_id = test.id('driver:LPD')), 0::bigint);
