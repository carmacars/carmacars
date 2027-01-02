-- 99: partner rental agreements (REQ-157, migration 5280). An Admin files a partner's PDF as a company document of kind
-- partner_rental_agreement and saves its fields (checked by the database), its partner and what it applies to; a booking
-- of that partner's car gets it beside the rental agreement when the agreement opens; the signing session lists it, and
-- the renter's one signature signs it only when that session covered its SHA-256; the signed copy is filed once the rental
-- agreement is countersigned; the emails carry it; Admins only write and read the setup, the renter reads their own
-- booking's rows; the vision gate for scans is the Admin's and never Gemini's. The PDF here is a made-up fingerprint: no
-- partner document is ever in the repository. Fixtures start with "pa5"; every address is example.test.
select test.suite('99 r50h2 partner agreements');
create temp table pa5_ps as select id, esign_strict x, esign_code_required c, booking_licence_required l, amend_without_signature a from program_settings;
update program_settings set esign_strict = true, esign_code_required = true, booking_licence_required = false, amend_without_signature = false where id is not null;
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;
select test.mk_user('pa5_admin', 'admin');
select test.mk_user('pa5_cs', 'va', 'cs');
select test.mk_user('pa5_other', 'renter');
select test.mk_owner('pa5_partner');
select test.mk_owner('pa5_prog');
select test.mk_vehicle('PA5V', 'pa5_partner');
-- the car's owner is a partner rental company (made in the owner program first: the fixture car is a program car)
update owners set kind = 'partner', corporation_name = 'Example Partner Rentals Inc' where id = test.id('owner:pa5_partner');
select test.mk_vehicle('PA5W', 'pa5_prog');
-- VINs of their own: 87 and 99_r28 use 1HGCM82633A004352 (vehicles.vin is unique; CI 46187175606)
update vehicles set vin = '1HGCM82693A005781', colour = 'Black', fleet_number = 'F-57', plate = 'PA5TEST' where id = test.id('vehicle:PA5V');
update vehicles set vin = '1HGCM82603A005782', colour = 'White', fleet_number = 'F-58', plate = 'PA5TESU' where id = test.id('vehicle:PA5W');
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area) values
  (test.id('vehicle:PA5V'), 'pa5-test', 'Partner test car', 'published', 'Leslieville'),
  (test.id('vehicle:PA5W'), 'pa5-test-w', 'Program test car', 'published', 'Leslieville');
insert into tracker_devices (id, serial_number, vehicle_id, status, installed_at, tested_at) values
  (test.id('trk:PA5V'), 'PA5-TRK-1', test.id('vehicle:PA5V'), 'installed', now(), now()), (test.id('trk:PA5W'), 'PA5-TRK-2', test.id('vehicle:PA5W'), 'installed', now(), now());
insert into tracker_status (tracker_device_id, reported_at, speed_kmh, ignition_on) values (test.id('trk:PA5V'), now(), 0, false), (test.id('trk:PA5W'), now(), 0, false);

create function test.pa5_do(p_user text, p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id(p_user), 'aal2', 'admin_do', p_name, p) $$;
create function test.pa5_req(p_key text, p_vehicle text, p_days integer) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'request_key', 'pa5-key-' || p_key, 'vehicle_id', test.id('vehicle:' || p_vehicle),
    'pickup_at', date_trunc('hour', now() + make_interval(days => p_days)) + interval '3 hours',
    'return_at', date_trunc('hour', now() + make_interval(days => p_days + 3)) + interval '3 hours',
    'booking_type', 'standard', 'coverage_option', 2,
    'renter', jsonb_build_object('full_name', 'Pat Partner', 'date_of_birth', '1990-05-05', 'email', 'pat.pa5' || p_key || '@example.test', 'mobile', '416-555-01' || (40 + p_days),
                                 'licence_class', 'G', 'licence_issuer', 'ON', 'licence_number', 'P1234-56789-00505', 'licence_expiry', '2031-05-05',
                                 'address_line1', '1 Example Street', 'city', 'Toronto', 'province', 'ON', 'postal_code', 'M5H 2N2'),
    'additional_drivers', '[]'::jsonb,
    'consents', jsonb_build_object('terms', jsonb_build_object('accepted', true, 'version', 't', 'text', 'I agree.'),
                                   'privacy', jsonb_build_object('accepted', true, 'version', 'p', 'text', 'I agree.')))
$$;
create table test.pa5 (k text primary key, v uuid);
grant select on test.pa5 to authenticated, service_role;
create function test.pa5b(p text) returns uuid language sql stable as $$ select v from test.pa5 where k = p $$;
create function test.pa5u(p text) returns uuid language sql stable security definer as $$
  select r.user_id from public.bookings b join public.renters r on r.id = b.renter_id where b.id = test.pa5b(p) $$;
create function test.pa5_signer(p text) returns uuid language sql stable security definer as $$
  select g.id from public.rental_agreement_signers g join public.rental_agreements a on a.id = g.agreement_id
   where a.booking_id = test.pa5b(p) and a.status in ('open', 'signed', 'completed') and g.signer_role = 'renter' limit 1 $$;
create function test.pa5_consents() returns jsonb language sql immutable as $$
  select '[{"code":"tracking_disabling","version":"v","text":"t"},{"code":"identity_verification","version":"v","text":"t"},{"code":"electronic_signature","version":"v","text":"t"},{"code":"card_authorization","version":"v","text":"t"}]'::jsonb $$;
-- a complete signing session with the documents given (as the signing page builds it from server_esign_signer)
create function test.pa5_session(p_ref uuid, p_docs jsonb, p_sig text) returns uuid language plpgsql as $$
declare
  v uuid;
  k text;
begin
  v := (public.server_esign_start(jsonb_build_object('context', 'rental_agreement', 'signer_ref', p_ref, 'ip', '203.0.113.9', 'user_agent', 'test', 'documents', p_docs)) ->> 'id')::uuid;
  perform public.server_esign_code_set(v, 'email', repeat('c', 64), '203.0.113.9', 'test');
  perform public.server_esign_code_check(v, repeat('c', 64), '203.0.113.9', 'test');
  perform public.server_esign_step(v, 'viewed', '{}', '203.0.113.9', 'test');
  for k in select unnest(required_initials) from esign_sessions where id = v loop
    perform public.server_esign_step(v, 'initial', jsonb_build_object('code', k, 'path', 'sig/initials-' || k || '.png'), '203.0.113.9', 'test');
  end loop;
  for k in select unnest(required_consents) from esign_sessions where id = v loop
    perform public.server_esign_step(v, 'consent', jsonb_build_object('code', k, 'text', 'I agree'), '203.0.113.9', 'test');
  end loop;
  perform public.server_esign_step(v, 'geolocation', '{"lat": 43.65, "lng": -79.38, "accuracy": 20}', '203.0.113.9', 'test');
  perform public.server_esign_step(v, 'signature', jsonb_build_object('method', 'drawn', 'path', p_sig, 'full_name', (select signer_name from esign_sessions where id = v)), '203.0.113.9', 'test');
  return v;
end $$;
-- a booking with its rental agreement open
create function test.pa5_open(p_key text, p_vehicle text, p_days integer) returns uuid language plpgsql as $$
declare
  b uuid := (app.submit_booking_request(test.pa5_req(p_key, p_vehicle, p_days)) ->> 'booking_id')::uuid;
begin
  insert into test.pa5 values (p_key, b);
  update renters set address_line1 = '1 Example Street', city = 'Toronto', province = 'ON', postal_code = 'M5H 2N2' where id = (select renter_id from bookings where id = b);
  update drivers set licence_number = 'P1234-56789-00505', licence_expiry = '2031-05-05', licence_issuer = 'ON' where id = (select driver_id from booking_drivers where booking_id = b and role = 'renter');
  update booking_drivers set licence_number = 'P1234-56789-00505', licence_expiry = '2031-05-05', licence_issuer = 'ON' where booking_id = b and role = 'renter';
  perform app.send_offer(b, test.id('pa5_cs'));
  perform public.renter_approve_offer(b, 1, test.pa5u(p_key));
  perform public.renter_open_agreement(b, test.pa5u(p_key), 'rental-test', repeat('a', 64), 'bookings/' || b || '/agreement.pdf');
  return b;
end $$;
create function test.pa5_fields() returns jsonb language sql immutable as $$
  select '[{"id":"f1","kind":"signature","page":2,"x":0.1,"y":0.6,"w":0.4,"h":0.04,"label":"Renter signature"},
           {"id":"f2","kind":"date","page":2,"x":0.6,"y":0.6,"w":0.2,"h":0.03,"label":"Date"},
           {"id":"f3","kind":"text","page":1,"x":0.1,"y":0.2,"w":0.3,"h":0.03,"label":"Phone","source":"renter_phone"},
           {"id":"f4","kind":"initials","page":1,"x":0.1,"y":0.8,"w":0.1,"h":0.03}]'::jsonb $$;
create function test.pa5_pages() returns jsonb language sql immutable as $$ select '[{"w":612,"h":792},{"w":612,"h":792}]'::jsonb $$;

-- ================================================================ 1. the PDF, filed as a company document of the new kind
create temp table pa5_doc as select test.pa5_do('pa5_admin', 'company_document_save', jsonb_build_object('kind', 'partner_rental_agreement', 'title', 'Example Partner Rentals agreement',
  'path', 'company-documents/' || test.id('pa5:doc') || '/' || test.id('pa5:f1') || '.pdf', 'size_bytes', 90000, 'sha256', repeat('b', 64))) as r;
create function test.pa5_d() returns uuid language sql stable as $$ select (r ->> 'document')::uuid from pa5_doc $$;
select test.eq('the kind: partner rental agreement, in the list of kinds', (select kind from company_documents where id = test.pa5_d()), 'partner_rental_agreement');
select test.eq('Admin reads the setup: no agreement yet, the partners to choose from (partner and program owners, never the company row)',
  (select (j -> 'agreement' is null or j -> 'agreement' = 'null'::jsonb)::text || '/' || (j ->> 'has_file') || '/'
     || (select count(*) from jsonb_array_elements(j -> 'partners') p where p ->> 'id' in (test.id('owner:pa5_partner')::text, test.id('owner:pa5_prog')::text))
     || '/' || (select count(*) from jsonb_array_elements(j -> 'partners') p where p ->> 'kind' = 'company')
     from public.door(test.id('pa5_admin'), 'aal2', 'admin_read', 'partner_rental_agreement', jsonb_build_object('document', test.pa5_d())) j), 'true/true/2/0');

