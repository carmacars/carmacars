-- 99 REQ-186 (migration 5420): every e-signature is drawn with the full name typed in its own field, the place and the ID
-- comparison are recorded, a mismatch asks for one more drawing then flags staff, the connector reads the agreement it
-- lists (not a voided one with the same number), and every completed agreement gets its signed PDF. Fixtures "h67".
select test.suite('99 REQ-186 drawn signatures');
grant usage on schema test to service_role;
create temp table h67_was as select esign_strict, esign_code_required, booking_licence_required, amend_without_signature, esign_typed_fallback from program_settings limit 1;
update program_settings set esign_strict = true, esign_code_required = true, booking_licence_required = false, amend_without_signature = false, esign_typed_fallback = true;

select test.mk_user('h67_cs', 'va', 'cs');
select test.mk_owner('h67_o');
select test.mk_vehicle('H67V', 'h67_o');
insert into vehicle_listings (vehicle_id, slug, headline, status, home_area) values (test.id('vehicle:H67V'), 'h67-test', 'Signature test car', 'published', 'Leslieville');
create table test.h67 (k text primary key, v uuid);
insert into test.h67 select 'b', (app.submit_booking_request(jsonb_build_object(
    'request_key', 'h67-key-b', 'vehicle_id', test.id('vehicle:H67V'),
    'pickup_at', date_trunc('hour', now() + interval '44 days') + interval '3 hours', 'return_at', date_trunc('hour', now() + interval '47 days') + interval '3 hours',
    'booking_type', 'standard', 'coverage_option', 1,
    'renter', jsonb_build_object('full_name', 'Hana Signer', 'date_of_birth', '1990-05-05', 'email', 'hana.h67@example.test', 'mobile', '416-555-0167',
                                 'licence_class', 'G', 'licence_issuer', 'ON', 'licence_number', 'H6700-00000-00505', 'licence_expiry', '2031-05-05',
                                 'address_line1', '67 Example Street', 'city', 'Toronto', 'province', 'ON', 'postal_code', 'M5H 2N2'),
    'additional_drivers', '[]'::jsonb,
    'consents', jsonb_build_object('terms', jsonb_build_object('accepted', true, 'version', 't', 'text', 'I agree.'),
                                   'privacy', jsonb_build_object('accepted', true, 'version', 'p', 'text', 'I agree.')))) ->> 'booking_id')::uuid;
create function test.h67b() returns uuid language sql stable as $$ select v from test.h67 where k = 'b' $$;
create function test.h67u() returns uuid language sql stable security definer as $$
  select r.user_id from public.bookings b join public.renters r on r.id = b.renter_id where b.id = test.h67b() $$;
create function test.h67_signer() returns uuid language sql stable security definer as $$
  select g.id from public.rental_agreement_signers g join public.rental_agreements a on a.id = g.agreement_id
   where a.booking_id = test.h67b() and a.status = 'open' and g.signer_role = 'renter' limit 1 $$;
create function test.h67_consents() returns jsonb language sql immutable as $$
  select '[{"code":"tracking_disabling","version":"v","text":"t"},{"code":"identity_verification","version":"v","text":"t"},{"code":"electronic_signature","version":"v","text":"t"},{"code":"card_authorization","version":"v","text":"t"}]'::jsonb $$;
create function test.h67_session(p_ref uuid) returns uuid language plpgsql as $$
declare
  v uuid;
  k text;
begin
  v := (public.server_esign_start(jsonb_build_object('context', 'rental_agreement', 'signer_ref', p_ref, 'ip', '203.0.113.67', 'user_agent', 'h67 device',
                                                     'documents', '[{"title":"t","sha256":"x"}]'::jsonb)) ->> 'id')::uuid;
  perform public.server_esign_code_set(v, 'email', repeat('c', 64), '203.0.113.67', 'h67 device');
  perform public.server_esign_code_check(v, repeat('c', 64), '203.0.113.67', 'h67 device');
  perform public.server_esign_step(v, 'viewed', '{}', '203.0.113.67', 'h67 device');
  for k in select unnest(required_initials) from esign_sessions where id = v loop
    perform public.server_esign_step(v, 'initial', jsonb_build_object('code', k, 'path', 'esign/' || v || '/initials-' || k || '.png'), '203.0.113.67', 'h67 device');
  end loop;
  for k in select unnest(required_consents) from esign_sessions where id = v loop
    perform public.server_esign_step(v, 'consent', jsonb_build_object('code', k, 'text', 'I agree'), '203.0.113.67', 'h67 device');
  end loop;
  return v;
