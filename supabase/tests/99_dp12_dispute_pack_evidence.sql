-- 99 REQ-037 (migration 5476, owner Nov 29 14:45): the dispute pack's evidence carries the signed rental agreement made by
-- the e-sign flow (its signed copy is titled 'Rental agreement RA-..., signed', which the old 'signed%' filter never
-- matched), with each signature's drawing, name, time, IP, place, device and ID check, and every evidence class the
-- platform holds: calls with transcripts, website activity, Tracker readings, the invoice, the card charge. Voided
-- agreements with the same number come first, as on CC-10468. Fixtures "dp12"; example.test only.
select test.suite('99 dp12 dispute pack evidence');
-- REQ-691: this file is not about a new lead's first touch (the welcome email, text and call, 5650); that has its own test
create temp table lft_was as select lead_first_touch_enabled from program_settings;
update program_settings set lead_first_touch_enabled = false;
grant usage on schema test to service_role;
create temp table dp12_was as select esign_strict, esign_code_required, booking_licence_required, amend_without_signature, esign_typed_fallback from program_settings limit 1;
update program_settings set esign_strict = true, esign_code_required = true, booking_licence_required = false, amend_without_signature = false, esign_typed_fallback = false;

select test.mk_user('dp12_admin', 'admin');
select test.mk_user('dp12_cs', 'va', 'cs');
select test.mk_owner('dp12_o');
select test.mk_vehicle('DP12V', 'dp12_o');
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area) values (test.id('vehicle:DP12V'), 'dp12-test', 'Dispute pack test car', 'published', 'Leslieville');
create table test.dp12 (k text primary key, v uuid);
insert into test.dp12 select 'b', (app.submit_booking_request(jsonb_build_object(
    'request_key', 'dp12-key-b', 'vehicle_id', test.id('vehicle:DP12V'),
    'pickup_at', date_trunc('hour', now() + interval '50 days') + interval '3 hours', 'return_at', date_trunc('hour', now() + interval '53 days') + interval '3 hours',
    'booking_type', 'standard', 'coverage_option', 1,
    'renter', jsonb_build_object('full_name', 'Dana Example', 'date_of_birth', '1991-06-06', 'email', 'dana.dp12@example.test', 'mobile', '416-555-0112',
                                 'licence_class', 'G', 'licence_issuer', 'ON', 'licence_number', 'D1200-00000-00606', 'licence_expiry', '2031-06-06',
                                 'address_line1', '12 Example Street', 'city', 'Toronto', 'province', 'ON', 'postal_code', 'M5H 2N2'),
    'additional_drivers', '[]'::jsonb,
    'consents', jsonb_build_object('terms', jsonb_build_object('accepted', true, 'version', 't', 'text', 'I agree.'),
                                   'privacy', jsonb_build_object('accepted', true, 'version', 'p', 'text', 'I agree.')))) ->> 'booking_id')::uuid;
create function test.dp12b() returns uuid language sql stable as $$ select v from test.dp12 where k = 'b' $$;
create function test.dp12u() returns uuid language sql stable security definer as $$
  select r.user_id from public.bookings b join public.renters r on r.id = b.renter_id where b.id = test.dp12b() $$;
create function test.dp12_signer() returns uuid language sql stable security definer as $$
  select g.id from public.rental_agreement_signers g join public.rental_agreements a on a.id = g.agreement_id
   where a.booking_id = test.dp12b() and a.status = 'open' and g.signer_role = 'renter' limit 1 $$;
create function test.dp12_ev(p_pack text) returns jsonb language sql stable as $$ select public.server_dispute_evidence((select v from test.dp12 where k = p_pack)) $$;
grant execute on all functions in schema test to authenticated, anon, service_role;
grant select on test.dp12 to authenticated, service_role;

update drivers set licence_number = 'D1200-00000-00606', licence_expiry = '2031-06-06', licence_issuer = 'ON'
 where id = (select driver_id from booking_drivers where booking_id = test.dp12b() and role = 'renter');
