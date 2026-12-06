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