-- ================================================================ 2. the fields, checked by the database
select test.throws('customer service cannot set one up', format($s$select test.pa5_do('pa5_cs', 'partner_rental_save', %L)$s$,
  jsonb_build_object('document', test.pa5_d(), 'fields', test.pa5_fields(), 'pages', test.pa5_pages())));
select test.throws('customer service cannot read the setup', format($s$select public.door(%L, 'aal2', 'admin_read', 'partner_rental_agreement', %L)$s$,
  test.id('pa5_cs'), jsonb_build_object('document', test.pa5_d())));
select test.throws('a box outside the page', format($s$select test.pa5_do('pa5_admin', 'partner_rental_save', %L)$s$,
  jsonb_build_object('document', test.pa5_d(), 'pages', test.pa5_pages(), 'fields', '[{"kind":"signature","page":1,"x":0.8,"y":0.5,"w":0.4,"h":0.05}]'::jsonb)), '%outside the page%');
select test.throws('a page the PDF does not have', format($s$select test.pa5_do('pa5_admin', 'partner_rental_save', %L)$s$,
  jsonb_build_object('document', test.pa5_d(), 'pages', test.pa5_pages(), 'fields', '[{"kind":"name","page":3,"x":0.1,"y":0.5,"w":0.2,"h":0.05}]'::jsonb)), '%not in the document%');
select test.throws('an unknown kind', format($s$select test.pa5_do('pa5_admin', 'partner_rental_save', %L)$s$,
  jsonb_build_object('document', test.pa5_d(), 'pages', test.pa5_pages(), 'fields', '[{"kind":"stamp","page":1,"x":0.1,"y":0.5,"w":0.2,"h":0.05}]'::jsonb)), '%signature, initials, date, name or text%');
select test.throws('on, with no signature field', format($s$select test.pa5_do('pa5_admin', 'partner_rental_save', %L)$s$,
  jsonb_build_object('document', test.pa5_d(), 'pages', test.pa5_pages(), 'owner', test.id('owner:pa5_partner'), 'active', true,
                     'fields', '[{"kind":"date","page":1,"x":0.1,"y":0.5,"w":0.2,"h":0.05}]'::jsonb)), '%signature field%');
select test.throws('on, with no partner', format($s$select test.pa5_do('pa5_admin', 'partner_rental_save', %L)$s$,
  jsonb_build_object('document', test.pa5_d(), 'pages', test.pa5_pages(), 'active', true, 'fields', test.pa5_fields())), '%partner%');
select test.throws('a booking number that is not there', format($s$select test.pa5_do('pa5_admin', 'partner_rental_save', %L)$s$,
  jsonb_build_object('document', test.pa5_d(), 'pages', test.pa5_pages(), 'fields', test.pa5_fields(), 'bookings', '["CC-00000"]'::jsonb)), '%No booking CC-00000%');
select test.eq('saved: the fields (cleaned: a text field keeps its source), on, for every booking of the partner''s cars',
  (select (r ->> 'active') || '/' || (r ->> 'fields') from (select test.pa5_do('pa5_admin', 'partner_rental_save', jsonb_build_object('document', test.pa5_d(), 'owner', test.id('owner:pa5_partner'),
     'active', true, 'applies_to', 'all_cars', 'pages', test.pa5_pages(), 'fields', test.pa5_fields(), 'detected_by', 'text')) r) x), 'true/4');
select test.eq('the fields as stored', (select string_agg((f ->> 'id') || ':' || (f ->> 'kind') || ':' || coalesce(f ->> 'source', '-'), ',')
  from partner_agreements pa, jsonb_array_elements(pa.fields) f where pa.company_document_id = test.pa5_d()), 'f1:signature:-,f2:date:-,f3:text:renter_phone,f4:initials:-');

-- ================================================================ 3. a booking of the partner's car: the agreement beside ours
select test.pa5_open('a', 'PA5V', 20);
select test.pa5_open('w', 'PA5W', 40);
create function test.pa5_pa() returns uuid language sql stable as $$ select id from partner_agreements where company_document_id = test.pa5_d() $$;
select test.eq('due: the partner''s car has it, another owner''s car does not',
  jsonb_array_length(public.server_partner_agreements_due(test.pa5b('a'), test.pa5u('a'))) || '/' || jsonb_array_length(public.server_partner_agreements_due(test.pa5b('w'), test.pa5u('w'))), '1/0');
select test.throws('due: another renter cannot ask', format($s$select public.server_partner_agreements_due(%L, %L)$s$, test.pa5b('a'), test.id('pa5_other')), '%Only the renter%');
select test.throws('open: a file of another SHA-256 is refused', format($s$select public.server_open_partner_agreement(%L, %L, %L, %L, %L)$s$,
  test.pa5b('a'), test.pa5u('a'), test.pa5_pa(), 'bookings/' || test.pa5b('a') || '/partner-1.pdf', repeat('c', 64)), '%changed%');
select test.throws('open: a file outside the booking''s folder is refused', format($s$select public.server_open_partner_agreement(%L, %L, %L, %L, %L)$s$,
  test.pa5b('a'), test.pa5u('a'), test.pa5_pa(), 'bookings/' || test.pa5b('w') || '/partner-1.pdf', repeat('b', 64)), '%needs its file%');
select test.throws('open: not for another owner''s car', format($s$select public.server_open_partner_agreement(%L, %L, %L, %L, %L)$s$,
  test.pa5b('w'), test.pa5u('w'), test.pa5_pa(), 'bookings/' || test.pa5b('w') || '/partner-1.pdf', repeat('b', 64)), '%not for this booking%');
create temp table pa5_row as select public.server_open_partner_agreement(test.pa5b('a'), test.pa5u('a'), test.pa5_pa(), 'bookings/' || test.pa5b('a') || '/partner-1.pdf', repeat('b', 64)) as id;
select test.eq('open: the same file and fields give the same row',
  public.server_open_partner_agreement(test.pa5b('a'), test.pa5u('a'), test.pa5_pa(), 'bookings/' || test.pa5b('a') || '/partner-1.pdf', repeat('b', 64)), (select id from pa5_row));
select test.eq('open: a documents row of the booking the renter reads, in the agreements bucket',
  (select d.kind::text || '/' || d.storage_bucket || '/' || (d.booking_id = test.pa5b('a'))::text from booking_partner_agreements c join documents d on d.id = c.document_id where c.id = (select id from pa5_row)),
  'rental_agreement/agreements/true');
select test.eq('due: now open with the same file and fields',
  (select (x -> 0 -> 'live' ->> 'status') || '/' || (x -> 0 -> 'live' ->> 'same_fields') from public.server_partner_agreements_due(test.pa5b('a'), test.pa5u('a')) x), 'open/true');
select test.eq('the signing session lists it with the rental agreement (renter)',
  (select string_agg(d ->> 'title', ' | ') from jsonb_array_elements(public.server_esign_signer(test.pa5b('a'), test.pa5u('a')) -> 'documents') d),
  'CarmaCars rental agreement | Partner rental agreement: Example Partner Rentals agreement');
select test.eq('the hand-over screen lists it too', (select x -> 'partners' -> 0 ->> 'title' from app.in_person_signing(test.id('pa5_admin'), test.pa5b('a')) x), 'Example Partner Rentals agreement');
-- an Admin moves a field: the open copy is replaced, with the same file
select test.pa5_do('pa5_admin', 'partner_rental_save', jsonb_build_object('document', test.pa5_d(), 'owner', test.id('owner:pa5_partner'), 'active', true, 'pages', test.pa5_pages(),
  'fields', jsonb_set(test.pa5_fields(), '{0,x}', '0.12')));
create temp table pa5_row2 as select public.server_open_partner_agreement(test.pa5b('a'), test.pa5u('a'), test.pa5_pa(), 'bookings/' || test.pa5b('a') || '/partner-2.pdf', repeat('b', 64)) as id;
select test.eq('a moved field: a new row with the new fields and the same document; the old one set aside',
  (select (c.fields -> 0 ->> 'x') || '/' || (c.document_id = (select document_id from booking_partner_agreements where id = (select id from pa5_row)))::text
     || '/' || (select status from booking_partner_agreements where id = (select id from pa5_row)) from booking_partner_agreements c where c.id = (select id from pa5_row2)),
  '0.12000/true/superseded');

-- ================================================================ 4. one signature for both, only with a session that covered it
select test.pa5_session(test.pa5_signer('a'), ('[{"title":"CarmaCars rental agreement","sha256":"' || repeat('a', 64) || '"}]')::jsonb, 'bookings/a/sig-old.png');
select test.throws('signing: a session opened before the partner agreement was added is refused, nothing is signed',
  $$select public.renter_sign_agreement(test.pa5b('a'), test.pa5u('a'), 'I sign.', repeat('a', 64), test.pa5_consents(), null, 'bookings/a/sig-old.png', '203.0.113.7', 'test')$$, '%was added since this page was opened%');
select test.eq('...the rental agreement is still open', (select status from rental_agreements where booking_id = test.pa5b('a') order by opened_at desc limit 1), 'open');
create temp table pa5_sess as select test.pa5_session(test.pa5_signer('a'), public.server_esign_signer(test.pa5b('a'), test.pa5u('a')) -> 'documents', 'bookings/a/sig.png') as id;
select test.lives('signing: with the session that listed both, the renter signs',
  $$select public.renter_sign_agreement(test.pa5b('a'), test.pa5u('a'), 'I sign.', repeat('a', 64), test.pa5_consents(), null, 'bookings/a/sig.png', '203.0.113.7', 'test')$$);
select test.eq('signed: the partner agreement with the renter''s signature record and the same session (its code, IP address and place)',
  (select c.status || '/' || (c.renter_record_id = s.signature_record_id)::text || '/' || (c.esign_session_id = (select id from pa5_sess))::text || '/' || host(s.ip_address) || '/' || (s.geo ->> 'lat')
     from booking_partner_agreements c join esign_sessions s on s.id = c.esign_session_id where c.id = (select id from pa5_row2)), 'signed/true/true/203.0.113.9/43.65');