update booking_drivers set licence_number = 'D1200-00000-00606', licence_expiry = '2031-06-06', licence_issuer = 'ON' where booking_id = test.dp12b() and role = 'renter';
insert into coverage_proofs (booking_id, coverage_option, status, insurer_name, policy_number, policy_expiry)
values (test.dp12b(), 1, 'submitted', 'Example Mutual', 'TEST-POLICY-12', current_date + 300);
do $$
declare k text;
begin
  foreach k in array array['licence_front', 'licence_back', 'selfie'] loop
    perform app.register_verification_upload(test.dp12b(), test.dp12u(), k, (select driver_id from booking_drivers where booking_id = test.dp12b() and role = 'renter'),
      'renters/dp12/' || k || '-' || gen_random_uuid() || '.jpg', repeat('e', 64), 'image/jpeg', null, 'identity');
  end loop;
end $$;
select app.send_offer(test.dp12b(), test.id('dp12_cs'));
select public.renter_approve_offer(test.dp12b(), 1, test.dp12u());
-- three agreements opened and voided first, the same number each time (as CC-10468's RA-20038)
do $$
begin
  for i in 1..3 loop
    perform public.renter_open_agreement(test.dp12b(), test.dp12u(), 'rental-test', repeat('a', 64), 'bookings/' || test.dp12b() || '/agreement-' || i || '.pdf');
    update rental_agreements set status = 'voided', voided_at = now() - make_interval(mins => 10 - i), void_reason = 'dp12 test: opened again'
     where booking_id = test.dp12b() and status = 'open';
  end loop;
end $$;
select public.renter_open_agreement(test.dp12b(), test.dp12u(), 'rental-test', repeat('a', 64), 'bookings/' || test.dp12b() || '/agreement.pdf');

-- the renter signs with a drawing, the full name, the place from the IP address and the ID check
do $$
declare
  v uuid;
  k text;
begin
  v := (public.server_esign_start(jsonb_build_object('context', 'rental_agreement', 'signer_ref', test.dp12_signer(), 'ip', '203.0.113.12', 'user_agent', 'dp12 phone browser',
                                                     'documents', '[{"title":"t","sha256":"x"}]'::jsonb)) ->> 'id')::uuid;
  insert into test.dp12 values ('session', v);
  perform public.server_esign_code_set(v, 'email', repeat('c', 64), '203.0.113.12', 'dp12 phone browser');
  perform public.server_esign_code_check(v, repeat('c', 64), '203.0.113.12', 'dp12 phone browser');
  perform public.server_esign_step(v, 'viewed', '{}', '203.0.113.12', 'dp12 phone browser');
  for k in select unnest(required_initials) from esign_sessions where id = v loop
    perform public.server_esign_step(v, 'initial', jsonb_build_object('code', k, 'path', 'esign/' || v || '/initials-' || k || '.png'), '203.0.113.12', 'dp12 phone browser');
  end loop;
  for k in select unnest(required_consents) from esign_sessions where id = v loop
    perform public.server_esign_step(v, 'consent', jsonb_build_object('code', k, 'text', 'I agree'), '203.0.113.12', 'dp12 phone browser');
  end loop;
  perform public.server_esign_step(v, 'signature', jsonb_build_object('method', 'drawn', 'path', 'esign/' || v || '/signature-a.png', 'id_match', 'match', 'id_match_reason', 'Same shapes',
    'ip_place', jsonb_build_object('city', 'Toronto', 'region', 'ON', 'country', 'CA')), '203.0.113.12', 'dp12 phone browser');
  perform public.server_esign_step(v, 'full_name', '{"full_name":"Dana Example"}', '203.0.113.12', 'dp12 phone browser');
  perform public.renter_sign_agreement(test.dp12b(), test.dp12u(), 'I sign.', repeat('a', 64),
    '[{"code":"tracking_disabling","version":"v","text":"t"},{"code":"identity_verification","version":"v","text":"t"},{"code":"electronic_signature","version":"v","text":"t"},{"code":"card_authorization","version":"v","text":"t"}]'::jsonb,
    null, 'esign/' || v || '/signature-a.png', '203.0.113.12', 'dp12 phone browser');
end $$;
-- completed, and the signed copy stored the way the web's signed-copy job stores it (app.attach_signed_agreement)
update signature_requests set status = 'completed', completed_at = now() - interval '20 minutes'
 where id = (select signature_request_id from rental_agreements where booking_id = test.dp12b() and status = 'signed');
update rental_agreements set status = 'completed', completed_at = now() - interval '20 minutes' where booking_id = test.dp12b() and status = 'signed';
select app.attach_signed_agreement((select signature_request_id from rental_agreements where booking_id = test.dp12b() and status = 'completed'),
  'bookings/' || test.dp12b() || '/agreement-dp12-signed.pdf', repeat('d', 64));

-- the other evidence the platform holds
update bookings set handed_over_at = now() - interval '3 days' where id = test.dp12b();
insert into phone_threads (id, number, renter_id, booking_id) values (test.id('dp12:thread'), '+14165550112', (select renter_id from bookings where id = test.dp12b()), test.dp12b());
insert into phone_activity (thread_id, kind, direction, started_at, ended_at, duration_seconds, booking_id, transcript, ai_summary) values
  (test.id('dp12:thread'), 'call', 'in', now() - interval '4 days', now() - interval '4 days' + interval '3 minutes', 180, test.dp12b(),
   '[{"who":"them","text":"I made this booking myself."}]'::jsonb, 'The customer asks about the car.'),
  (test.id('dp12:thread'), 'call', 'in', now() - interval '1 day', now() - interval '1 day' + interval '2 minutes', 120, test.dp12b(),
   '[{"who":"them","text":"This charge is legitimate."}]'::jsonb, null);
insert into visitor_sessions (id, visitor_id, renter_id, started_at, last_seen_at, city, region, country, device, landing_path, page_views)
values (test.id('dp12:visit'), test.id('dp12:visitor'), (select renter_id from bookings where id = test.dp12b()),
        (select pickup_at - interval '2 days' from bookings where id = test.dp12b()), (select pickup_at - interval '2 days' + interval '30 minutes' from bookings where id = test.dp12b()),
        'Toronto', 'ON', 'CA', 'phone', '/cars', 9);
insert into visitor_events (session_id, at, kind, path, booking_id) values
  (test.id('dp12:visit'), (select pickup_at - interval '30 days' from bookings where id = test.dp12b()), 'page_view', '/old-visit', null),
  (test.id('dp12:visit'), (select pickup_at - interval '2 days' from bookings where id = test.dp12b()), 'car_view', '/cars/dp12-test', null),
  (test.id('dp12:visit'), (select pickup_at - interval '2 days' + interval '20 minutes' from bookings where id = test.dp12b()), 'pay_viewed', '/pay', test.dp12b());
insert into tracker_trips (vehicle_id, booking_id, started_at, ended_at, km, max_speed_kmh)
values (test.id('vehicle:DP12V'), test.dp12b(), now() - interval '2 days', now() - interval '2 days' + interval '40 minutes', 31.5, 96);
insert into tracker_points (vehicle_id, at, lat_e6, lng_e6, speed_kmh)
select test.id('vehicle:DP12V'), now() - interval '2 days' + make_interval(mins => g), 43700000 + g * 100, -79300000 + g * 100, 50 from generate_series(0, 700) g;
insert into dispute_packs (id, booking_id, stripe_dispute_ref) values (test.id('dp12:pack'), test.dp12b(), 'du_test_dp12');
insert into dispute_packs (id, booking_id) values (test.id('dp12:feepack'), test.dp12b());
insert into test.dp12 values ('pack', test.id('dp12:pack')), ('feepack', test.id('dp12:feepack'));

-- ---------------------------------------------------------------- 1. the cause, and the signed agreement in the pack
select test.eq('cause: the signed copy is titled "Rental agreement ..., signed", which the old filter (title ilike ''signed%'') never matched',
  (select count(*) filter (where d.title ilike 'Rental agreement %, signed') || '/' || count(*) filter (where d.title ilike 'signed%')
     from documents d where d.booking_id = test.dp12b() and d.kind = 'rental_agreement'), '1/0');
select test.eq('agreement: one agreement in the pack, the completed one (the three voided with the same number are not)',
  (select count(*) || '/' || max(a ->> 'status') || '/' || max(a ->> 'kind') from jsonb_array_elements(test.dp12_ev('pack') -> 'agreements') a), '1/completed/rental_agreement');
select test.eq('agreement: its signed PDF is the stored signed copy',
  test.dp12_ev('pack') -> 'agreements' -> 0 -> 'signed_document' ->> 'path', 'bookings/' || test.dp12b() || '/agreement-dp12-signed.pdf');
select test.eq('agreement: the renter''s drawing, full name, IP, place, device and ID check',
  (select (g ->> 'method') || '|' || (g ->> 'drawing') || '|' || (g ->> 'full_name') || '|' || (g ->> 'ip_address') || '|' || (g -> 'place' ->> 'city') || '|' || (g ->> 'user_agent') || '|' || (g ->> 'id_match')
     from jsonb_array_elements(test.dp12_ev('pack') -> 'agreements' -> 0 -> 'signers') g where g ->> 'role' = 'renter'),
  'drawn|esign/' || (select v from test.dp12 where k = 'session') || '/signature-a.png|Dana Example|203.0.113.12|Toronto|dp12 phone browser|match');
select test.eq('agreement: the signing session''s audit trail goes with it',
  (select jsonb_array_length(g -> 'session' -> 'events') > 0 from jsonb_array_elements(test.dp12_ev('pack') -> 'agreements' -> 0 -> 'signers') g where g ->> 'role' = 'renter'), true);
select test.eq('checklist: "The signed rental agreement" is done',
  (select (c ->> 'done')::boolean from jsonb_array_elements(app.dispute_pack_view(test.id('dp12_admin'), jsonb_build_object('booking', test.dp12b())) -> 'checklist') c where c ->> 'key' = 'agreement'), true);

-- ---------------------------------------------------------------- 2. every evidence class with data is in the pack
select test.eq('comms: a card dispute carries every call with its transcript, also after the handover',
  (select count(*) || '/' || bool_and(i ->> 'transcript_text' is not null) from jsonb_array_elements(test.dp12_ev('pack') #> '{comms,items}') i where i ->> 'kind' = 'call')
    || '/' || (test.dp12_ev('pack') #>> '{comms,full}'), '2/true/true');
select test.eq('comms: a pack that is not a card dispute stops at the car being received (REQ-301)',
  (select count(*) || '/' || max(i ->> 'transcript_text') from jsonb_array_elements(test.dp12_ev('feepack') #> '{comms,items}') i where i ->> 'kind' = 'call')
    || '/' || (test.dp12_ev('feepack') #>> '{comms,full}'), '1/them: I made this booking myself./false');
select test.eq('licence: front, back and selfie', (select count(*) from jsonb_array_elements(test.dp12_ev('pack') -> 'licence')), 3::bigint);
select test.eq('activity: the website visit and its steps in the booking window (a step 30 days before the pickup is not)',
  jsonb_array_length(test.dp12_ev('pack') #> '{activity,sessions}') || '/' || jsonb_array_length(test.dp12_ev('pack') #> '{activity,events}') || '/' || (test.dp12_ev('pack') #>> '{activity,sessions,0,city}'), '1/2/Toronto');
select test.eq('tracker: the trip, and at most 300 readings evenly spaced with the last one kept',
  jsonb_array_length(test.dp12_ev('pack') #> '{tracker,trips}') || '/' || (test.dp12_ev('pack') #>> '{tracker,point_count}') || '/'
    || (jsonb_array_length(test.dp12_ev('pack') #> '{tracker,points}') between 200 and 302)::text, '1/701/true');
select test.eq('invoice: the booking''s invoice is in the pack', jsonb_typeof(test.dp12_ev('pack') #> '{invoice,lines}'), 'array');

update bookings set handed_over_at = null where id = test.dp12b();
select test.eq('comms: not handed over yet, a pack that is not a card dispute stops at the pickup time',
  (select pickup_at from bookings where id = test.dp12b()) = (test.dp12_ev('feepack') #>> '{comms,cut_at}')::timestamptz, true);
update rental_agreements set status = 'signed' where booking_id = test.dp12b() and status = 'completed';
select test.eq('checklist: a signed agreement with its signed copy counts too',
  (select (c ->> 'done')::boolean from jsonb_array_elements(app.dispute_pack_view(test.id('dp12_admin'), jsonb_build_object('booking', test.dp12b())) -> 'checklist') c where c ->> 'key' = 'agreement'), true);

-- ---------------------------------------------------------------- 3. the server only
select test.throws('functions: the signer helper is for the server only',
  'set local role authenticated; select app.dispute_signer(null, null, null, null, null, null, null, null, null, null)', 'permission denied');

update program_settings set esign_strict = w.esign_strict, esign_code_required = w.esign_code_required, booking_licence_required = w.booking_licence_required,
       amend_without_signature = w.amend_without_signature, esign_typed_fallback = w.esign_typed_fallback from dp12_was w;
update program_settings set lead_first_touch_enabled = w.lead_first_touch_enabled from lft_was w;
