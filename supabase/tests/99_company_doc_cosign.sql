-- 99: two people sign one company document from one shared Admin login (migration 5710, REQ-779).
-- A signer slot with a name: the same Admin can hold two on one version; each signs with their own personal email, which is
-- not the login's address and not the other signer's; it is kept on the sign request and shown in the sign facts. A slot
-- without a name signs as before (no email asked). Dummy text; every address is example.test; fixtures start with "cos_".
select test.suite('99 company document co-signing');
create temp table cos_ps as select id, api_access_enabled e, api_calls_per_minute n, esign_strict x from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600, esign_strict = false where id is not null;
select test.mk_user('cos_shared', 'admin');
select test.mk_user('cos_other', 'admin');
create function test.cos_do(p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id('cos_shared'), 'aal2', 'admin_do', p_name, p) $$;
create function test.cos_csha(p_version text) returns text language sql as $$ select app.company_document_content_sha(body_md, fields) from company_document_versions where id = p_version::uuid $$;
create function test.cos_sign(p_req uuid, p_email text) returns jsonb language sql as $$
  select public.sign_request_sign(test.id('cos_shared'), p_req, jsonb_build_object('typed_name', (select signer_name from sign_requests where id = p_req), 'consent_text', 'I sign this dummy agreement',
    'document_sha256', repeat('c', 64), 'company_ack', true, 'ip', '203.0.113.7', 'user_agent', 'test') || case when p_email is null then '{}'::jsonb else jsonb_build_object('personal_email', p_email) end) $$;

-- one login twice needs a name on each slot
select test.throws('the same login twice without names is refused', format($s$select test.cos_do('company_document_save', %L)$s$,
  jsonb_build_object('kind', 'shareholder_agreement', 'title', 'Dummy cosign A', 'body_md', 'Dummy text.', 'signers', jsonb_build_array(
    jsonb_build_object('user_id', test.id('cos_shared'), 'role_label', 'Side A'), jsonb_build_object('user_id', test.id('cos_shared'), 'role_label', 'Side B')))), '%each need their own name%');
create temp table cos_s as select test.cos_do('company_document_save', jsonb_build_object('kind', 'shareholder_agreement', 'title', 'Dummy cosign B', 'body_md', 'Dummy text.',
  'signers', jsonb_build_array(jsonb_build_object('user_id', test.id('cos_shared'), 'role_label', 'Side A', 'name', 'Ada Partner'),
                               jsonb_build_object('user_id', test.id('cos_shared'), 'role_label', 'Side B', 'name', 'Bo Partner')))) as r;
select test.eq('two named slots on one login are saved', (select count(*) from company_document_signers where version_id = (select (r ->> 'version_id')::uuid from cos_s)), 2::bigint);
create temp table cos_send as select test.cos_do('company_document_send', jsonb_build_object('version', (select r ->> 'version_id' from cos_s),
  'path', 'company-documents/' || (select r ->> 'document' from cos_s) || '/' || test.id('cos:p') || '.pdf', 'sha256', repeat('c', 64), 'content_sha256', test.cos_csha((select r ->> 'version_id' from cos_s)))) as r;
select test.eq('sent: one request per person', (select (r ->> 'status') || '/' || (r ->> 'signers') from cos_send), 'to_sign/2');
select test.eq('each request carries the person''s name', (select string_agg(q.signer_name, ',' order by q.signer_name) from company_document_signers s join sign_requests q on q.id = s.sign_request_id
  where s.version_id = (select (r ->> 'version_id')::uuid from cos_s)), 'Ada Partner,Bo Partner');
create function test.cos_req(p_name text) returns uuid language sql as $$
  select s.sign_request_id from company_document_signers s where s.signer_name = p_name and s.version_id = (select (r ->> 'version_id')::uuid from cos_s) $$;
select test.eq('the page''s own slot is a co-sign slot', (public.door(test.id('cos_shared'), 'aal2', 'admin_read', 'company_document', jsonb_build_object('document', (select r ->> 'document' from cos_s))) -> 'me' ->> 'cosign'), 'true');

-- the personal email, confirmed by a code
create function test.cos_issue(p_req uuid, p_email text, p_code text default '123456') returns jsonb language sql as $$
  select public.server_company_document_code_issue(test.id('cos_shared'), p_req, p_email, p_code) $$;
create function test.cos_check(p_req uuid, p_email text, p_code text) returns jsonb language sql as $$
  select public.server_company_document_code_check(test.id('cos_shared'), p_req, p_email, p_code) $$;
select test.throws('no email: refused', format($s$select test.cos_sign(%L, null)$s$, test.cos_req('Ada Partner')), '%personal email%');
select test.throws('not an email: refused', format($s$select test.cos_sign(%L, 'ada')$s$, test.cos_req('Ada Partner')), '%personal email%');
select test.throws('the shared login''s own address is refused', format($s$select test.cos_sign(%L, (select email from users where id = test.id('cos_shared')))$s$, test.cos_req('Ada Partner')), '%shared Admin login%');
select test.throws('a code cannot go to the login''s own address', format($s$select test.cos_issue(%L, (select email from users where id = test.id('cos_shared')))$s$, test.cos_req('Ada Partner')), '%shared Admin login%');
select test.throws('a good email without a confirmed code is refused', format($s$select test.cos_sign(%L, 'ada.partner@example.test')$s$, test.cos_req('Ada Partner')), '%Confirm your personal email%');
select test.eq('...and nothing was signed', (select count(*) from sign_requests where id = test.cos_req('Ada Partner') and status = 'signed'), 0::bigint);
select test.throws('a code check before any code is asked for', format($s$select test.cos_check(%L, 'ada.partner@example.test', '123456')$s$, test.cos_req('Ada Partner')), '%Ask for a code%');
select test.lives('a code is sent', format($s$select test.cos_issue(%L, 'Ada.Partner@example.test')$s$, test.cos_req('Ada Partner')));
select test.eq('...by email event to that address; the event keeps no code', (select count(*) from app_events where code = 'document_signing_code' and entity = 'sign_request' and entity_id = test.cos_req('Ada Partner')
  and payload ->> 'signer_email' = 'ada.partner@example.test' and payload ->> 'code' like '(hidden %'), 1::bigint);