select test.eq('the certificate''s session lists both documents with their SHA-256',
  (select count(*) from esign_sessions s, jsonb_array_elements(s.documents) d where s.id = (select id from pa5_sess) and d ->> 'sha256' in (repeat('a', 64), repeat('b', 64))), 2::bigint);
select test.ok('the audit trail: the partner agreement''s rows are logged', exists (select 1 from audit_log where entity_table = 'booking_partner_agreements')
  and exists (select 1 from audit_log where entity_table = 'partner_agreements'));

-- ================================================================ 5. the signed copy, after the countersignature
select test.throws('signed copy: not before the rental agreement is countersigned', format($s$select public.server_attach_partner_signed(%L, %L, %L)$s$,
  (select id from pa5_row2), 'bookings/' || test.pa5b('a') || '/partner-x-signed.pdf', repeat('d', 64)), '%countersigned%');
update rental_agreements set status = 'completed', completed_at = now() where booking_id = test.pa5b('a') and status = 'signed';
-- the signed agreement email, queued now: it waits for the partner's signed copy (the job retries for about 80 minutes)
insert into notification_outbox (code, category, priority, audience, entity, entity_id, dedupe_key, booking_id) values
  ('renter_agreement_signed', 'transactional', 2, 'renter', 'rental_agreement', (select rental_agreement_id from booking_partner_agreements where id = (select id from pa5_row2)), 'pa5:signed', test.pa5b('a'));
select test.ok('the signed agreement email waits for the partner''s signed copy', (select send_after > now() + interval '90 minutes' from notification_outbox where dedupe_key = 'pa5:signed'));
select test.eq('the signed copy''s own job is a pdf job kind (retries, then an Admin task)',
  app.pdf_jobs_enqueue(jsonb_build_array(jsonb_build_object('kind', 'partner_signed_copy', 'ref', test.pa5b('a'), 'user_id', test.pa5u('a')))), 1);
select test.throws('signed copy: a file outside the booking''s folder', format($s$select public.server_attach_partner_signed(%L, %L, %L)$s$,
  (select id from pa5_row2), 'bookings/' || test.pa5b('w') || '/partner-x-signed.pdf', repeat('d', 64)), '%needs its file%');
create temp table pa5_signed as select public.server_attach_partner_signed((select id from pa5_row2), 'bookings/' || test.pa5b('a') || '/partner-x-ra1-signed.pdf', repeat('d', 64)) as doc;
select test.ok('filed: the email goes now, with it', (select send_after <= now() from notification_outbox where dedupe_key = 'pa5:signed'));
select test.eq('signed copy: filed once, the same document again', public.server_attach_partner_signed((select id from pa5_row2), 'bookings/' || test.pa5b('a') || '/partner-y-signed.pdf', repeat('e', 64)), (select doc from pa5_signed));
select test.eq('signed copy: completed, its document the renter''s',
  (select c.status || '/' || (d.booking_id = test.pa5b('a'))::text || '/' || d.sha256 from booking_partner_agreements c join documents d on d.id = c.signed_document_id where c.id = (select id from pa5_row2)),
  'completed/true/' || repeat('d', 64));
select test.eq('the booking''s list: completed, with the renter''s record',
  (select (x -> 0 ->> 'status') || '/' || (x -> 0 -> 'renter_record' ->> 'method') || '/' || (x -> 0 ->> 'partner') from public.server_booking_partner_agreements(test.pa5b('a')) x),
  'completed/drawn/Example Partner Rentals Inc');

-- ================================================================ 6. the emails carry it
select test.ok('the signed agreement email carries the signed partner agreement',
  exists (select 1 from jsonb_array_elements(app.outbox_attachments((select id from notification_outbox where dedupe_key = 'pa5:signed'))) x where x ->> 'key' = (select doc from pa5_signed)::text));
-- a second booking, still open: the agreement to sign carries the unsigned PDF
select test.pa5_open('c', 'PA5V', 60);
create temp table pa5_row3 as select public.server_open_partner_agreement(test.pa5b('c'), test.pa5u('c'), test.pa5_pa(), 'bookings/' || test.pa5b('c') || '/partner-1.pdf', repeat('b', 64)) as id;
insert into notification_outbox (code, category, priority, audience, entity, entity_id, dedupe_key, booking_id) values
  ('renter_agreement_ready', 'transactional', 2, 'renter', 'rental_agreement', (select rental_agreement_id from booking_partner_agreements where id = (select id from pa5_row3)), 'pa5:ready', test.pa5b('c'));
select test.ok('the agreement to sign email carries the partner PDF',
  exists (select 1 from jsonb_array_elements(app.outbox_attachments((select id from notification_outbox where dedupe_key = 'pa5:ready'))) x
           where x ->> 'key' = (select document_id::text from booking_partner_agreements where id = (select id from pa5_row3))));
-- turned off: the open copy is set aside, so the renter signs without it
update partner_agreements set active = false where id = test.pa5_pa();
select test.eq('turned off: nothing due', jsonb_array_length(public.server_partner_agreements_due(test.pa5b('c'), test.pa5u('c'))), 0);
select test.eq('turned off: the open copy set aside, the session no longer lists it',
  (select status from booking_partner_agreements where id = (select id from pa5_row3))
    || '/' || jsonb_array_length(public.server_esign_signer(test.pa5b('c'), test.pa5u('c')) -> 'documents'), 'superseded/1');
select test.throws('chosen bookings: on, with none chosen', format($s$select test.pa5_do('pa5_admin', 'partner_rental_save', %L)$s$,
  jsonb_build_object('document', test.pa5_d(), 'owner', test.id('owner:pa5_partner'), 'active', true, 'applies_to', 'chosen_bookings', 'pages', test.pa5_pages(),
                     'fields', test.pa5_fields(), 'bookings', '[]'::jsonb)), '%Choose the bookings%');
-- chosen bookings: only the ones named, any car
select test.pa5_do('pa5_admin', 'partner_rental_save', jsonb_build_object('document', test.pa5_d(), 'owner', test.id('owner:pa5_partner'), 'active', true, 'applies_to', 'chosen_bookings',
  'pages', test.pa5_pages(), 'fields', test.pa5_fields(), 'bookings', jsonb_build_array((select booking_number from bookings where id = test.pa5b('w')))));
select test.eq('chosen bookings: the booking named (another owner''s car) has it, the partner''s other booking does not',
  jsonb_array_length(public.server_partner_agreements_due(test.pa5b('w'), test.pa5u('w'))) || '/' || jsonb_array_length(public.server_partner_agreements_due(test.pa5b('c'), test.pa5u('c'))), '1/0');

-- due, but its copy could not be opened: the renter cannot sign without it, and an Admin is told
select test.eq('not ready: the booking lists the agreement due without its copy', public.server_partner_missing(test.pa5b('w')) ->> 0, 'Example Partner Rentals agreement');
create temp table pa5_sess_w as select test.pa5_session(test.pa5_signer('w'), public.server_esign_signer(test.pa5b('w'), test.pa5u('w')) -> 'documents', 'bookings/w/sig.png') as id;
select test.throws('not ready: the renter''s signature is refused, nothing is signed',
  $$select public.renter_sign_agreement(test.pa5b('w'), test.pa5u('w'), 'I sign.', repeat('a', 64), test.pa5_consents(), null, 'bookings/w/sig.png', '203.0.113.7', 'test')$$, '%not ready to sign yet%');
select test.eq('...the rental agreement is still open', (select status from rental_agreements where booking_id = test.pa5b('w') order by opened_at desc limit 1), 'open');
select public.server_partner_open_failed(test.pa5b('w'), 'storage timeout');
select public.server_partner_open_failed(test.pa5b('w'), 'storage timeout');
select test.eq('not ready: one high-priority Admin task for the booking (the error in it)',
  (select count(*) || '/' || max(priority) || '/' || bool_and(detail like '%storage timeout%') from tasks where task_type = 'partner_agreement_failed' and booking_id = test.pa5b('w') and status = 'open'), '1/high/true');
select public.server_open_partner_agreement(test.pa5b('w'), test.pa5u('w'), test.pa5_pa(), 'bookings/' || test.pa5b('w') || '/partner-1.pdf', repeat('b', 64));
select test.eq('opened: nothing missing any more', jsonb_array_length(public.server_partner_missing(test.pa5b('w'))), 0);

-- ================================================================ 7. who reads what
create function test.pa5_rows(p_user uuid) returns text language plpgsql as $$
declare a bigint; b bigint; c bigint;
begin
  perform test.login(p_user);
  a := test.visible('select * from partner_agreements');
  b := test.visible('select * from partner_agreement_bookings');
  c := test.visible('select * from booking_partner_agreements');
  perform test.logout();
  return a || '/' || b || '/' || c;
end $$;
select test.eq('the renter reads only their own booking''s partner agreements, never the setup', test.pa5_rows(test.pa5u('a')), '0/0/2');
select test.eq('another renter reads none', test.pa5_rows(test.id('pa5_other')), '0/0/0');
select test.eq('customer service reads none', test.pa5_rows(test.id('pa5_cs')), '0/0/0');
select test.ok('an Admin reads them all', split_part(test.pa5_rows(test.id('pa5_admin')), '/', 1)::int >= 1);

-- ================================================================ 8. the vision model for scans
select test.eq('vision: a partner agreement is private (never Gemini), a live vision feature', app.ai_private('agreement_fields')::text || '/' || app.ai_tier('agreement_fields') || '/' || app.ai_kind('agreement_fields'), 'true/live/vision');
select test.throws('vision: only an Admin reads a scanned agreement', format('select app.ai_vision_gate(%L, %L)', test.id('pa5_cs'), 'agreement_fields'), '%Only an Admin%');
select test.ok('vision: the Admin gets an answer from the gate', (app.ai_vision_gate(test.id('pa5_admin'), 'agreement_fields') ? 'allowed'));

-- ================================================================ 9. the rules every table and function follows
select test.ok('row-level security, admin_all, the renter''s read and the audit trigger on the three tables',
  (select bool_and(c.relrowsecurity) from pg_class c where c.relname in ('partner_agreements', 'partner_agreement_bookings', 'booking_partner_agreements'))
  and (select count(*) from pg_policies where tablename in ('partner_agreements', 'partner_agreement_bookings', 'booking_partner_agreements')) = 4
  and (select count(*) from pg_trigger where tgname in ('audit_partner_agreements', 'audit_partner_agreement_bookings', 'audit_booking_partner_agreements')) = 3);