end $$;
grant execute on all functions in schema test to authenticated, anon, service_role;
grant select on test.h67 to authenticated, service_role;
create temp table h67_x (k text primary key, v text);

update drivers set licence_number = 'H6700-00000-00505', licence_expiry = '2031-05-05', licence_issuer = 'ON'
 where id = (select driver_id from booking_drivers where booking_id = test.h67b() and role = 'renter');
update booking_drivers set licence_number = 'H6700-00000-00505', licence_expiry = '2031-05-05', licence_issuer = 'ON' where booking_id = test.h67b() and role = 'renter';
insert into coverage_proofs (booking_id, coverage_option, status, insurer_name, policy_number, policy_expiry)
values (test.h67b(), 1, 'submitted', 'Example Mutual', 'TEST-POLICY-67', current_date + 300); -- date-safe: a policy expiry far ahead, not a due date
select app.send_offer(test.h67b(), test.id('h67_cs'));
select public.renter_approve_offer(test.h67b(), 1, test.h67u());
-- a first agreement opened and voided: the next one keeps the same number (as CC-10468's RA-20038 did)
select public.renter_open_agreement(test.h67b(), test.h67u(), 'rental-test', repeat('a', 64), 'bookings/' || test.h67b() || '/agreement.pdf');
insert into h67_x select 'first', id::text from rental_agreements where booking_id = test.h67b() and status = 'open';
update rental_agreements set status = 'voided', voided_at = now() - interval '1 minute', void_reason = 'h67 test: opened again' where id = (select v::uuid from h67_x where k = 'first');
select public.renter_open_agreement(test.h67b(), test.h67u(), 'rental-test', repeat('a', 64), 'bookings/' || test.h67b() || '/agreement.pdf');

-- ---------------------------------------------------------------- 1. drawn only, the full name in its own field
insert into h67_x values ('s', test.h67_session(test.h67_signer())::text);
select test.throws('drawn only: a typed signature is refused even with the typed fallback setting on',
  format($$select public.server_esign_step(%L, 'signature', '{"method":"typed","path":"Hana Signer"}')$$, (select v from h67_x where k = 's')), 'Draw your signature');
select test.throws('full name: fewer than 3 letters is refused',
  format($$select public.server_esign_step(%L, 'full_name', '{"full_name":"H"}')$$, (select v from h67_x where k = 's')), 'Type your full name');
select public.server_esign_step((select v::uuid from h67_x where k = 's'), 'signature',
  jsonb_build_object('method', 'drawn', 'path', 'esign/' || (select v from h67_x where k = 's') || '/signature-a.png', 'id_match', 'mismatch', 'id_match_reason', 'Different letters',
                     'ip_place', jsonb_build_object('city', 'Toronto', 'region', 'ON', 'country', 'CA')), '203.0.113.68', 'h67 device');
select test.eq('ready: a drawing without the full name is not ready to sign',
  (select app.esign_is_ready(s) from esign_sessions s where id = (select v::uuid from h67_x where k = 's')), false);
select test.eq('full name: a name that differs is kept (the session is ready)',
  (select (public.server_esign_step((select v::uuid from h67_x where k = 's'), 'full_name', '{"full_name":"Jane Doe"}') ->> 'ready')), 'true');
select test.eq('full name: a name that differs raises one To do for staff',
  (select count(*) from tasks where task_type like 'signature%' and booking_id = test.h67b() and detail like '%Jane Doe%'), 1::bigint);
select test.eq('full name: the right name makes the session ready',
  (public.server_esign_step((select v::uuid from h67_x where k = 's'), 'full_name', '{"full_name":"Hana Signer"}') ->> 'ready'), 'true');
select test.eq('full name: kept on the session',
  (select full_name from esign_sessions where id = (select v::uuid from h67_x where k = 's')), 'Hana Signer');

-- ---------------------------------------------------------------- 2. the place and the ID comparison
select test.eq('place: no device location, so the IP address city, labelled ip, with the address',
  (select (ip_place ->> 'source') || '/' || (ip_place ->> 'city') || '/' || (ip_place ->> 'ip') from esign_sessions where id = (select v::uuid from h67_x where k = 's')), 'ip/Toronto/203.0.113.68');
select test.eq('ID check: the result and the reason are kept',
  (select id_match || '/' || id_match_reason from esign_sessions where id = (select v::uuid from h67_x where k = 's')), 'mismatch/Different letters');
select test.eq('ID check: a mismatch raises one high To do on the booking',
  (select count(*) || '/' || max(priority) from tasks where task_type = 'signature_id_review' and booking_id = test.h67b()), '1/high');
-- 6716 (REQ-1110): the comparison's answer after signing: kept, the same one To do (never a second), nonsense refused
select test.eq('ID check after signing: an unclear answer is accepted', public.server_esign_id_match_set((select v::uuid from h67_x where k = 's'), 'unsure', 'Too faint'), true);
select test.eq('ID check after signing: an unclear answer is kept and the To do stays one',
  (select id_match || '/' || id_match_reason from esign_sessions where id = (select v::uuid from h67_x where k = 's'))  || '/'
  || (select count(*) from tasks where task_type = 'signature_id_review' and booking_id = test.h67b()), 'unsure/Too faint/1');
select test.eq('ID check after signing: an unknown result changes nothing', public.server_esign_id_match_set((select v::uuid from h67_x where k = 's'), 'great', 'x'), false);
select public.server_esign_id_match_set((select v::uuid from h67_x where k = 's'), 'mismatch', 'Different letters');
-- REQ-1563 (8020): a check that got no answer is asked again by itself, and only then by a person
update tasks set status = 'done', completed_at = now() where task_type = 'signature_id_review' and booking_id = test.h67b();
update esign_sessions set signed_at = now(), id_match_tries = 0 where id = (select v::uuid from h67_x where k = 's');
select public.server_esign_id_match_set((select v::uuid from h67_x where k = 's'), 'no_answer', 'The model did not answer');
select test.eq('REQ-1563: no answer is not checked yet, raises no To do and is not asked again at once',
  (select id_match || '/' || id_match_tries from esign_sessions where id = (select v::uuid from h67_x where k = 's')) || '/'
  || (select count(*) from tasks where task_type = 'signature_id_review' and booking_id = test.h67b() and status = 'open') || '/' || jsonb_array_length(public.server_esign_recheck_claim(2)), 'not_checked/1/0/0');
update esign_sessions set id_match_at = now() - interval '1 day' where id = (select v::uuid from h67_x where k = 's');
select test.eq('REQ-1563: later the job takes it, once', jsonb_array_length(public.server_esign_recheck_claim(2)) || '/' || jsonb_array_length(public.server_esign_recheck_claim(2)), '1/0');
update esign_sessions set id_match_at = now() - interval '1 day', id_match_tries = 5 where id = (select v::uuid from h67_x where k = 's');
select test.eq('REQ-1563: after the last try nothing is compared', jsonb_array_length(public.server_esign_recheck_claim(2)), 0);
select test.eq('REQ-1563: after the last try a person is asked',
  (select id_match from esign_sessions where id = (select v::uuid from h67_x where k = 's')) || '/'
  || (select count(*) from tasks where task_type = 'signature_id_review' and booking_id = test.h67b() and status = 'open'), 'unsure/1');
update tasks set detail = replace(detail, 'The check did not answer in five tries', 'The model did not answer: a person checks it'), priority = 'normal' where task_type = 'signature_id_review' and booking_id = test.h67b() and status = 'open';
select public.server_esign_id_match_set((select v::uuid from h67_x where k = 's'), 'mismatch', 'Other letters');
select test.eq('REQ-1563: a real answer later shows on the same To do', (select (detail like '%found different against%Other letters%') || '/' || (detail like '%did not answer%') || '/' || priority
  from tasks where task_type = 'signature_id_review' and booking_id = test.h67b() and status = 'open'), 'true/false/high');
select public.server_esign_id_match_set((select v::uuid from h67_x where k = 's'), 'match', 'Similar');
select test.eq('REQ-1563: a match later closes the To do', (select count(*) from tasks where task_type = 'signature_id_review' and booking_id = test.h67b() and status = 'open'), 0::bigint);
select public.server_esign_id_match_set((select v::uuid from h67_x where k = 's'), 'mismatch', 'Different letters');
select test.eq('ID check after signing: the browser roles cannot write it', has_function_privilege('authenticated', 'public.server_esign_id_match_set(uuid, text, text)', 'execute'), false);
select test.eq('ID check: the certificate carries the name, the place and the check',
  (select (j ->> 'full_name') || '/' || (j -> 'ip_place' ->> 'city') || '/' || (j ->> 'id_match') from app.esign_cert_json((select v::uuid from h67_x where k = 's')) j), 'Hana Signer/Toronto/mismatch');
-- 5434: the function the signed copy reads (public.server_esign_certificate) carries them too, not only app.esign_cert_json
update esign_sessions set signed_at = now() where id = (select v::uuid from h67_x where k = 's');
select test.eq('ID check: the certificate the signed copy reads carries the name, the place and the check',
  (select (j -> 0 ->> 'full_name') || '/' || (j -> 0 -> 'ip_place' ->> 'city') || '/' || (j -> 0 ->> 'id_match')
     from public.server_esign_certificate((select context from esign_sessions where id = (select v::uuid from h67_x where k = 's')),
                                          array[(select signer_ref from esign_sessions where id = (select v::uuid from h67_x where k = 's'))]) j), 'Hana Signer/Toronto/mismatch');
update esign_sessions set signed_at = null where id = (select v::uuid from h67_x where k = 's');
select test.eq('redraw: asked once per session',
  public.server_esign_redraw((select v::uuid from h67_x where k = 's'), 'Different letters') || '/' || public.server_esign_redraw((select v::uuid from h67_x where k = 's'), 'again'), 'true/false');
select test.eq('redraw: in the audit trail',
  (select count(*) from esign_events where session_id = (select v::uuid from h67_x where k = 's') and kind = 'redraw_asked'), 1::bigint);
select test.eq('ID image: none on file for this signer', public.server_esign_id_image((select v::uuid from h67_x where k = 's')) is null, true);
insert into documents (id, kind, storage_bucket, storage_path, booking_id) values (test.id('doc:h67_lic'), 'id_front', 'identity', 'h67/licence-front.jpg', test.h67b());
insert into identity_verifications (driver_id, booking_id, method, id_front_document_id)
select driver_id, test.h67b(), 'staff_review', test.id('doc:h67_lic') from booking_drivers where booking_id = test.h67b() and role = 'renter';
select test.eq('ID image: the front of the signer''s ID check', public.server_esign_id_image((select v::uuid from h67_x where k = 's')) ->> 'path', 'h67/licence-front.jpg');
select test.throws('functions: the ID image is for the server only', 'set local role authenticated; select public.server_esign_id_image(gen_random_uuid())', 'permission denied');

-- ---------------------------------------------------------------- REQ-1287 (7415): signing progress is kept
create function test.h67_start(p_method text default 'remote') returns uuid language sql as $$
  select (public.server_esign_start(jsonb_build_object('context', 'rental_agreement', 'signer_ref', test.h67_signer(), 'method', p_method,
            'collected_by', case when p_method = 'in_person' then test.id('h67_cs') end,
            'documents', public.server_esign_signer(null, null, test.h67_signer()) -> 'documents')) ->> 'id')::uuid $$;
insert into h67_x values ('k', test.h67_start()::text);
select public.server_esign_code_set((select v::uuid from h67_x where k = 'k'), 'email', repeat('c', 64), '203.0.113.67', 'h67 device');
select public.server_esign_code_check((select v::uuid from h67_x where k = 'k'), repeat('c', 64), '203.0.113.67', 'h67 device');
select public.server_esign_step((select v::uuid from h67_x where k = 'k'), 'viewed', '{}');
select public.server_esign_step((select v::uuid from h67_x where k = 'k'), 'initial', jsonb_build_object('code', c, 'path', 'esign/k/initials-' || c || '.png'))
  from unnest((select required_initials from esign_sessions where id = (select v::uuid from h67_x where k = 'k'))) c;
select public.server_esign_step((select v::uuid from h67_x where k = 'k'), 'consent', jsonb_build_object('code', c, 'text', 'I agree'))
  from unnest((select required_consents from esign_sessions where id = (select v::uuid from h67_x where k = 'k'))) c;
select public.server_esign_step((select v::uuid from h67_x where k = 'k'), 'signature',
  '{"method":"drawn","path":"esign/k/signature-k.png","full_name":"Hana Signer"}');
update esign_sessions set created_at = now() - interval '3 days', otp_sent_at = now() - interval '3 days', otp_verified_at = now() - interval '3 hours'
 where id = (select v::uuid from h67_x where k = 'k');
select test.eq('kept: three days later the same session is picked up', test.h67_start()::text, (select v from h67_x where k = 'k'));
select test.eq('kept: and it is still ready to sign', (select app.esign_is_ready(s) from esign_sessions s where id = (select v::uuid from h67_x where k = 'k')), true);
select test.eq('kept: the name and the drawings come back',
  (select (j ->> 'full_name') || '/' || (j ->> 'signature_path') || '/' || (j ->> 'initials_path' like 'esign/k/initials-%')
     from public.server_esign_kept((select v::uuid from h67_x where k = 'k')) j), 'Hana Signer/esign/k/signature-k.png/true');
create temp table h67_sha as select a.id, a.document_sha256 from rental_agreements a where a.booking_id = test.h67b() and a.status = 'open';
update rental_agreements set document_sha256 = repeat('b', 64) where id = (select id from h67_sha);
select test.eq('kept: a changed text ends the old session (not ready, nothing restored)',
  (select app.esign_is_ready(s)::text || '/' || coalesce(public.server_esign_kept(s.id)::text, 'none') from esign_sessions s where id = (select v::uuid from h67_x where k = 'k')), 'false/none');
select test.eq('kept: and the new text starts a new session', test.h67_start()::text <> (select v from h67_x where k = 'k'), true);
update rental_agreements set document_sha256 = (select document_sha256 from h67_sha) where id = (select id from h67_sha);
update esign_sessions set otp_verified_at = now() - interval '2 days', created_at = now() + interval '1 second' - interval '3 hours'
 where id = (select v::uuid from h67_x where k = 'k');
select test.eq('kept: a required code from two days ago is asked again', test.h67_start()::text, (select v from h67_x where k = 'k'));
select test.eq('kept: until then nothing is restored or ready',
  (select app.esign_is_ready(s)::text || '/' || coalesce(public.server_esign_kept(s.id)::text, 'none') from esign_sessions s where id = (select v::uuid from h67_x where k = 'k')), 'false/none');
insert into h67_x values ('ip', test.h67_start('in_person')::text);
update esign_sessions set created_at = now() - interval '3 hours' where id = (select v::uuid from h67_x where k = 'ip');
select test.eq('kept: a signature collected by staff still starts again after 2 hours', test.h67_start('in_person')::text <> (select v from h67_x where k = 'ip'), true);
-- REQ-1456 (7850): the owner's, investor's and staff documents too, for their two hours; a co-signer's emailed link restores nothing
create function test.h67_kept(p_context text, p_age interval, p_verified boolean) returns text language sql as $$
  with s as (insert into esign_sessions (context, signer_ref, signer_role, signer_name, method, documents, email, required_initials, required_consents, full_name, signature_method, signature_path, otp_verified_at, created_at)
    values (p_context, test.id('h67_cs'), 'signer', 'Doc Signer', 'remote', '[{"kind": "request", "ref": "x", "title": "T", "sha256": "a"}]', 'doc@example.test', '{}', '{}', 'Doc Signer', 'drawn', 'esign/d/sig.png',
            case when p_verified then now() end, now() - p_age) returning id) select id::text from s $$;
create temp table h67_docs as select n, test.h67_kept(c, a, v)::uuid as id from (values (1, 'documents', interval '1 hour', true), (2, 'documents', interval '3 hours', true),
  (3, 'documents', interval '1 hour', false), (4, 'owner_cosigner', interval '1 hour', true)) x(n, c, a, v);
select test.eq('kept: a document signing opened again brings back the name and the drawing; not after two hours, not before its code, not on a co-signer''s link',
  (select string_agg(coalesce(public.server_esign_kept(x.id) ->> 'signature_path', 'none'), '/' order by n) from h67_docs x),
  'esign/d/sig.png/none/none/none');
select test.eq('kept: the server only', has_function_privilege('authenticated', 'public.server_esign_kept(uuid)', 'execute'), false);

-- ---------------------------------------------------------------- 3. the renter signs; the connector reads this agreement
select test.lives('sign: the renter signs with the session''s drawing',
  format($$select public.renter_sign_agreement(test.h67b(), test.h67u(), 'I sign.', repeat('a', 64), test.h67_consents(), null, %L, '203.0.113.68', 'h67 device')$$,
         'esign/' || (select v from h67_x where k = 's') || '/signature-a.png'));
update rental_agreements set status = 'completed', completed_at = now() - interval '20 minutes' where booking_id = test.h67b() and status = 'signed';
select test.eq('connector: the voided agreement and the completed one share a number', (select count(distinct agreement_number) || '/' || count(*) from rental_agreements where booking_id = test.h67b()), '1/2');
select test.eq('connector: each listed agreement shows its own signatures (the completed one has the drawn signature, the name, the place, the check)',
  (select string_agg((x ->> 'status') || ':' || jsonb_array_length(x -> 'signatures') || ':' || coalesce(x -> 'signatures' -> 0 ->> 'method', '-') || ':' || coalesce(x -> 'signatures' -> 0 ->> 'typed_name', '-')
                     || ':' || coalesce(x -> 'signatures' -> 0 -> 'place' ->> 'city', '-') || ':' || coalesce(x -> 'signatures' -> 0 ->> 'id_match', '-'), ',' order by x ->> 'opened_at')
     from jsonb_array_elements(app.comms_agreement_files(jsonb_build_object('booking', (select booking_number from bookings where id = test.h67b()),
            'agreements', (select jsonb_agg(jsonb_build_object('agreement_number', g.agreement_number, 'status', g.status, 'opened_at', g.opened_at)) from rental_agreements g where g.booking_id = test.h67b())))
          -> 'agreements') x),
  'voided:0:-:-:-:-,completed:1:drawn:Hana Signer:Toronto:mismatch');

-- ---------------------------------------------------------------- 4. every completed agreement gets its signed PDF
delete from pdf_jobs where kind = 'renter_signed_copy' and ref = test.h67b();
insert into pdf_jobs (kind, ref, user_id, status, attempts, done_at) values ('renter_signed_copy', test.h67b(), test.h67u(), 'done', 2, now() - interval '15 minutes');
select test.eq('sweep: it finds the completed agreement with no signed copy', app.job_signed_copies() >= 1, true);
select test.eq('sweep: a job done without a copy is queued again, its attempts kept, one sweep counted',
  (select status || '/' || attempts || '/' || sweep_count from pdf_jobs where kind = 'renter_signed_copy' and ref = test.h67b()), 'queued/2/1');
select app.job_signed_copies();
select test.eq('sweep: a queued job is not queued again', (select count(*) || '/' || max(sweep_count) from pdf_jobs where kind = 'renter_signed_copy' and ref = test.h67b()), '1/1');
update pdf_jobs set status = 'failed' where kind = 'renter_signed_copy' and ref = test.h67b();
select app.job_signed_copies();
select test.eq('sweep: a failed job (it has its Admin To do) is left alone', (select status || '/' || sweep_count from pdf_jobs where kind = 'renter_signed_copy' and ref = test.h67b()), 'failed/1');
-- the cap: after 3 sweeps with no copy, one Admin To do and no fourth sweep
update pdf_jobs set status = 'done', sweep_count = 3 where kind = 'renter_signed_copy' and ref = test.h67b();
select app.job_signed_copies();
select app.job_signed_copies();
select test.eq('sweep cap: after 3 sweeps the job stays done, not queued a fourth time',
  (select status || '/' || sweep_count from pdf_jobs where kind = 'renter_signed_copy' and ref = test.h67b()), 'done/3');
select test.eq('sweep cap: one Admin To do for the booking, however often the sweep runs',
  (select count(*) || '/' || max(queue) from tasks where task_type = 'signed_copy_missing' and booking_id = test.h67b() and status <> 'done'), '1/tech');
-- only the booking's live agreement, completed in the last 14 days
update pdf_jobs set status = 'done', sweep_count = 0 where kind = 'renter_signed_copy' and ref = test.h67b();
update rental_agreements set completed_at = now() - interval '15 days' where booking_id = test.h67b() and status = 'completed';
select app.job_signed_copies();
select test.eq('sweep window: an agreement completed more than 14 days ago is not swept',
  (select status from pdf_jobs where kind = 'renter_signed_copy' and ref = test.h67b()), 'done');
update rental_agreements set completed_at = now() - interval '20 minutes' where booking_id = test.h67b() and status = 'completed';
select test.eq('cron: without pg_cron one Admin To do says the sweep is not scheduled',
  (select count(*) from tasks where task_type = 'job_not_scheduled' and queue = 'admin') >= 1 or exists (select 1 from pg_available_extensions where name = 'pg_cron'), true);

update program_settings set esign_strict = w.esign_strict, esign_code_required = w.esign_code_required, booking_licence_required = w.booking_licence_required,
       amend_without_signature = w.amend_without_signature, esign_typed_fallback = w.esign_typed_fallback from h67_was w;