select test.eq('...and only its hash is kept', (select (code_hash <> '123456' and code_hash ~ '^[0-9a-f]{64}$') from company_document_email_codes where request_id = test.cos_req('Ada Partner')), true);
select test.eq('a wrong code does not confirm', (test.cos_check(test.cos_req('Ada Partner'), 'ada.partner@example.test', '000000') ->> 'verified'), 'false');
select test.throws('...and the signature is still refused', format($s$select test.cos_sign(%L, 'ada.partner@example.test')$s$, test.cos_req('Ada Partner')), '%Confirm your personal email%');
select test.eq('the right code confirms', (test.cos_check(test.cos_req('Ada Partner'), 'ada.partner@example.test', '123456') ->> 'verified'), 'true');
select test.throws('a confirmed code does not cover another address', format($s$select test.cos_sign(%L, 'someone.else@example.test')$s$, test.cos_req('Ada Partner')), '%Confirm your personal email%');
select test.lives('the first partner signs with the confirmed email', format($s$select test.cos_sign(%L, 'ada.partner@example.test')$s$, test.cos_req('Ada Partner')));
select test.eq('...the email is kept', (select signer_email from sign_requests where id = test.cos_req('Ada Partner')), 'ada.partner@example.test');
select test.eq('...and the code is used up', (select count(*) from company_document_email_codes where request_id = test.cos_req('Ada Partner')), 0::bigint);
select test.throws('the second partner cannot ask for a code to the first one''s address', format($s$select test.cos_issue(%L, 'ada.partner@example.test')$s$, test.cos_req('Bo Partner')), '%other signer%');
select test.eq('the version still waits', (select status from company_document_versions where id = (select (r ->> 'version_id')::uuid from cos_s)), 'to_sign');
select test.lives('the second partner asks for a code', format($s$select test.cos_issue(%L, 'bo.partner@example.test', '654321')$s$, test.cos_req('Bo Partner')));
select test.ok('five wrong tries lock the code', (select bool_and(x ->> 'verified' = 'false') from (select test.cos_check(test.cos_req('Bo Partner'), 'bo.partner@example.test', '111111') x from generate_series(1, 5)) q));
select test.throws('...even the right code is then refused', format($s$select test.cos_check(%L, 'bo.partner@example.test', '654321')$s$, test.cos_req('Bo Partner')), '%Too many wrong tries%');
select test.lives('a new code resets the tries', format($s$select test.cos_issue(%L, 'bo.partner@example.test', '222222')$s$, test.cos_req('Bo Partner')));
update company_document_email_codes set expires_at = now() - interval '1 minute' where request_id = test.cos_req('Bo Partner');
select test.throws('an expired code is refused', format($s$select test.cos_check(%L, 'bo.partner@example.test', '222222')$s$, test.cos_req('Bo Partner')), '%expired%');
select test.lives('another new code', format($s$select test.cos_issue(%L, 'bo.partner@example.test', '333333')$s$, test.cos_req('Bo Partner')));
select test.lives('a fourth and a fifth code', format($s$select test.cos_issue(%L, 'bo.partner@example.test', '444444'), test.cos_issue(%L, 'bo.partner@example.test', '444445')$s$, test.cos_req('Bo Partner'), test.cos_req('Bo Partner')));
select test.throws('a sixth code within the hour is refused', format($s$select test.cos_issue(%L, 'bo.partner@example.test', '444446')$s$, test.cos_req('Bo Partner')), '%Too many codes%');
update company_document_email_codes set window_start = now() - interval '2 hours' where request_id = test.cos_req('Bo Partner');
select test.lives('...but an hour later it works again', format($s$select test.cos_issue(%L, 'bo.partner@example.test', '555555')$s$, test.cos_req('Bo Partner')));
select test.eq('the second partner confirms', (test.cos_check(test.cos_req('Bo Partner'), 'bo.partner@example.test', '555555') ->> 'verified'), 'true');
select test.lives('the second partner signs with their own', format($s$select test.cos_sign(%L, 'bo.partner@example.test')$s$, test.cos_req('Bo Partner')));
select test.eq('both signed: the version is signed', (select status from company_document_versions where id = (select (r ->> 'version_id')::uuid from cos_s)), 'signed');
select test.eq('the sign facts show each name and email', (select string_agg((x ->> 'name') || '/' || (x ->> 'signer_email'), ',' order by x ->> 'name')
  from jsonb_array_elements(public.door(test.id('cos_shared'), 'aal2', 'admin_read', 'company_document_sign_facts', jsonb_build_object('version', (select r ->> 'version_id' from cos_s))) -> 'signers') x),
  'Ada Partner/ada.partner@example.test,Bo Partner/bo.partner@example.test');

-- a slot without a name signs as before: no email asked
create temp table cos_p as select test.cos_do('company_document_save', jsonb_build_object('kind', 'shareholder_agreement', 'title', 'Dummy plain', 'body_md', 'Dummy text.',
  'signers', jsonb_build_array(jsonb_build_object('user_id', test.id('cos_shared'), 'role_label', 'Side A')))) as r;
create temp table cos_psend as select test.cos_do('company_document_send', jsonb_build_object('version', (select r ->> 'version_id' from cos_p),
  'path', 'company-documents/' || (select r ->> 'document' from cos_p) || '/' || test.id('cos:q') || '.pdf', 'sha256', repeat('c', 64), 'content_sha256', test.cos_csha((select r ->> 'version_id' from cos_p)))) as r;
