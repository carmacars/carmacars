-- 99: two people sign one company document from one shared Admin login (migration 5710, REQ-741).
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
select test.eq('...by email event to that address, with the code', (select count(*) from app_events where code = 'document_signing_code' and entity = 'sign_request' and entity_id = test.cos_req('Ada Partner')
  and payload ->> 'signer_email' = 'ada.partner@example.test' and payload ->> 'code' = '123456'), 1::bigint);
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
