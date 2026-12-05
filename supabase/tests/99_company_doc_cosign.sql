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

-- the personal email
select test.throws('no email: refused', format($s$select test.cos_sign(%L, null)$s$, test.cos_req('Ada Partner')), '%personal email%');
select test.throws('not an email: refused', format($s$select test.cos_sign(%L, 'ada')$s$, test.cos_req('Ada Partner')), '%personal email%');
select test.throws('the shared login''s own address is refused', format($s$select test.cos_sign(%L, (select email from users where id = test.id('cos_shared')))$s$, test.cos_req('Ada Partner')), '%shared Admin login%');
select test.eq('...and nothing was signed', (select count(*) from sign_requests where id = test.cos_req('Ada Partner') and status = 'signed'), 0::bigint);
select test.lives('the first partner signs with a personal email', format($s$select test.cos_sign(%L, 'Ada.Partner@example.test')$s$, test.cos_req('Ada Partner')));
select test.eq('...the email is kept, lower case', (select signer_email from sign_requests where id = test.cos_req('Ada Partner')), 'ada.partner@example.test');
select test.throws('the second partner cannot reuse it', format($s$select test.cos_sign(%L, 'ada.partner@example.test')$s$, test.cos_req('Bo Partner')), '%other signer%');
select test.eq('the version still waits', (select status from company_document_versions where id = (select (r ->> 'version_id')::uuid from cos_s)), 'to_sign');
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
select test.lives('a plain slot signs without an email', format($s$select test.cos_sign(%L, null)$s$,
  (select s.sign_request_id from company_document_signers s where s.version_id = (select (r ->> 'version_id')::uuid from cos_p))));

select test.ok('the new wrapper is the server''s alone, with pg_temp last on the search path',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname in ('sign_request_sign', 'sign_request_sign_pre5710') and p.prosecdef
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
         or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg\_temp'))));
update program_settings s set api_access_enabled = p.e, api_calls_per_minute = p.n, esign_strict = p.x from cos_ps p where s.id = p.id;