select test.ok('the new functions are the server''s alone, with pg_temp last on the search path',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where (p.proname like 'partner\_rental\_%' or p.proname in ('server_partner_agreements_due', 'server_open_partner_agreement', 'server_booking_partner_agreements', 'server_attach_partner_signed') or p.proname = 'outbox_wait_partner' or (n.nspname = 'public' and p.proname = 'server_esign_signer'))
                 and p.prosecdef
                 and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
                      or not has_function_privilege('service_role', p.oid, 'execute')
                      or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg\_temp'))));

update program_settings s set esign_strict = p.x, esign_code_required = p.c, booking_licence_required = p.l, amend_without_signature = p.a from pa5_ps p where s.id = p.id;

-- REQ-825 (6190): partner sign-ups from the website
select test.mk_user('zzps_admin', 'admin');
select test.mk_user('zzps_cs', 'va', 'cs');
create function test.ps_do(p_who text, p jsonb) returns jsonb language sql as $$ select public.door(test.id(p_who), 'aal2', 'admin_do', 'partner_signup_decide', p) $$;

select test.eq('a valid application is taken', (public.submit_partner_signup('{"company":"Ps Lone Star Rentals","contact_name":"Dana Lee","email":"dana.ps@example.test","country":"US","region":"TX","city":"Austin","fleet_size":12,"wants":["listing"]}'::jsonb) ->> 'ok'), 'true');
select test.eq('the same company again is one application', (select count(*)::int from partner_signups where company = 'Ps Lone Star Rentals'), 1);
select test.eq('...with a Sales task', (select count(*)::int from tasks where task_type = 'partner_signup' and related_id = (select id from partner_signups where company = 'Ps Lone Star Rentals')), 1);
select test.throws('a bad region is refused', $$select public.submit_partner_signup('{"company":"Ps B","contact_name":"Bo Ba","email":"bo.ps@example.test","country":"US","region":"ZZ","city":"Austin","fleet_size":3}'::jsonb)$$, '%province or state%');
select test.throws('a missing email is refused', $$select public.submit_partner_signup('{"company":"Ps B","contact_name":"Bo Ba","email":"nope","country":"CA","region":"ON","city":"Toronto","fleet_size":3}'::jsonb)$$, '%email%');
select test.throws('staff cannot read the sign-ups', $$select public.door(test.id('zzps_cs'), 'aal2', 'admin_read', 'partner_signups', '{}')$$, '%');
select test.throws('staff cannot approve', $$select test.ps_do('zzps_cs', jsonb_build_object('id', (select id from partner_signups where company = 'Ps Lone Star Rentals'), 'action', 'approve'))$$, '%');
select test.eq('an Admin approves: the partner exists', (test.ps_do('zzps_admin', jsonb_build_object('id', (select id from partner_signups where company = 'Ps Lone Star Rentals'), 'action', 'approve')) ->> 'status'), 'approved');
select test.eq('...as an active partner linked to the application', (select p.status from partners p join partner_signups s on s.partner_id = p.id where s.company = 'Ps Lone Star Rentals'), 'active');
select test.eq('...the task is closed', (select status from tasks where task_type = 'partner_signup' and related_id = (select id from partner_signups where company = 'Ps Lone Star Rentals')), 'done');
select test.throws('a decided application cannot be decided again', $$select test.ps_do('zzps_admin', jsonb_build_object('id', (select id from partner_signups where company = 'Ps Lone Star Rentals'), 'action', 'decline'))$$, '%already%');
select test.eq('the received and the approved email are queued', (select string_agg(code, ',' order by code) from notification_outbox where entity = 'partner_signup' and to_address = 'dana.ps@example.test'), 'partner_signup_approved,partner_signup_received');
select test.eq('the three emails are in the catalogue', (select count(*)::int from notification_catalogue where code in ('partner_signup_received', 'partner_signup_approved', 'partner_signup_declined') and has_email), 3);
select test.eq('a place with fewer than 10,000 people has no US page', app.partner_place('nowhere-tx') is null, true);

-- ================================================================ REQ-989 (6433): the partner portal
-- Invite links (one use, expiry), cars and prices from the partner (Admin approves, denies or adds an upcharge; the renter
-- sees only the final price), date blocks, the partner's rules applied at booking, its insurance policies, the partner's side
-- of a booking agreement, partner cars out of the company numbers, and who may call what. Fixtures start "zzpp".
select test.mk_user('zzpp_admin', 'admin');
select test.mk_user('zzpp_cs', 'va', 'cs');
select test.mk_user('zzpp_partner', 'owner');
select test.mk_user('zzpp_stranger', 'owner');
select test.mk_renter('zzpp_rita');
create table test.zzpp (k text primary key, v text);
create function test.zzpp_v(p text) returns text language sql stable as $$ select v from test.zzpp where k = p $$;
create function test.zzpp_do(p_who text, p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id(p_who), 'aal2', 'ops_do', p_name, p) $$;
create function test.zzpp_day(p integer) returns text language sql stable as $$ select (app.today() + p)::text $$;  -- date-safe: blocks are refused in the past, so the days follow today

-- 1. invite links
insert into test.zzpp select 'inv', test.zzpp_do('zzpp_admin', 'partner_invite_create', '{"business_name":"Zzpp Harbour Rentals","email":"hana.zzpp@example.test","days":7}') ->> 'token';
select test.ok('invite: a 64-character token, shown once, only its SHA-256 kept',
  test.zzpp_v('inv') ~ '^[0-9a-f]{64}$' and not exists (select 1 from partner_invites where token_sha256 = test.zzpp_v('inv')));
select test.eq('invite: the email with the link is queued', (select count(*)::int from notification_outbox where code = 'partner_invite' and to_address = 'hana.zzpp@example.test' and payload ->> 'invite_url' like '%/partner-invite/' || test.zzpp_v('inv')), 1);
select test.throws('invite: customer service cannot make one', $$select test.zzpp_do('zzpp_cs', 'partner_invite_create', '{"business_name":"Zzpp Other"}')$$, '%');
select test.eq('invite: the page sees an open link for the company', public.server_partner_invite_peek(test.zzpp_v('inv')) ->> 'business_name', 'Zzpp Harbour Rentals');
select test.eq('invite: a made-up token is unknown', public.server_partner_invite_peek(repeat('a', 64)) ->> 'reason', 'unknown');
select test.throws('invite: registering needs a phone number', format('select public.server_partner_invite_claim(%L, %L)', test.zzpp_v('inv'), '{"contact_name":"Hana Zz","email":"hana.zzpp@example.test"}'), '%phone%');
select test.throws('invite: a link sent to an address registers only that address', format('select public.server_partner_invite_claim(%L, %L)', test.zzpp_v('inv'), '{"contact_name":"Eve Zz","email":"eve.zzpp@example.test","phone":"416-555-0143"}'), '%invite was sent to%');
insert into test.zzpp select 'claim', public.server_partner_invite_claim(test.zzpp_v('inv'), '{"contact_name":"Hana Zz","email":"hana.zzpp@example.test","phone":"416-555-0142"}', '198.51.100.9')::text;
select test.eq('invite: registering makes the partner, as a partner owner record',
  (select format('%s %s %s', p.business_name, o.kind, o.user_id is null) from partners p join owners o on o.id = p.owner_id where p.id = (test.zzpp_v('claim')::jsonb ->> 'partner_id')::uuid),
  'Zzpp Harbour Rentals partner t');
select test.throws('invite: spent only once the sign-in is linked', format('select public.server_partner_invite_done(%L, %L)', test.zzpp_v('inv'), test.id('zzpp_partner')), '%not linked%');
update owners set user_id = test.id('zzpp_partner') where id = (test.zzpp_v('claim')::jsonb ->> 'owner_id')::uuid;
select test.eq('invite: done', public.server_partner_invite_done(test.zzpp_v('inv'), test.id('zzpp_partner')) ->> 'ok', 'true');
select test.eq('invite: the link is now used', public.server_partner_invite_peek(test.zzpp_v('inv')) ->> 'reason', 'used');
select test.eq('invite: the queued email no longer holds the link', (select count(*)::int from notification_outbox where code = 'partner_invite' and payload ->> 'invite_url' like '%' || test.zzpp_v('inv') || '%'), 0);
select test.throws('invite: a used link cannot register again', format('select public.server_partner_invite_claim(%L, %L)', test.zzpp_v('inv'), '{"contact_name":"Eve Zz","email":"eve.zzpp@example.test","phone":"416-555-0143"}'), '%no longer works%');
select test.eq('invite: Admin gets a To do', (select count(*)::int from tasks where task_type = 'partner_invite_used' and related_id = (test.zzpp_v('claim')::jsonb ->> 'partner_id')::uuid), 1);
insert into test.zzpp select 'inv2', test.zzpp_do('zzpp_admin', 'partner_invite_create', '{"business_name":"Zzpp Late Rentals","days":1}') ->> 'token';
update partner_invites set expires_at = expires_at - interval '2 days' where token_sha256 = encode(sha256(convert_to(test.zzpp_v('inv2'), 'UTF8')), 'hex');
select test.eq('invite: an expired link says so', public.server_partner_invite_peek(test.zzpp_v('inv2')) ->> 'reason', 'expired');
insert into test.zzpp values ('pid', test.zzpp_v('claim')::jsonb ->> 'partner_id');

-- 2. a car and its price from the partner
select test.throws('car: only a partner account adds one', $$select public.server_partner_portal(test.id('zzpp_stranger'), 'car_add', '{"plate":"ZZPP1","year":2024,"make":"toyota","model":"camry","daily_cents":9000}')$$, '%partner account%');
select test.throws('car: a VIN has 17 characters', $$select public.server_partner_portal(test.id('zzpp_partner'), 'car_add', '{"vin":"123","year":2024,"make":"toyota","model":"camry","daily_cents":9000}')$$, '%17%');
select test.throws('car: the price a day goes down with the length', $$select public.server_partner_portal(test.id('zzpp_partner'), 'car_add', '{"plate":"ZZPP1","year":2024,"make":"toyota","model":"camry","daily_cents":9000,"multi_day_cents":9500}')$$, '%goes down%');
insert into test.zzpp select 'car', public.server_partner_portal(test.id('zzpp_partner'), 'car_add', '{"plate":"ZZPP1","year":2024,"make":"toyota","model":"camry","colour":"Grey","daily_cents":9000,"multi_day_cents":8000,"long_term_cents":7000}') ->> 'vehicle_id';
select test.eq('car: waits for review, off the site, its price on request',
  (select format('%s %s %s %s', status, supply_type, price_on_request, partner_id = test.zzpp_v('pid')::uuid) from vehicles where id = test.zzpp_v('car')::uuid), 'onboarding partner t t');
select test.eq('car: Admin gets the review and the price To do',
  (select string_agg(task_type, ',' order by task_type) from tasks where related_id = test.zzpp_v('car')::uuid and status = 'open'), 'partner_car_review,partner_price_request');
select test.throws('car: not approved before its price is', format('select test.zzpp_do(%L, %L, %L)', 'zzpp_admin', 'partner_car_review', jsonb_build_object('vehicle_id', test.zzpp_v('car'), 'decision', 'approve')), '%price first%');
select test.throws('price: a denial says why', format('select test.zzpp_do(%L, %L, %L)', 'zzpp_admin', 'partner_price_decide',
  jsonb_build_object('id', (select id from partner_price_requests where vehicle_id = test.zzpp_v('car')::uuid and status = 'pending'), 'decision', 'deny')), '%why%');
select test.zzpp_do('zzpp_admin', 'partner_price_decide', jsonb_build_object('id', (select id from partner_price_requests where vehicle_id = test.zzpp_v('car')::uuid and status = 'pending'), 'decision', 'approve', 'upcharge_cents', 1000));
select test.eq('price: the partner''s rates are the asked ones', (select format('%s %s %s', base_cents, multi_day_cents, long_term_cents) from partner_rates where vehicle_id = test.zzpp_v('car')::uuid), '9000 8000 7000');
select test.eq('price: the renter''s daily rate is the partner''s rate less the discount, plus the upcharge',
  (select daily_rate_cents from rate_cards where vehicle_id = test.zzpp_v('car')::uuid and effective_to is null order by effective_from desc limit 1),
  app.partner_selling_cents(9000, app.partner_discount_bps(test.zzpp_v('car')::uuid)) + 1000);
select test.eq('price: the partner is told in the portal and by email',
  (select count(*)::int from notifications where user_id = test.id('zzpp_partner') and code = 'partner_price_decided')
  || '/' || (select count(*)::int from notification_outbox where code = 'partner_price_decided' and to_address = 'hana.zzpp@example.test'), '1/1');
select test.eq('car: approved', test.zzpp_do('zzpp_admin', 'partner_car_review', jsonb_build_object('vehicle_id', test.zzpp_v('car'), 'decision', 'approve')) ->> 'status', 'available');
select test.eq('car: the partner''s page lists it approved with its price', (select x ->> 'review' from jsonb_array_elements(public.server_partner_desk(test.id('zzpp_partner')) -> 'cars') x where x ->> 'id' = test.zzpp_v('car')), 'approved');

-- 3. the rules (applied at booking) and the dates the partner blocks
select test.zzpp_do('zzpp_admin', 'partner_requirements_save', jsonb_build_object('partner_id', test.zzpp_v('pid'), 'min_age', 25, 'deposit_cents', 50000, 'min_licence_years', 3, 'extra_documents', 'Proof of address'));
select test.eq('rules: the deposit is on the car''s rate card', (select deposit_cents from rate_cards where vehicle_id = test.zzpp_v('car')::uuid and effective_to is null order by effective_from desc limit 1), 50000::bigint);
select test.zzpp_do('zzpp_admin', 'partner_requirements_save', jsonb_build_object('vehicle_id', test.zzpp_v('car'), 'min_age', 30));
select test.eq('rules: a car''s own minimum age wins over the partner''s, the rest stays the partner''s',
  (select format('%s %s', q ->> 'min_age', q ->> 'deposit_cents') from (select app.partner_requirements_for(test.zzpp_v('car')::uuid) q) s), '30 50000');
insert into bookings (id, booking_number, booking_type, status, vehicle_id, renter_id, pickup_at, return_at, original_return_at, billable_days, rental_charge_cents,
                      daily_rate_cents, weekend_rate_cents, weekly_rate_cents, monthly_rate_cents, rate_applied, km_allowance_per_day, km_allowance_total, overage_cents_per_km, deposit_cents)
values (test.id('booking:ZZPP-1'), 'ZZPP-1', 'standard', 'confirmed', test.zzpp_v('car')::uuid, test.id('renter:zzpp_rita'),
        ((app.today() + 40) + time '10:00') at time zone 'America/Toronto', ((app.today() + 43) + time '10:00') at time zone 'America/Toronto',
        ((app.today() + 43) + time '10:00') at time zone 'America/Toronto', 3, 30000, 10000, 12000, 56000, 180000, 'daily', 200, 600, 35, 50000);
select test.throws('rules: a driver under the car''s minimum age is refused', $$insert into booking_drivers (booking_id, driver_id, role, full_name, date_of_birth) values (test.id('booking:ZZPP-1'), test.id('driver:zzpp_rita'), 'renter', 'Zzpp Rita', (app.today() + 40 - interval '29 years')::date)$$, '%30 or older%');
select test.eq('rules: confirmed, CS gets a To do to check the licence years and documents', (select count(*)::int from tasks where task_type = 'partner_requirements_check' and booking_id = test.id('booking:ZZPP-1')), 1);
select test.throws('blocks: never over a booking', format('select public.server_partner_portal(%L, %L, %L)', test.id('zzpp_partner'), 'block',
  jsonb_build_object('vehicle_id', test.zzpp_v('car'), 'starts_on', test.zzpp_day(41), 'ends_on', test.zzpp_day(41))), '%booked%');
insert into test.zzpp select 'blk', public.server_partner_portal(test.id('zzpp_partner'), 'block', jsonb_build_object('vehicle_id', test.zzpp_v('car'), 'starts_on', test.zzpp_day(50), 'ends_on', test.zzpp_day(52))) ->> 'id';
select test.eq('blocks: the days are off the car''s calendar', (select format('%s %s', reason, source) from vehicle_calendar_blocks where id = test.zzpp_v('blk')::uuid), 'owner_unavailable partner');
select test.throws('blocks: another account cannot open them', format('select public.server_partner_portal(%L, %L, %L)', test.id('zzpp_stranger'), 'unblock', jsonb_build_object('id', test.zzpp_v('blk'))), '%partner account%');
select test.eq('blocks: the partner opens them again', public.server_partner_portal(test.id('zzpp_partner'), 'unblock', jsonb_build_object('id', test.zzpp_v('blk'))) ->> 'removed', 'true');

-- 4. insurance: the partner sends, Admin verifies, the booking says whose policy applies
insert into test.zzpp select 'pol', public.server_partner_portal(test.id('zzpp_partner'), 'policy', jsonb_build_object('insurer', 'Example Mutual', 'policy_number', 'ZZ-1', 'ends_on', test.zzpp_day(300), 'covers_renters', true)) ->> 'id';
select test.eq('policy: from the partner it waits for Admin', (select format('%s %s', verified_at is null, (select count(*) from tasks t where t.task_type = 'partner_policy_review' and t.related_id = x.id)) from partner_policies x where x.id = test.zzpp_v('pol')::uuid), 't 1');
select test.eq('policy: before it is verified the booking shows the partner''s policy missing', app.booking_parties(test.id('booking:ZZPP-1')) ->> 'policy_source', 'partner_missing');
select test.zzpp_do('zzpp_admin', 'partner_policy_verify', jsonb_build_object('id', test.zzpp_v('pol')));
select test.eq('policy: verified, it is the partner''s summary and its cars need no personal policy',
  (select format('%s %s', p.insurance_company, v.insurance_included) from partners p join vehicles v on v.partner_id = p.id where p.id = test.zzpp_v('pid')::uuid and v.id = test.zzpp_v('car')::uuid), 'Example Mutual t');
select test.eq('parties: the partner owns the car, the company contracts, the partner''s policy applies',
  (select format('%s|%s|%s', q ->> 'owner_name', q ->> 'contracting_party' is not null, q ->> 'policy_source') from (select app.booking_parties(test.id('booking:ZZPP-1')) q) s), 'Zzpp Harbour Rentals|t|partner');
select test.eq('parties: the renter sees the insurer, never the policy number', public.server_booking_parties(test.id('booking:ZZPP-1'), test.id('zzpp_rita')) #>> '{policy,policy_number}', null);
select test.throws('parties: another person cannot read them', format('select public.server_booking_parties(%L, %L)', test.id('booking:ZZPP-1'), test.id('zzpp_stranger')), '%Not permitted%');
select app.partner_insurance_check(((app.today() + 290) + time '10:00') at time zone 'America/Toronto');
select app.partner_insurance_check(((app.today() + 291) + time '10:00') at time zone 'America/Toronto');
select test.eq('policy: the expiry check warns per policy once (To do, email)',
  (select count(*)::int from tasks where task_type = 'partner_insurance' and dedupe_key like 'partner_policy:' || test.zzpp_v('pol') || ':%')
  || '/' || (select count(*)::int from notification_outbox where code = 'partner_insurance_expiring' and to_address = 'hana.zzpp@example.test'), '1/1');

-- 5. the partner's side of the booking agreement (the PA5V booking above: its owner becomes a partner company)
insert into partners (owner_id, business_name, status) values (test.id('owner:pa5_partner'), 'Zzpp Pa5 Partner', 'active');
update vehicles set supply_type = 'partner', partner_id = (select id from partners where business_name = 'Zzpp Pa5 Partner') where id = test.id('vehicle:PA5V');
select test.ok('sign: the partner sees the booking''s agreement', jsonb_array_length(public.server_partner_desk(test.id('pa5_partner')) -> 'agreements') >= 1);
-- the renter's signature on a partner car tells the partner to sign its side (partner_agreement_to_sign)
create temp table zzpp_rs as select id, renter_signed_at, status from booking_partner_agreements where booking_id in (select id from bookings where vehicle_id = test.id('vehicle:PA5V')) and renter_signed_at is not null;
update booking_partner_agreements a set renter_signed_at = null, status = 'open' from zzpp_rs r where a.id = r.id;
update booking_partner_agreements a set renter_signed_at = r.renter_signed_at, status = r.status from zzpp_rs r where a.id = r.id;
select test.ok('sign: the partner is told the renter signed', (select count(*) from zzpp_rs) >= 1 and exists (select 1 from notification_outbox where code = 'partner_agreement_to_sign'));
-- the signing session's steps are 99_r50h2's own above; here the signature itself (esign_strict off for these lines)
update program_settings set esign_strict = false where id is not null;
insert into test.zzpp select 'bpa', x ->> 'id' from jsonb_array_elements(public.server_partner_desk(test.id('pa5_partner')) -> 'agreements') x where (x ->> 'can_sign')::boolean limit 1;
select test.throws('sign: a typed name alone is not a signature', format('select public.server_partner_portal(%L, %L, %L)', test.id('pa5_partner'), 'sign',
  jsonb_build_object('id', test.zzpp_v('bpa'), 'document_sha256', (select coalesce(signed_sha256, document_sha256) from booking_partner_agreements where id = test.zzpp_v('bpa')::uuid), 'signer_name', 'Pat Partner', 'consent_text', 'I sign.')), '%Draw%');
select test.throws('sign: another partner cannot sign it', format('select public.server_partner_portal(%L, %L, %L)', test.id('zzpp_partner'), 'sign', jsonb_build_object('id', test.zzpp_v('bpa'))), '%not found%');
select test.ok('sign: the signing session opens on the agreement the partner was shown',
  (app.esign_start_documents(jsonb_build_object('context', 'documents', 'signer_ref', test.id('pa5_partner'), 'documents', jsonb_build_array(jsonb_build_object('kind', 'partner_booking',
     'ref', test.zzpp_v('bpa'), 'title', 'Agreement', 'sha256', (select coalesce(signed_sha256, document_sha256) from booking_partner_agreements where id = test.zzpp_v('bpa')::uuid)))))) is not null);
select test.throws('sign: not on another fingerprint', format('select app.esign_start_documents(%L)', jsonb_build_object('context', 'documents', 'signer_ref', test.id('pa5_partner'),
  'documents', jsonb_build_array(jsonb_build_object('kind', 'partner_booking', 'ref', test.zzpp_v('bpa'), 'title', 'Agreement', 'sha256', repeat('c', 64))))), '%changed%');
insert into test.zzpp select 'sig', public.server_partner_portal(test.id('pa5_partner'), 'sign',
     jsonb_build_object('id', test.zzpp_v('bpa'), 'document_sha256', (select coalesce(signed_sha256, document_sha256) from booking_partner_agreements where id = test.zzpp_v('bpa')::uuid),
                        'signer_name', 'Pat Partner', 'consent_text', 'I sign.', 'drawn_signature', 'signatures/zzpp/partner.png', 'ip', '203.0.113.9')) ->> 'signature_record_id';
select test.eq('sign: the partner signs with a drawn signature, recorded with the document''s fingerprint',
  (select format('%s %s %s', r.signer_role, r.method, r.document_sha256 = (select coalesce(signed_sha256, document_sha256) from booking_partner_agreements where id = test.zzpp_v('bpa')::uuid))
     from signature_records r where r.id = test.zzpp_v('sig')::uuid), 'partner drawn t');
select test.throws('sign: only once', format('select public.server_partner_portal(%L, %L, %L)', test.id('pa5_partner'), 'sign', jsonb_build_object('id', test.zzpp_v('bpa'))), '%already signed%');
update program_settings s set esign_strict = p.x from pa5_ps p where s.id = p.id;

-- 6. partner cars stay out of the company's and investors' numbers; the new functions are the server's alone
select test.ok('numbers: the finance model and the town hall count no partner car',
  position('supply_type <> ''partner''' in pg_get_functiondef('app.finance_model_month(date)'::regprocedure)) > 0
  and (to_regprocedure('app.townhall_slides_1505(date)') is null or position('supply_type <> ''partner''' in pg_get_functiondef('app.townhall_slides_1505(date)'::regprocedure)) > 0));
select test.ok('6433: the website''s calls are the server''s alone, with pg_temp on the search path',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where p.proname in ('server_partner_desk', 'server_partner_portal', 'server_partner_invite_peek', 'server_partner_invite_claim', 'server_partner_invite_done',
                                   'server_car_partner_facts', 'server_booking_parties', 'partner_invite_create', 'partner_price_decide', 'partner_policy_save', 'partner_portal_sign')
                 and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
                      or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg\_temp'))));
select test.ok('6433: row-level security and the audit trigger on the four new tables',
  (select bool_and(c.relrowsecurity) from pg_class c where c.relname in ('partner_invites', 'partner_price_requests', 'partner_requirements', 'partner_policies'))
  and (select count(*) from pg_trigger where tgname in ('audit_partner_invites', 'audit_partner_price_requests', 'audit_partner_requirements', 'audit_partner_policies')) = 4);

-- ================================================================ REQ-997 (6434): partner cars we buy and re-rent
-- The partner is not paid a share or by statement: staff write down what we pay it on each booking, that is a company expense,
-- and the profit is the renter's charge less it.
update partners set payout_basis = 'purchase' where id = test.zzpp_v('pid')::uuid;
select test.eq('7455 the partner''s own home says how it is paid', app.owner_portal_home(test.id('zzpp_partner')) #>> '{partner,payout_basis}', 'purchase');
select test.ok('7455 a partner''s payout still waits for the invoice option (REQ-1061): nothing releases it without an Admin',
  (select 'invoice_choice' = any (b) and 'bank' = any (b) from app.owner_payout_blockers((select owner_id from partners where id = test.zzpp_v('pid')::uuid)) b));
insert into bookings (id, booking_number, booking_type, status, vehicle_id, renter_id, pickup_at, return_at, original_return_at, billable_days, rental_charge_cents,
                      daily_rate_cents, weekend_rate_cents, weekly_rate_cents, monthly_rate_cents, rate_applied, km_allowance_per_day, km_allowance_total, overage_cents_per_km, deposit_cents,
                      subtotal_at_booking_cents)
values (test.id('booking:ZZPP-2'), 'ZZPP-2', 'standard', 'confirmed', test.zzpp_v('car')::uuid, test.id('renter:zzpp_rita'),
        ((app.today() + 60) + time '10:00') at time zone 'America/Toronto', ((app.today() + 63) + time '10:00') at time zone 'America/Toronto',
        ((app.today() + 63) + time '10:00') at time zone 'America/Toronto', 3, 30000, 10000, 12000, 56000, 180000, 'daily', 200, 600, 35, 50000, 30000);
select test.eq('cost: a confirmed booking without its cost gives Finance a To do', (select count(*)::int from tasks where task_type = 'partner_cost_missing' and booking_id = test.id('booking:ZZPP-2') and status = 'open'), 1);
select app.compute_booking_split(test.id('booking:ZZPP-2'));
select test.eq('cost: no owner payout and never on a statement', (select format('%s %s %s', sum(owner_payout_cents), sum(company_share_bps) / count(*), max(payout_month)) from booking_splits where booking_id = test.id('booking:ZZPP-2')), '0 10000 9999-12-01');
select test.throws('cost: only staff write it down', $$select public.door(test.id('zzpp_rita'), 'aal2', 'ops_do', 'partner_cost_set', jsonb_build_object('booking', test.id('booking:ZZPP-2'), 'cost_cents', 20000))$$, '%');
select test.throws('cost: customer service cannot write it (a company expense)', $$select public.door(test.id('zzpp_cs'), 'aal2', 'ops_do', 'partner_cost_set', jsonb_build_object('booking', test.id('booking:ZZPP-2'), 'cost_cents', 20000))$$, '%Admin or Finance%');
select test.throws('cost: not on a program owner''s car', $$select public.door(test.id('zzpp_admin'), 'aal2', 'ops_do', 'partner_cost_set', jsonb_build_object('booking', test.pa5b('a'), 'cost_cents', 20000))$$, '%not on a partner car%');
select public.door(test.id('zzpp_admin'), 'aal2', 'ops_do', 'partner_cost_set', jsonb_build_object('booking', test.id('booking:ZZPP-2'), 'cost_cents', 20000, 'note', 'Agreed by phone'));
select public.door(test.id('zzpp_admin'), 'aal2', 'ops_do', 'partner_cost_set', jsonb_build_object('booking', test.id('booking:ZZPP-2'), 'cost_cents', 22000, 'note', 'Corrected'));
-- REQ-1486 (8026): the connector's tool, and the Finance agent
select test.mk_user('zzpp_fin', 'admin'), test.mk_user('zzpp_sale', 'admin');
update agent_roles set user_id = test.id('zzpp_fin'), enabled = true where role = 'finance';
update agent_roles set user_id = test.id('zzpp_sale'), enabled = true where role = 'sales';
insert into api_keys (user_id, name, prefix, key_hash, scopes) select test.id(u), u, 'ccak_' || u, encode(sha256(convert_to(u, 'UTF8')), 'hex'), array['admin:read', 'admin:write'] from unnest(array['zzpp_fin', 'zzpp_sale', 'zzpp_admin']) u;
create function test.zzpp_cost(p_u text, p_cents bigint, p_note text) returns text language plpgsql as $$
declare h text := encode(sha256(convert_to(p_u, 'UTF8')), 'hex'); a jsonb := jsonb_build_object('booking', 'ZZPP-2', 'cost_cents', p_cents, 'note', p_note); r jsonb;
begin
  r := app.api_call(h, 'set_partner_cost', a);
  if not (r ->> 'ok')::boolean then return r ->> 'error'; end if;
  return concat(r #>> '{result,before,cost_cents}', '>', r #>> '{result,after,cost_cents}', ' profit ', r #>> '{result,after,profit_cents}', ' ',
    app.api_call(h, 'set_partner_cost', a || jsonb_build_object('confirm', true, 'preview_id', r #>> '{result,preview_id}')) ->> 'ok');
end $$;
select test.ok('REQ-1486: an agent never replaces a figure a person wrote', test.zzpp_cost('zzpp_fin', 21000, 'The partner''s invoice of June 2') like '%A person already wrote%');
update bookings set partner_cost_cents = null, partner_cost_set_by = null where booking_number = 'ZZPP-2';
select test.ok('REQ-1486: an agent says where the figure comes from, writes no zero and nothing at or above the renter''s charge; another agent writes none',
  test.zzpp_cost('zzpp_fin', 21000, 'agreed') like '%where the figure comes from%' and test.zzpp_cost('zzpp_fin', 0, 'The partner''s invoice of June 2') like '%cost nothing%'
  and test.zzpp_cost('zzpp_fin', 30000, 'The partner''s invoice of June 2') like '%not less than%' and test.zzpp_cost('zzpp_sale', 21000, 'The partner''s invoice of June 2') like '%Only the Finance agent%'
  and (select partner_cost_cents is null from bookings where booking_number = 'ZZPP-2'));
create temp table zzpp_ex as select gen_random_uuid() as id;
insert into company_expenses (id, expense_on, category, description, amount_cents, vehicle_id, created_by) select id, app.today() + 62, 'other', 'Filed invoice for ZZPP-2', 9900, null, test.id('zzpp_admin') from zzpp_ex;
select test.ok('REQ-1486: not when the same cost may be in the books already', test.zzpp_cost('zzpp_fin', 21000, 'The partner''s invoice of June 2') like '%count it twice%');
delete from company_expenses where id = (select id from zzpp_ex);
select test.eq('REQ-1486: the Finance agent writes it, previewed first, and may correct its own', test.zzpp_cost('zzpp_fin', 21000, 'The partner''s invoice of June 2') || ', ' || test.zzpp_cost('zzpp_fin', 21500, 'The partner''s corrected invoice of June 3'),
  '>21000 profit 9000 true, 21000>21500 profit 8500 true');
-- the other order: the cost is written, then the partner's invoice is filed or the expense is added
create function test.zzpp_call(p_u text, p_tool text, p_a jsonb) returns text language plpgsql as $$
declare h text := encode(sha256(convert_to(p_u, 'UTF8')), 'hex'); r jsonb := app.api_call(h, p_tool, p_a); begin
  if not (r ->> 'ok')::boolean then return r ->> 'error'; end if;
  return coalesce((app.api_call(h, p_tool, p_a || jsonb_build_object('confirm', true, 'preview_id', r #>> '{result,preview_id}'))) ->> 'error', 'done'); end $$;
insert into vendor_invoices (id, source, submitted_by, vendor, invoice_number, invoice_on, amount_cents, hst_cents, category, description, vehicle_id, status) values
  (test.id('zzpp_vi'), 'admin', test.id('zzpp_admin'), 'A garage', 'A-1', app.today() + 62, 21500, 0, 'other', 'Rental', test.zzpp_v('car')::uuid, 'review');
select test.ok('REQ-1486: with the cost written, the agent files no invoice of the same sum and adds no expense that names the booking, with or without the car',
  test.zzpp_call('zzpp_fin', 'sort_vendor_invoice', jsonb_build_object('id', test.id('zzpp_vi'), 'vehicle_id', test.zzpp_v('car'))) like '%in the books already%'
  and test.zzpp_call('zzpp_fin', 'add_expense', jsonb_build_object('category', 'other', 'amount_cents', 9900, 'description', 'Partner bill ZZPP-2')) like '%in the books already%'
  and (select count(*) = 1 from company_expenses where voided_at is null and vehicle_id = test.zzpp_v('car')::uuid));
select test.eq('REQ-1486: it sets the invoice aside, and another expense still goes in', test.zzpp_call('zzpp_fin', 'sort_vendor_invoice', jsonb_build_object('id', test.id('zzpp_vi'), 'discard', true, 'reason', 'written on ZZPP-2'))
  || ' ' || test.zzpp_call('zzpp_fin', 'add_expense', jsonb_build_object('category', 'other', 'amount_cents', 1234, 'description', 'Parking')), 'done done');
select test.eq('REQ-1486: an invoice that would file itself waits for a person when the cost may be written already; another one files itself',
  (select string_agg(app.vendor_invoice_take(test.id('zzpp_admin'), jsonb_build_object('source', 'admin', 'vendor', 'A garage', 'invoice_number', n, 'amount_cents', c, 'category', 'other', 'vehicle_id', test.zzpp_v('car'), 'description', d)) ->> 'status', ' ' order by n)
     from (values ('B-1', 21500, 'Rental ZZPP-2'), ('B-2', 4400, 'Oil change')) q(n, c, d)), 'review filed');
select test.ok('REQ-1486: the waiting one says why, and the sum with HST in it is the same sum; a tow for that booking is another cost',
  (select app.vendor_invoice_json(x.id) ->> 'note' like '%already%ZZPP-2%' from vendor_invoices x where x.invoice_number = 'B-1')
  and (select bool_and(app.partner_cost_same(b.id, b.partner_cost_cents, e) = (e.category = 'other'))
         from bookings b, lateral (select (jsonb_populate_record(null::company_expenses, jsonb_build_object('vehicle_id', b.vehicle_id, 'hst_cents', 0, 'expense_on', app.today() + 62) || x)).*
           from (values (jsonb_build_object('category', 'other', 'description', 'Rental', 'amount_cents', round(b.partner_cost_cents * 1.13))),
                        (jsonb_build_object('category', 'towing', 'description', 'Tow for ZZPP-2', 'amount_cents', 4500))) q(x)) e where b.booking_number = 'ZZPP-2'));
select test.eq('REQ-1486: an Admin''s key replaces it', test.zzpp_cost('zzpp_admin', 22000, 'Corrected'), '21500>22000 profit 8000 true');
select test.eq('cost: one live expense of the latest amount, the first replaced',
  (select format('%s/%s/%s', count(*) filter (where voided_at is null), sum(amount_cents) filter (where voided_at is null), count(*) filter (where voided_at is not null))
     from company_expenses where category = 'partner_rental_cost' and vehicle_id = test.zzpp_v('car')::uuid), '1/22000/4');
select test.eq('cost: the profit is the charge less the cost; the To do is done',
  (select format('%s %s %s', q ->> 'charge_cents', q ->> 'cost_cents', q ->> 'profit_cents') from (select app.booking_partner_money(test.id('booking:ZZPP-2')) q) s)
  || ' ' || (select status from tasks where task_type = 'partner_cost_missing' and booking_id = test.id('booking:ZZPP-2')), '30000 22000 8000 done');
select test.eq('report: Admin sees the booking with its profit',
  (select x ->> 'profit_cents' from jsonb_array_elements(public.door(test.id('zzpp_admin'), 'aal2', 'admin_read', 'partner_profit',
     jsonb_build_object('from', test.zzpp_day(0), 'to', test.zzpp_day(90))) -> 'rows') x where x ->> 'booking_number' = 'ZZPP-2'), '8000');
select test.throws('report: customer service cannot read it', $$select public.door(test.id('zzpp_cs'), 'aal2', 'admin_read', 'partner_profit', '{}')$$, '%');
select test.eq('statement: the monthly run and an Admin rebuild skip the partner', app.build_owner_statement((select owner_id from partners where id = test.zzpp_v('pid')::uuid), date '2026-11-01') is null
  and app.build_owner_statement((select owner_id from partners where id = test.zzpp_v('pid')::uuid), date '2026-11-01', test.id('zzpp_admin')) is null, true);
select test.throws('statement: Build one in Admin says the partner has no statement',
  format($q$select public.door(%L, 'aal2', 'admin_do', 'statement_build', jsonb_build_object('owner', %L, 'month', '2026-11-01'))$q$, test.id('zzpp_admin'), (select owner_id from partners where id = test.zzpp_v('pid')::uuid)), '%paid per booking%');
insert into booking_cancellations (booking_id, received_at, cancelled_by, reason, channel, total_paid_cents)
values (test.id('booking:ZZPP-2'), timestamp '2026-11-20 10:00' at time zone 'America/Toronto', 'renter', 'renter_request', 'email', 0);
update bookings set status = 'cancelled' where id = test.id('booking:ZZPP-2');
select test.eq('cost: a cancelled booking takes its cost off the expenses',
  (select count(*)::int from company_expenses where category = 'partner_rental_cost' and vehicle_id = test.zzpp_v('car')::uuid and voided_at is null), 0);

-- ---------------------------------------------------------------- REQ-1076: partner photos stored before copies were shrunk (migration 6656)
create temp table r1076 as select v.id as vid from vehicles v order by v.id limit 1;
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, sort_order, is_cover, alt_text, byte_size, mime_type, variants, background_status, is_public, approved_at)
select vid, 'other', 'other', 'partners/r1076/' || n || '.jpg', 'partners/r1076/' || n || '.jpg', 'approved', 900 + n, false, 'r1076', b, 'image/jpeg', '[]'::jsonb, 'done', true, now()
  from r1076, (values (1, 4887000), (2, 1000000), (3, 200000)) as t(n, b);
update vehicle_photos set plate_auto = null where alt_text = 'r1076';   -- their plates are checked: a photo still waiting for that is left alone (7722, REQ-1393)

select test.eq('lists the big photo with its width unknown and not the 200 KB one, biggest first',
  (select string_agg(x ->> 'path', ',' order by (x ->> 'bytes')::bigint desc) from jsonb_array_elements(public.server_partner_photos_oversized(10)) x where x ->> 'path' like 'partners/r1076/%'),
  'partners/r1076/1.jpg,partners/r1076/2.jpg');

select public.server_partner_photo_resized(jsonb_build_object('photo', (select id from vehicle_photos where original_path = 'partners/r1076/1.jpg'), 'bytes', 240000, 'width', 1600, 'height', 1067, 'mime', 'image/jpeg'));
select public.server_partner_photo_resized(jsonb_build_object('photo', (select id from vehicle_photos where original_path = 'partners/r1076/2.jpg'), 'bytes', 1000000, 'width', 1600, 'height', 1067, 'mime', 'image/jpeg'));
select test.eq('a recorded size at most 1600 px and 1.5 MB is done: nothing is listed again',
  (select count(*) from jsonb_array_elements(public.server_partner_photos_oversized(10)) x where x ->> 'path' like 'partners/r1076/%'), 0::bigint);
select test.eq('the new size is on the photo', (select format('%s %s %s', byte_size, width, height) from vehicle_photos where original_path = 'partners/r1076/1.jpg'), '240000 1600 1067');
select test.ok('a photo outside partners/ is never touched by the recorder', (
  with p as (select id, byte_size from vehicle_photos where original_path not like 'partners/%' limit 1)
  select not exists (select 1 from p) or (select public.server_partner_photo_resized(jsonb_build_object('photo', p.id, 'bytes', 1, 'width', 1, 'height', 1)) is null from p)
    and (select vp.byte_size is not distinct from p.byte_size from vehicle_photos vp join p on p.id = vp.id)));
select test.ok('only the server may call them', not has_function_privilege('anon', 'public.server_partner_photos_oversized(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_partner_photo_resized(jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.server_partner_photos_oversized(integer)', 'execute'));

-- ---------------------------------------------------------------- REQ-1150: the Gemini studio never offers a dead photo (migration 7171)
-- a partner car's photos live in the public bucket: the studio and the worker read them there; a dead file is skipped and the
-- next readable photo of the angle takes its place; the partner re-sync drops a photo whose file is gone and never fetches a
-- dead address again
select test.mk_vehicle('R1150V', 'pa5_prog');
update vehicles set supply_type = 'partner', partner_id = (select id from partners where business_name = 'Zzpp Pa5 Partner') where id = test.id('vehicle:R1150V');
select public.server_partner_crm_photo(jsonb_build_object('vehicle_id', test.id('vehicle:R1150V'), 'url', 'https://example.test/r1150/a.jpg', 'path', 'partners/r1150/a.jpg', 'mime', 'image/jpeg', 'bytes', 1000));
select public.server_partner_crm_photo(jsonb_build_object('vehicle_id', test.id('vehicle:R1150V'), 'url', 'https://example.test/r1150/b.jpg', 'path', 'partners/r1150/b.jpg', 'mime', 'image/jpeg', 'bytes', 1000));
update vehicle_photos set shot_type = 'front_left', angle = 'front_left' where original_path = 'partners/r1150/b.jpg';
select test.eq('REQ-1150 a partner photo is a reference from the public bucket, the same angle first',
  (select string_agg((e ->> 'bucket') || ':' || (e ->> 'path'), ',') from jsonb_array_elements(app.photo_r48_refs(test.id('vehicle:R1150V'), 'front_left')) e),
  'vehicle-public:partners/r1150/b.jpg,vehicle-public:partners/r1150/a.jpg');
select test.eq('REQ-1150 the studio marks a missing file once',
  public.server_studio_dead(test.id('pa5_admin'), '[{"bucket": "vehicle-public", "path": "partners/r1150/a.jpg"}, {"bucket": "vehicle-public", "path": "partners/r1150/a.jpg"}, {"bucket": "documents", "path": "x.pdf"}]'::jsonb), 1);
select test.throws('REQ-1150 only an Admin marks a file dead',
  format($$select public.server_studio_dead(%L, '[]'::jsonb)$$, test.id('pa5_cs')), '%');
select test.eq('REQ-1150 a dead file is never a reference again: the next readable photo takes its place',
  (select string_agg(e ->> 'path', ',') from jsonb_array_elements(app.photo_r48_refs(test.id('vehicle:R1150V'), 'front_left')) e), 'partners/r1150/b.jpg');
select test.ok('REQ-1150 the re-sync lists the stored partner photos not checked yet',
  (select count(*) from jsonb_array_elements(public.server_partner_photos_recheck(200)) x where x ->> 'path' like 'partners/r1150/%') = 2);
select public.server_partner_photo_checked(jsonb_build_object('photo', (select id from vehicle_photos where original_path = 'partners/r1150/b.jpg'), 'readable', true));
select test.eq('REQ-1150 a failed look-up that is not a 404 or 410 (a 5xx, a timeout) keeps the photo',
  public.server_partner_photo_checked(jsonb_build_object('photo', (select id from vehicle_photos where original_path = 'partners/r1150/a.jpg'), 'readable', false, 'status', 503)) ->> 'dropped', 'false');
select public.server_partner_photo_checked(jsonb_build_object('photo', (select id from vehicle_photos where original_path = 'partners/r1150/a.jpg'), 'readable', false, 'status', 404));
select test.eq('REQ-1150 a missing file drops the photo and its copy record, the next photo is the cover, a checked one waits a week',
  (select format('%s %s %s %s', (select replaced_at is not null from vehicle_photos where original_path = 'partners/r1150/a.jpg'),
     (select is_cover from vehicle_photos where original_path = 'partners/r1150/b.jpg'),
     (select count(*) from partner_crm_photos where vehicle_id = test.id('vehicle:R1150V')),
     (select count(*) from jsonb_array_elements(public.server_partner_photos_recheck(200)) x where x ->> 'path' like 'partners/r1150/%'))),
  't t 1 0');
select public.server_partner_crm_photo(jsonb_build_object('vehicle_id', test.id('vehicle:R1150V'), 'url', 'https://example.test/r1150/a.jpg', 'path', 'partners/r1150/a.jpg', 'mime', 'image/jpeg', 'bytes', 1000));
select test.ok('REQ-1150 a photo copied again to the same path is no longer dead',
  not exists (select 1 from photo_dead_sources where bucket = 'vehicle-public' and path = 'partners/r1150/a.jpg'));
select public.server_partner_photo_dead_url(jsonb_build_object('vehicle_id', test.id('vehicle:R1150V'), 'url', 'https://example.test/r1150/a.jpg'));
select test.eq('REQ-1150 an address their site answers 404 for is never fetched again',
  (select count(*) from jsonb_array_elements(public.server_partner_photo_todo(jsonb_build_array(jsonb_build_object('vehicle_id', test.id('vehicle:R1150V'), 'urls', jsonb_build_array('https://example.test/r1150/a.jpg'))))) x
    where x ->> 'vehicle_id' = test.id('vehicle:R1150V')::text), 0::bigint);
select test.ok('REQ-1150 only the server may call them', not has_function_privilege('authenticated', 'public.server_studio_dead(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.server_partner_photo_checked(jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.server_partner_photo_dead_url(jsonb)', 'execute'));

-- REQ-1236 (7365): a partner sends rental agreement files and a VIN list, and says how it keeps track of availability.
select test.mk_user('pf36_user', 'owner');
update owners set kind = 'partner', user_id = test.id('pf36_user') where id = test.id('owner:pa5_partner');
insert into partners (owner_id, business_name, partner_number, status) values (test.id('owner:pa5_partner'), 'Pf36 Rentals', 'PF36', 'active') on conflict do nothing;
select test.ok('REQ-1236 a partner files its rental agreement',
  (public.server_partner_portal(test.id('pf36_user'), 'file_save', jsonb_build_object('kind', 'agreement', 'title', 'Our terms',
    'document', jsonb_build_object('path', 'partners/' || (select id from partners where owner_id = test.id('owner:pa5_partner')) || '/agreements/a.pdf', 'sha256', repeat('a', 64), 'mime', 'application/pdf'))) ->> 'kind') = 'agreement');
select test.throws('REQ-1236 a file stored under another partner is refused', $q$ select public.server_partner_portal(test.id('pf36_user'), 'file_save', jsonb_build_object('kind', 'agreement',
    'document', jsonb_build_object('path', 'partners/other/a.pdf', 'sha256', repeat('a', 64)))) $q$);
select test.ok('REQ-1236 a VIN list is cleaned and counted',
  (public.server_partner_portal(test.id('pf36_user'), 'file_save', jsonb_build_object('kind', 'vin_list', 'vins', jsonb_build_array('1hgcm82633a004352', ' 1HGCM82633A004352 ', '2T1BURHE0JC034461'))) ->> 'vin_count') = '2');
select test.throws('REQ-1236 a bad VIN is refused', $q$ select public.server_partner_portal(test.id('pf36_user'), 'file_save', jsonb_build_object('kind', 'vin_list', 'vins', jsonb_build_array('NOTAVIN'))) $q$);
select test.eq('REQ-1236 a new VIN list replaces the old one',
  (select count(*) from partner_files where kind = 'vin_list' and removed_at is null and partner_id = (select id from partners where owner_id = test.id('owner:pa5_partner'))), 1::bigint);
select test.throws('REQ-1236 availability needs where to find it', $q$ select public.server_partner_portal(test.id('pf36_user'), 'availability', jsonb_build_object('method', 'calendar')) $q$);
select public.server_partner_portal(test.id('pf36_user'), 'availability', jsonb_build_object('method', 'calendar', 'detail', 'https://example.test/cal'));
select test.ok('REQ-1236 the desk and Admin see the files and the availability',
  (app.partner_desk(test.id('pf36_user')) -> 'availability_method' ->> 'method') = 'calendar'
  and jsonb_array_length(app.partner_desk(test.id('pf36_user')) -> 'files') = 2);

-- REQ-1294 (7439): a car with no daily price is not listed with a default one; a rate a person sets ends price on request.
select test.mk_vehicle('PA5N', 'pa5_prog');
update vehicles set price_on_request = true where id = test.id('vehicle:PA5N');
select test.throws('REQ-1294 a car with no price cannot be listed', $q$ insert into vehicle_listings (vehicle_id, slug, headline, status, home_area)
  values (test.id('vehicle:PA5N'), 'pa5-no-price', 'No price car', 'published', 'Leslieville') $q$);
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area) values (test.id('vehicle:PA5N'), 'pa5-no-price', 'No price car', 'draft', 'Leslieville');
select test.throws('REQ-1294 nor published later', $q$ update vehicle_listings set status = 'published' where vehicle_id = test.id('vehicle:PA5N') $q$);
select app.set_rate_card(test.id('vehicle:PA5N'), 50000, null, null, null, now() + interval '1 second', test.id('pa5_admin'), '{}'::jsonb);
select test.ok('REQ-1294 a rate set by a person ends price on request', not (select price_on_request from vehicles where id = test.id('vehicle:PA5N')));
update vehicle_listings set status = 'published' where vehicle_id = test.id('vehicle:PA5N');
select test.eq('REQ-1294 and the car can be listed', (select status from vehicle_listings where vehicle_id = test.id('vehicle:PA5N')), 'published'::text);