select test.throws('a plain slot has no email code', format($s$select test.cos_issue(%L, 'x@example.test')$s$,
  (select s.sign_request_id from company_document_signers s where s.version_id = (select (r ->> 'version_id')::uuid from cos_p))), '%Not found%');
select test.lives('a plain slot signs without an email', format($s$select test.cos_sign(%L, null)$s$,
  (select s.sign_request_id from company_document_signers s where s.version_id = (select (r ->> 'version_id')::uuid from cos_p))));

select test.ok('the new wrapper is the server''s alone, with pg_temp last on the search path',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname in ('sign_request_sign', 'sign_request_sign_pre5710') and p.prosecdef
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
         or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg\_temp'))));


-- ================================================================ the signers fill in the blanks (migration 5711)
select test.suite('99 company document fill-in by the signers');
create temp table cos_f as select test.cos_do('company_document_save', jsonb_build_object('kind', 'shareholder_agreement', 'title', 'Dummy fill-in',
  'body_md', E'Between {{s1_holdco}} and {{s2_holdco}}, shares {{shares}}, dated {{agreement_date}}.',
  'signers', jsonb_build_array(jsonb_build_object('user_id', test.id('cos_shared'), 'role_label', 'Side A', 'name', 'Ada Partner'),
                               jsonb_build_object('user_id', test.id('cos_shared'), 'role_label', 'Side B', 'name', 'Bo Partner')))) as r;
create function test.cos_slot(p_name text) returns uuid language sql as $$
  select id from company_document_signers where signer_name = p_name and version_id = (select (r ->> 'version_id')::uuid from cos_f) $$;
create function test.cos_fill(p_slot uuid, p jsonb) returns jsonb language sql as $$
  select public.server_company_document_fill(test.id('cos_shared'), jsonb_build_object('version', (select r ->> 'version_id' from cos_f), 'slot', p_slot) || p) $$;
select test.eq('the page lists the viewer''s two slots', jsonb_array_length(public.door(test.id('cos_shared'), 'aal2', 'admin_read', 'company_document',
  jsonb_build_object('document', (select r ->> 'document' from cos_f))) -> 'slots'), 2);
select test.throws('the second signer cannot fill the first one''s item', format($s$select test.cos_fill(%L, '{"values": {"s1_holdco": "Nope Inc."}}')$s$, test.cos_slot('Bo Partner')), '%not for you%');
select test.throws('the second signer cannot fill a shared item', format($s$select test.cos_fill(%L, '{"values": {"shares": "100"}}')$s$, test.cos_slot('Bo Partner')), '%first signer fills%');
select test.throws('the first signer cannot fill the second one''s item', format($s$select test.cos_fill(%L, '{"values": {"s2_holdco": "Nope Inc."}}')$s$, test.cos_slot('Ada Partner')), '%not for you%');
select test.throws('a name that is not in the text is refused', format($s$select test.cos_fill(%L, '{"values": {"zzz": "1"}}')$s$, test.cos_slot('Ada Partner')), '%not an item%');
select test.eq('the first signer fills theirs and the shared items: not ready', (test.cos_fill(test.cos_slot('Ada Partner'),
  '{"values": {"s1_holdco": "Example A Inc.", "shares": "100", "agreement_date": "2026-12-05"}}') ->> 'ready'), 'false');
select test.throws('the second signer cannot confirm before the shared items are in... but can now', format($s$select test.cos_fill(%L, '{"confirm": true}')$s$, test.cos_slot('Ada Partner')), '%fill the shared items%');
select test.eq('the second signer fills theirs; still unconfirmed', (test.cos_fill(test.cos_slot('Bo Partner'), '{"values": {"s2_holdco": "Example B Inc."}}') ->> 'unconfirmed'), '1');
select test.eq('...and confirming completes it', (test.cos_fill(test.cos_slot('Bo Partner'), '{"confirm": true}') ->> 'ready'), 'true');
select test.eq('the first signer changing a shared item clears the confirmation', (test.cos_fill(test.cos_slot('Ada Partner'), '{"values": {"shares": "200"}}') ->> 'ready'), 'false');
select test.eq('...the second confirms again', (test.cos_fill(test.cos_slot('Bo Partner'), '{"confirm": true}') ->> 'ready'), 'true');
select test.eq('the text is complete: no item missing', (select cardinality(app.company_document_missing(body_md, fields)) from company_document_versions where id = (select (r ->> 'version_id')::uuid from cos_f)), 0);
select test.lives('and it is sent for signing as before', format($s$select test.cos_do('company_document_send', %L)$s$, jsonb_build_object('version', (select r ->> 'version_id' from cos_f),
  'path', 'company-documents/' || (select r ->> 'document' from cos_f) || '/' || test.id('cos:f') || '.pdf', 'sha256', repeat('c', 64), 'content_sha256', test.cos_csha((select r ->> 'version_id' from cos_f)))));
select test.throws('once sent, filling is refused', format($s$select test.cos_fill(%L, '{"values": {"shares": "5"}}')$s$, test.cos_slot('Ada Partner')), '%not waiting for fill-ins%');
update program_settings s set api_access_enabled = p.e, api_calls_per_minute = p.n, esign_strict = p.x from cos_ps p where s.id = p.id;

-- ================================================================ Send to sign: any PDF, any portal, signers by link (7552, REQ-1339)
select test.suite('99 send to sign (REQ-1339)');
select test.mk_user('pds_admin', 'admin');
select test.mk_user('pds_va', 'va', 'cs');
select test.mk_user('pds_va2', 'va', 'cs');
select test.mk_user('pds_renter', 'renter');
select test.mk_owner('pds_owner');
select test.mk_owner('pds_partner');
update owners set kind = 'partner' where id = test.id('owner:pds_partner');
create function test.pds_staff(p_who text, p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id(p_who), 'aal2', case when p_name in ('pdf_sign_list', 'pdf_sign_one', 'pdf_sign_file') then 'va_read' else 'va_do' end, p_name, p) $$;
create function test.pds_admin(p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id('pds_admin'), 'aal2', case when p_name in ('pdf_sign_list', 'pdf_sign_one', 'pdf_sign_file') then 'admin_read' else 'admin_do' end, p_name, p) $$;
create function test.pds_new(p_title text, p_signers integer default 2) returns jsonb language sql as $$
  select jsonb_build_object('title', p_title, 'path', 'pdf-sign/' || gen_random_uuid() || '.pdf', 'sha256', repeat('a', 64), 'size_bytes', 1000, 'pages', 2, 'signers',
    (select jsonb_agg(jsonb_build_object('name', (array['Ada Signer', 'Bo Signer'])[i], 'email', (array['ada', 'bo'])[i] || '@pds.example', 'role_label', 'Side ' || i)) from generate_series(1, p_signers) i)) $$;
create function test.pds_layout() returns text language sql as $$ select 's,1,0.1,0.1,0.3,0.05,0;t,1,0.1,0.3,0.3,0.02,0,Title;s,1,0.5,0.1,0.3,0.05,1;d,1,0.5,0.2,0.2,0.02,1'::text $$;
create function test.pds_id(p_title text) returns text language sql as $$ select id::text from pdf_sign_documents where title = p_title $$;
-- the token of a signer's last email: only the email holds it
create function test.pds_token(p_title text, p_place integer) returns text language sql as $$
  select e.payload ->> 'token' from app_events e join pdf_sign_signers s on s.id = e.entity_id where e.code = 'pdf_sign_request' and s.document_id = test.pds_id(p_title)::uuid and s.place = p_place order by e.id desc limit 1 $$;
create function test.pds_sign(p_token text, p jsonb default '{}') returns jsonb language sql as $$
  select public.server_pdf_sign_sign(p_token, jsonb_build_object('typed_name', 'Ada Signer', 'drawn_path', 'signatures/pdf-sign/x.png', 'consent_text', 'I agree to sign electronically', 'document_sha256', repeat('a', 64),
    'ip', '203.0.113.9', 'device', 'test browser', 'answers', '{"1": "Director"}'::jsonb) || p) $$;

-- who may make one, and what is refused
select test.lives('staff send their own', format($s$select test.pds_staff('pds_va', 'pdf_sign_create', %L)$s$, test.pds_new('Staff form')));
select test.lives('an Admin sends one', format($s$select test.pds_admin('pdf_sign_create', %L)$s$, test.pds_new('Admin form', 1)));
select test.lives('an owner sends one', format($s$select public.server_pdf_sign_do(test.id('pds_owner'), 'pdf_sign_create', %L)$s$, test.pds_new('Owner form', 1)));
select test.lives('a partner sends one', format($s$select public.server_pdf_sign_do(test.id('pds_partner'), 'pdf_sign_create', %L)$s$, test.pds_new('Partner form', 1)));
select test.eq('each is kept with its portal', (select string_agg(portal, ',' order by portal) from pdf_sign_documents where title in ('Staff form', 'Admin form', 'Owner form', 'Partner form')), 'admin,owner,partner,staff');
select test.throws('a renter cannot (staff door)', format($s$select test.pds_staff('pds_renter', 'pdf_sign_create', %L)$s$, test.pds_new('Renter form')), '%Staff only%');
select test.throws('a renter cannot (owner door)', format($s$select public.server_pdf_sign_do(test.id('pds_renter'), 'pdf_sign_create', %L)$s$, test.pds_new('Renter form')), '%Not an owner%');
select test.throws('staff cannot use the Admin call', format($s$select public.door(test.id('pds_va'), 'aal2', 'admin_do', 'pdf_sign_create', %L)$s$, test.pds_new('Renter form')), '%Only an Admin%');
select test.throws('a link in the title is refused (it goes into an email)', format($s$select test.pds_staff('pds_va', 'pdf_sign_create', %L)$s$, test.pds_new('See https://bad.example now')), '%without a link%');
select test.throws('nor a bare web address (an email program makes it a link)', format($s$select test.pds_staff('pds_va', 'pdf_sign_create', %L)$s$, test.pds_new('Pay at site.example/now')), '%without a link%');
select test.throws('...nor one in a signer''s name', format($s$select test.pds_staff('pds_va', 'pdf_sign_create', %L)$s$, test.pds_new('Fine title') || '{"signers": [{"name": "Go to bad.example", "email": "x@pds.example"}]}'), '%without a link%');
select test.ok('an initial, a company ending and a version are fine', not app.pdf_sign_linky('J.R. Smith, Acme Inc. lease v2.1 2026/27') and app.pdf_sign_linky(app.pdf_sign_plain('bad.' || chr(8203) || 'example')));
select test.throws('no signer, no document', format($s$select test.pds_staff('pds_va', 'pdf_sign_create', %L)$s$, test.pds_new('Nobody') || '{"signers": []}'), '%1 to 10 signers%');

-- a sender sees only what they sent; an Admin sees all
select test.eq('staff list only their own', (select string_agg(x ->> 'title', ',') from jsonb_array_elements(test.pds_staff('pds_va', 'pdf_sign_list', '{}')) x), 'Staff form');
select test.eq('other staff see none of it', jsonb_array_length(test.pds_staff('pds_va2', 'pdf_sign_list', '{}')), 0);
select test.eq('an owner lists only their own', (select string_agg(x ->> 'title', ',') from jsonb_array_elements(public.server_pdf_sign_read(test.id('pds_owner'), 'pdf_sign_list', '{}')) x), 'Owner form');
select test.eq('an Admin lists all four', (select count(*) from jsonb_array_elements(test.pds_admin('pdf_sign_list', '{}')) x where x ->> 'title' in ('Staff form', 'Admin form', 'Owner form', 'Partner form')), 4::bigint);
select test.throws('other staff cannot open it', format($s$select test.pds_staff('pds_va2', 'pdf_sign_one', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'))), '%not found%');
select test.throws('...nor its file', format($s$select test.pds_staff('pds_va2', 'pdf_sign_file', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'))), '%not found%');
select test.throws('...nor void it', format($s$select test.pds_staff('pds_va2', 'pdf_sign_void', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'))), '%not found%');
select test.throws('a partner cannot open an owner''s', format($s$select public.server_pdf_sign_read(test.id('pds_partner'), 'pdf_sign_one', %L)$s$, jsonb_build_object('id', test.pds_id('Owner form'))), '%not found%');
select test.eq('the page never gets a storage path', position('pdf-sign/' in test.pds_admin('pdf_sign_one', jsonb_build_object('id', test.pds_id('Staff form')))::text), 0);

-- places, then send
select test.throws('a signer with no signature box stops the sending', format($s$select test.pds_staff('pds_va', 'pdf_sign_send', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'))), '%has no place to sign%');
select test.throws('a box on a page the PDF does not have is refused', format($s$select test.pds_staff('pds_va', 'pdf_sign_save', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'), 'layout', 's,1,0.1,0.1,0.3,0.05,0;s,3,0.1,0.1,0.3,0.05,1')), '%page that this PDF does not have%');
select test.throws('a place the server would drop is refused', format($s$select test.pds_staff('pds_va', 'pdf_sign_save', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'), 'layout', 's,1,0.1,0..1,0.3,0.05,0')), '%could not be read%');
select test.throws('a layout that is not places is refused', format($s$select test.pds_staff('pds_va', 'pdf_sign_save', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'), 'layout', 's,1,<b>,0,0,0,0')), '%could not be read%');
select test.lives('the places are saved', format($s$select test.pds_staff('pds_va', 'pdf_sign_save', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'), 'layout', test.pds_layout())));
select test.eq('sent to both signers', test.pds_staff('pds_va', 'pdf_sign_send', jsonb_build_object('id', test.pds_id('Staff form'))) ->> 'sent', '2');
select test.throws('sent once only', format($s$select test.pds_staff('pds_va', 'pdf_sign_send', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'))), '%already sent%');
select test.throws('the file is frozen after sending', format($s$update pdf_sign_documents set sha256 = repeat('b', 64) where id = %L$s$, test.pds_id('Staff form')), '%can no longer change%');
select test.throws('the places are frozen after sending', format($s$update pdf_sign_documents set layout = '' where id = %L$s$, test.pds_id('Staff form')), '%can no longer change%');
select test.ok('the token itself is not kept with the signer', not exists (select 1 from pdf_sign_signers s where s.document_id = test.pds_id('Staff form')::uuid and to_jsonb(s)::text like '%' || test.pds_token('Staff form', s.place) || '%'));
create temp table pds_t as select test.pds_token('Staff form', 0) as a, test.pds_token('Staff form', 1) as b;

-- a link opens its own document and its own places, and nothing about the other signer
select test.eq('the first link: its own places only', (select public.server_pdf_sign_open(a, null) ->> 'layout' from pds_t), 's,1,0.1,0.1,0.3,0.05,0;t,1,0.1,0.3,0.3,0.02,0,Title');
select test.ok('...and not the other signer', (select public.server_pdf_sign_open(a, null)::text not like '%Bo Signer%' and public.server_pdf_sign_open(a, null)::text not like '%@pds.example%' from pds_t));
select test.ok('a wrong or malformed token gets nothing', public.server_pdf_sign_open(repeat('0', 64), null) is null and public.server_pdf_sign_open('x', null) is null and public.server_pdf_sign_open(null, null) is null
  and public.server_pdf_sign_view(repeat('0', 64), null, null) is null and test.pds_sign(repeat('0', 64)) is null);
select test.throws('the document is opened before it is signed', $s$select test.pds_sign((select a from pds_t))$s$, '%Read the document first%');
select test.lives('both open it', $s$select public.server_pdf_sign_view(a, '203.0.113.9', 'test browser'), public.server_pdf_sign_view(b, '203.0.113.10', 'test browser') from pds_t$s$);
select test.ok('the time, IP address and device of opening are kept', (select viewed_at is not null and viewed_ip = '203.0.113.9' and viewed_device = 'test browser' from pdf_sign_signers where document_id = test.pds_id('Staff form')::uuid and place = 0));
select test.throws('no drawn signature: refused', $s$select test.pds_sign((select a from pds_t), '{"drawn_path": null}')$s$, '%Draw your signature%');
select test.throws('no typed name: refused', $s$select test.pds_sign((select a from pds_t), '{"typed_name": " "}')$s$, '%full legal name%');
select test.throws('no agreement to sign electronically: refused', $s$select test.pds_sign((select a from pds_t), '{"consent_text": ""}')$s$, '%Tick that you agree%');
select test.throws('an empty text place: refused', $s$select test.pds_sign((select a from pds_t), '{"answers": {}}')$s$, '%Fill in: Title%');
select test.throws('other bytes than the ones sent: refused', format($s$select test.pds_sign((select a from pds_t), %L)$s$, jsonb_build_object('document_sha256', repeat('b', 64))), '%changed after it was sent%');
select test.eq('the first signs; one is still waiting', test.pds_sign((select a from pds_t)) ->> 'complete', 'false');
select test.ok('a used link gets nothing, and cannot sign twice', (select public.server_pdf_sign_open(a, null) is null and public.server_pdf_sign_view(a, null, null) is null and test.pds_sign(a) is null from pds_t));
select test.throws('a signature never changes', format($s$update pdf_sign_signers set typed_name = 'Someone Else' where document_id = %L and place = 0$s$, test.pds_id('Staff form')), '%cannot be changed%');
select test.eq('no signed copy is queued yet', (select count(*) from pdf_jobs where kind = 'pdf_sign_copy' and ref = test.pds_id('Staff form')::uuid), 0::bigint);

-- a reminder: a new link, the earlier one stops
select test.throws('a reminder minutes after the email is refused', format($s$select test.pds_staff('pds_va', 'pdf_sign_remind', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'))), '%Wait 10 minutes%');
update pdf_sign_signers set last_sent_at = now() - interval '1 day' where document_id = test.pds_id('Staff form')::uuid and status = 'waiting';
select test.eq('only the signer still waiting is reminded', test.pds_staff('pds_va', 'pdf_sign_remind', jsonb_build_object('id', test.pds_id('Staff form'))) ->> 'sent', '1');
select test.ok('the earlier link stops, the new one works', (select public.server_pdf_sign_open(b, null) is null and public.server_pdf_sign_open(test.pds_token('Staff form', 1), null) is not null from pds_t));
update pds_t set b = test.pds_token('Staff form', 1);
update pdf_sign_signers set link_until = now() - interval '1 minute' where document_id = test.pds_id('Staff form')::uuid and status = 'waiting';
select test.ok('an expired link gets nothing', (select public.server_pdf_sign_open(b, null) is null and test.pds_sign(b) is null from pds_t));
select test.eq('the list says expired', test.pds_staff('pds_va', 'pdf_sign_one', jsonb_build_object('id', test.pds_id('Staff form'))) ->> 'status', 'expired');
update pdf_sign_signers set link_until = now() + interval '1 day' where document_id = test.pds_id('Staff form')::uuid and status = 'waiting';

-- the last signature: complete, one job, one copy, the emails
select test.eq('the last signature completes it', test.pds_sign((select b from pds_t), '{"typed_name": "Bo Signer", "answers": {}}') ->> 'complete', 'true');
select test.eq('the signed copy is queued once', (select count(*) from pdf_jobs where kind = 'pdf_sign_copy' and ref = test.pds_id('Staff form')::uuid), 1::bigint);
select test.throws('a signed document cannot be voided', format($s$select test.pds_staff('pds_va', 'pdf_sign_void', %L)$s$, jsonb_build_object('id', test.pds_id('Staff form'))), '%signed by everyone%');
select test.lives('the signed copy is filed', format($s$select public.server_pdf_sign_copy_attach(%L, 'pdf-sign/signed-test.pdf', repeat('d', 64))$s$, test.pds_id('Staff form')));
select test.lives('...and filing it again changes nothing', format($s$select public.server_pdf_sign_copy_attach(%L, 'pdf-sign/other.pdf', repeat('e', 64))$s$, test.pds_id('Staff form')));
select test.eq('one copy, the first', test.pds_staff('pds_va', 'pdf_sign_file', jsonb_build_object('id', test.pds_id('Staff form'), 'what', 'signed')) ->> 'path', 'pdf-sign/signed-test.pdf');
select app.process_events(100000);
select test.eq('each signer got their link by email, the reminder too', (select count(*) from notification_outbox where code = 'pdf_sign_request' and to_address in ('ada@pds.example', 'bo@pds.example')), 3::bigint);
select test.eq('the signed copy goes to each signer and the sender', (select string_agg(to_address, ',' order by to_address) from notification_outbox where code = 'pdf_sign_completed' and entity_id = test.pds_id('Staff form')::uuid), 'ada@pds.example,bo@pds.example,pds_va@example.test');
select test.ok('...with the copy attached and as a link', (select bool_and(app.outbox_attachments(o.id) -> 0 ->> 'key' = d.signed_document_id::text and app.outbox_file_refs(o.id) -> 'supporting_document_url' ->> 'key' = d.signed_document_id::text)
  from notification_outbox o join pdf_sign_documents d on d.id = o.entity_id where o.code = 'pdf_sign_completed' and d.title = 'Staff form'));
select test.eq('the sender gets one notice', (select count(*) from notifications where user_id = test.id('pds_va') and code = 'pdf_sign_done'), 1::bigint);

-- a link is a key: no stored message holds one, for these emails and for every other private link (the assistants read messages)
update notification_outbox set status = 'sending' where code in ('pdf_sign_request', 'pdf_sign_completed') and entity_id in (select id from pdf_sign_signers union select id from pdf_sign_documents);
select app.outbox_mark_sent(o.id, 'ses:t', 'Hi. Read and sign: https://carmacars.ca/sign/document/' || (o.payload ->> 'token') || E'\nNo account is needed.') from notification_outbox o where o.code = 'pdf_sign_request' and o.status = 'sending';
select app.outbox_mark_sent(o.id, 'ses:t', 'Open the signed copy: https://carmacars.ca/d/eyJrIjoiZG9jIn0.c2lnbmF0dXJl') from notification_outbox o where o.code = 'pdf_sign_completed' and o.status = 'sending';
select test.eq('the kept copy of a signing email says what was sent, without the link', (select string_agg(distinct m.body, '|') from messages m where m.template_code = 'pdf_sign_request'), E'Hi. Read and sign: (private link)\nNo account is needed.');
select test.eq('...nor the link of the signed copy', (select string_agg(distinct m.body, '|') from messages m where m.template_code = 'pdf_sign_completed'), 'Open the signed copy: (private link)');
select test.ok('no token of a signer is in a stored message or text', not exists (select 1 from app_events e where e.code = 'pdf_sign_request' and (
  exists (select 1 from messages m where position(e.payload ->> 'token' in m.body) > 0) or exists (select 1 from phone_activity a where position(e.payload ->> 'token' in a.body) > 0))));
create temp table pds_links as select u, i from unnest(array['https://carmacars.ca/sign/agreement/0f3c9a1b-2c3d-4e5f-6071-8293a4b5c6d7', 'https://carmacars.ca/sign/owner/0f3c9a1b2c3d4e5f', 'https://carmacars.ca/sign/driver/eyJzIjoiZSJ9.c2ln-bmF0_dXJl',
  'https://carmacars.ca/d/eyJzIjoiZSJ9.c2lnbmF0dXJl', 'https://carmacars.ca/partner-invite/0f3c9a1b2c3d', 'https://carmacars.ca/pay/invoice/0f3c9a1b2c3d', 'https://carmacars.ca/auth/callback?type=invite&token_hash=0f3c9a1b2c3d', 'https://carmacars.ca/continue?t=0f3c9a1b2c3d']) with ordinality x(u, i);
insert into messages (direction, channel, template_code, body, to_address, related_table, related_id) select 'outbound', 'email', 'owner_cosigner_sign', i || ': ' || u, 'links@pds.example', 'notification_outbox', gen_random_uuid() from pds_links;
select test.eq('the older private links are kept out the same way: agreements, co-signers, drivers, files, invitations, payments, passwords',
  (select string_agg(m.body, ',' order by m.body) from messages m where m.to_address = 'links@pds.example'), (select string_agg(i || ': (private link)', ',' order by i) from pds_links));
select test.eq('a page behind a sign-in stays readable', app.redact_links('See https://carmacars.ca/account/bookings/CC-10042/sign and https://carmacars.ca/staff/review/0f3c9a1b2c3d'), 'See https://carmacars.ca/account/bookings/CC-10042/sign and https://carmacars.ca/staff/review/0f3c9a1b2c3d');
select test.eq('a link that is not ours or not a key stays: another site''s files, a video''s time, a payment page, our files behind a sign-in',
  app.redact_links(x), x) from (values ('See https://www.ontario.ca/files/2024-01/guide.pdf and https://youtu.be/abcdefghijk?t=1234567 or https://youtu.be/abcdefghijk?t=1h2m30s'),
  ('Pay https://pay.airwallex.com/pay/x1y2z3w4 and https://other.example/d/abcdefgh'), ('Your statement: https://carmacars.ca/files/owner_statement/0f3c9a1b-2c3d-4e5f-6071-8293a4b5c6d7')) v(x);
select test.eq('a secret in another site''s link goes, and capitals hide nothing',
  app.redact_links('A https://abc.supabase.co/auth/v1/verify?token=pkce_0f3c9a1b2c3d4e5f6071 B HTTPS://CarmaCars.CA/Sign/Document/0f3c9a1b2c3d C https://carmacars.ca/Continue?T=0f3c9a1b2c3d'),
  'A (private link) B (private link) C (private link)');
insert into inbound_emails (id, message_id, from_address, body, received_at) values (test.id('pds_mail'), 'pds-mail-1', 'ada@pds.example', 'Is this real? > https://carmacars.ca/sign/document/0f3c9a1b2c3d4e5f and https://other.example/d/abcdefgh', timestamptz '2026-12-01 10:00-05');
select test.eq('a reply that quotes our email loses our link only', (select body from inbound_emails where id = test.id('pds_mail')), 'Is this real? > (private link) and https://other.example/d/abcdefgh');
insert into phone_threads (id, number, last_preview, last_direction) values (test.id('pds_thread'), '+14165550188', 'Sign: https://carmacars.ca/sign/agreement/0f3c9a1b-2c3d', 'out');
insert into phone_activity (thread_id, kind, direction, status, body, started_at) values (test.id('pds_thread'), 'text', 'out', 'sent', 'Sign: https://carmacars.ca/sign/agreement/0f3c9a1b-2c3d', timestamptz '2026-12-01 10:00-05');
select test.eq('a text on file has no link either, nor its preview', (select a.body || '/' || t.last_preview from phone_activity a join phone_threads t on t.id = a.thread_id where t.id = test.id('pds_thread')), 'Sign: (private link)/Sign: (private link)');
insert into phone_outbox (id, thread_id, to_number, body, kind, status, created_at) values (test.id('pds_text'), test.id('pds_thread'), '+14165550188', 'Sign: https://carmacars.ca/sign/agreement/0f3c9a1b-2c3d', 'booking', 'sent', timestamptz '2026-12-01 08:00-05');
select app.job_phone_housekeeping(timestamptz '2026-12-01 10:00-05');
select test.eq('the queue drops the link an hour after the text', (select body from phone_outbox where id = test.id('pds_text')), 'Sign: (private link)');

-- only an owner or partner we took on may send: the owner role comes with the first form
update owners set status = 'lead' where id = test.id('owner:pds_owner');
select test.throws('somebody who only applied cannot send email in our name', format($s$select public.server_pdf_sign_do(test.id('pds_owner'), 'pdf_sign_create', %L)$s$, test.pds_new('Lead form', 1)), '%when your account is active%');
select test.eq('...the page is told, and their list still opens', (public.server_pdf_sign_read(test.id('pds_owner'), 'pdf_sign_may', '{}'))::text || jsonb_array_length(public.server_pdf_sign_read(test.id('pds_owner'), 'pdf_sign_list', '{}')), 'false1');
update owners set status = 'exited' where id = test.id('owner:pds_owner');
select test.throws('nor one who left', format($s$select public.server_pdf_sign_do(test.id('pds_owner'), 'pdf_sign_send', %L)$s$, jsonb_build_object('id', test.pds_id('Owner form'))), '%when your account is active%');
update owners set status = 'active' where id = test.id('owner:pds_owner');
insert into partners (id, owner_id, business_name, status) values (test.id('pds_pr'), test.id('owner:pds_partner'), 'Go to bad.example/now', 'ended');
select test.throws('nor a partner whose account ended', format($s$select public.server_pdf_sign_do(test.id('pds_partner'), 'pdf_sign_create', %L)$s$, test.pds_new('Ended form', 1)), '%when your account is active%');
update partners set status = 'active' where id = test.id('pds_pr');
select public.server_pdf_sign_do(test.id('pds_partner'), 'pdf_sign_create', test.pds_new('Named form', 1));
select test.eq('a business name that is a web address never reaches the email', (select sender_label from pdf_sign_documents where title = 'Named form'), 'Pds Partner');
select test.ok('the subject does not carry the sender''s name', (select position('sender_name' in subject) = 0 from notification_catalogue where code = 'pdf_sign_request'));

-- a reminder to one signer leaves the other's expired link expired; emails and addresses a day are counted, reminders too
select test.pds_staff('pds_va', 'pdf_sign_create', test.pds_new('Two form'));
select test.pds_staff('pds_va', 'pdf_sign_save', jsonb_build_object('id', test.pds_id('Two form'), 'layout', test.pds_layout()));
create temp table pds_ps2 as select id, pdf_sign_daily_emails e, pdf_sign_daily_recipients r from program_settings;
update program_settings set pdf_sign_daily_recipients = 1 where id is not null;
select test.throws('too many different addresses in a day', format($s$select test.pds_staff('pds_va', 'pdf_sign_send', %L)$s$, jsonb_build_object('id', test.pds_id('Two form'))), '%limit of 1 different signers%');
update program_settings set pdf_sign_daily_recipients = 20, pdf_sign_daily_emails = 5 where id is not null;
select test.eq('three emails went before, two more fit in five', test.pds_staff('pds_va', 'pdf_sign_send', jsonb_build_object('id', test.pds_id('Two form'))) ->> 'sent', '2');
create temp table pds_t2 as select test.pds_token('Two form', 0) as a, test.pds_token('Two form', 1) as b;
update pdf_sign_signers set link_until = now() - interval '1 minute', last_sent_at = null where document_id = test.pds_id('Two form')::uuid;
select test.throws('a reminder counts as an email', format($s$select test.pds_staff('pds_va', 'pdf_sign_remind', %L)$s$, jsonb_build_object('id', test.pds_id('Two form'))), '%limit of 5 emails%');
update program_settings s set pdf_sign_daily_emails = p.e, pdf_sign_daily_recipients = p.r from pds_ps2 p where s.id = p.id;
select test.eq('one signer is reminded', test.pds_staff('pds_va', 'pdf_sign_remind', (select jsonb_build_object('id', s.document_id, 'signer', s.id) from pdf_sign_signers s where s.document_id = test.pds_id('Two form')::uuid and s.place = 0)) ->> 'sent', '1');
select test.ok('...their new link works, the other expired one stays closed', public.server_pdf_sign_open(test.pds_token('Two form', 0), null) is not null and (select public.server_pdf_sign_open(b, null) is null from pds_t2));
select test.eq('...and the page says whose link expired', (select string_agg(x ->> 'expired', ',') from jsonb_array_elements(test.pds_staff('pds_va', 'pdf_sign_one', jsonb_build_object('id', test.pds_id('Two form'))) -> 'signers') x), 'false,true');

-- void, and the daily limit
select public.server_pdf_sign_do(test.id('pds_owner'), 'pdf_sign_save', jsonb_build_object('id', test.pds_id('Owner form'), 'layout', 's,1,0.1,0.1,0.3,0.05,0'));
select public.server_pdf_sign_do(test.id('pds_owner'), 'pdf_sign_send', jsonb_build_object('id', test.pds_id('Owner form')));
select test.ok('the owner''s signer can open it', public.server_pdf_sign_open(test.pds_token('Owner form', 0), null) is not null);
select public.server_pdf_sign_do(test.id('pds_owner'), 'pdf_sign_void', jsonb_build_object('id', test.pds_id('Owner form')));
select test.ok('a voided link gets nothing', public.server_pdf_sign_open(test.pds_token('Owner form', 0), null) is null and public.server_pdf_sign_view(test.pds_token('Owner form', 0), null, null) is null and test.pds_sign(test.pds_token('Owner form', 0)) is null);
create temp table pds_ps as select id, pdf_sign_daily_limit n, staff_onboarding_gate g, public_rate_limit_per_minute r from program_settings;
update program_settings set pdf_sign_daily_limit = 1 where id is not null;
select test.throws('the daily limit holds for a partner', format($s$select public.server_pdf_sign_do(test.id('pds_partner'), 'pdf_sign_create', %L)$s$, test.pds_new('One more', 1)), '%today''s limit%');
select test.lives('...and not for an Admin', format($s$select test.pds_admin('pdf_sign_create', %L)$s$, test.pds_new('Admin again', 1)));
update program_settings set public_rate_limit_per_minute = 2 where id is not null;
select public.server_pdf_sign_open(repeat('0', 64), '203.0.113.77'), public.server_pdf_sign_open(repeat('1', 64), '203.0.113.77');
select test.throws('guessing links is slowed down by address', $s$select public.server_pdf_sign_open(repeat('2', 64), '203.0.113.77')$s$, '%Too many tries%');
update program_settings set staff_onboarding_gate = true where id is not null;
update staff_profiles set onboarding_exempt = false, onboarding_done = false where user_id = test.id('pds_va2');
update users set email = 'pds_va2@pds.example' where id = test.id('pds_va2');
select test.throws('staff who did not finish onboarding cannot send', format($s$select test.pds_staff('pds_va2', 'pdf_sign_create', %L)$s$, test.pds_new('Too early', 1)), '%onboarding%');
update program_settings s set pdf_sign_daily_limit = p.n, staff_onboarding_gate = p.g, public_rate_limit_per_minute = p.r from pds_ps p where s.id = p.id;
select test.eq('nothing of this is open to a visitor or a session', (select count(*) from pg_proc p where p.proname ~ 'pdf_sign' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
