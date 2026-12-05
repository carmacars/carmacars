-- 5710 (REQ-779): two people sign one company document from one shared Admin login, each with their own name and their own
-- personal email.
--
-- The owner (Dec 4, 2026): "mahad and i share an admin account" and "just make us both put our personal emails when signing or
-- something". A company document had one signer per Admin account (unique version and user), so two partners on one login could
-- give one signature. Now:
--   a signer slot   can carry a name (company_document_signers.signer_name). The same Admin may hold several slots on one
--                   version when each has its own name. Without a name a slot is what it was: the account's own person.
--   at signing      a slot with a name asks the signer for a personal email (letters, not the shared login's address, and not
--                   the one the other signer used). It is saved on the sign request (signer_email), so the signature record,
--                   the certificate and the signed copy show who signed, by name and personal email.
-- Everything else is as 5060 made it: the platform's signing session, the tick, the frozen version, the signed copy.
-- Replaced here: signers_set, signers_json, company_document_json, sign_facts, send, attach_signed, the signers freeze trigger,
-- and sign_request_sign (wrapped, _pre5710). No data changes; existing signers keep a null name.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the slot
alter table company_document_signers add column if not exists signer_name text check (signer_name is null or char_length(btrim(signer_name)) between 2 and 120);
comment on column company_document_signers.signer_name is '5710: the person this slot is for when several people sign from one Admin login; null = the account''s own person.';
do $$
declare c record;
begin
  -- the old rule: one slot per Admin and version (a unique constraint on exactly those two columns)
  for c in select con.conname from pg_constraint con
            where con.conrelid = 'company_document_signers'::regclass and con.contype = 'u'
              and (select array_agg(a.attname::text order by a.attname) from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any (con.conkey)) = array['user_id', 'version_id'] loop
    execute format('alter table company_document_signers drop constraint %I', c.conname);
  end loop;
end $$;
create unique index if not exists company_document_signers_slot_idx on company_document_signers (version_id, user_id, coalesce(lower(btrim(signer_name)), ''));

create or replace function app.company_document_signers_freeze() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if app.company_document_frozen(old.version_id) then raise exception 'Signing has started on this version: make a new version to change it' using errcode = '23514'; end if;
    return old;
  end if;
  if (tg_op = 'INSERT' or new.user_id is distinct from old.user_id or new.role_label is distinct from old.role_label or new.signer_name is distinct from old.signer_name)
     and app.company_document_frozen(new.version_id) then
    raise exception 'Signing has started on this version: make a new version to change it' using errcode = '23514';
  end if;
  return new;
end $$;

-- ================================================================ 2. reading
create or replace function app.company_document_signers_json(p_version uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', coalesce(s.signer_name, u.full_name), 'email', u.email, 'role_label', s.role_label,
           'cosign', s.signer_name is not null, 'request_id', s.sign_request_id, 'signed', r.status = 'signed', 'signed_at', r.signed_at, 'method', r.method)
           order by s.sort_order, coalesce(s.signer_name, u.full_name)), '[]'::jsonb)
    from company_document_signers s join users u on u.id = s.user_id left join sign_requests r on r.id = s.sign_request_id
   where s.version_id = p_version
$$;

-- the viewer's own slot: the one still waiting for a signature first (a shared login holds several)
create or replace function app.company_document_json(p_user uuid, p_document uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  d company_documents;
  v company_document_versions;
  s company_document_signers;
  r sign_requests;
begin
  perform app.assert_admin(p_user);
  select * into d from company_documents where id = p_document;
  if d.id is null then raise exception 'No such document' using errcode = 'P0002'; end if;
  select * into v from company_document_versions where document_id = d.id and version = d.current_version;
  select x.* into s from company_document_signers x left join sign_requests q on q.id = x.sign_request_id
   where x.version_id = v.id and x.user_id = p_user
   order by (q.status = 'sent') desc nulls last, x.sort_order limit 1;
  select * into r from sign_requests where id = s.sign_request_id;
  return jsonb_build_object('id', d.id, 'title', d.title, 'kind', d.kind, 'kind_label', (select k.label from app.company_document_kinds() k where k.key = d.kind),
    'notes', d.notes, 'archived', d.archived_at is not null,
    'current', app.company_document_version_json(v) || jsonb_build_object('body_md', v.body_md, 'fields', v.fields),
    'history', (select coalesce(jsonb_agg(app.company_document_version_json(h) order by h.version desc), '[]'::jsonb) from company_document_versions h where h.document_id = d.id),
    'me', case when s.id is null then null else jsonb_build_object('role_label', s.role_label, 'request_id', r.id, 'status', r.status, 'sha256', r.document_sha256,
            'signer_name', r.signer_name, 'cosign', s.signer_name is not null, 'title', r.title, 'signed_at', r.signed_at) end);
end $$;

create or replace function app.company_document_sign_facts(p_user uuid, p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v company_document_versions;
  d company_documents;
begin
  perform app.assert_admin(p_user);
  select * into v from company_document_versions where id = p_version and file_kind = 'signable';
  if v.id is null then raise exception 'No such document to sign' using errcode = 'P0002'; end if;
  select * into d from company_documents where id = v.document_id;
  return jsonb_build_object('document_id', d.id, 'version_id', v.id, 'title', d.title, 'version', v.version, 'status', v.status,
    'kind_label', (select k.label from app.company_document_kinds() k where k.key = d.kind),
    'body_md', v.body_md, 'fields', v.fields, 'missing', to_jsonb(app.company_document_missing(v.body_md, v.fields)), 'to_sign_sha256', v.to_sign_sha256,
    'content_sha256', app.company_document_content_sha(v.body_md, v.fields),
    'has_signed_copy', v.path is not null,
    'signers', (select coalesce(jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', coalesce(r.signer_name, s.signer_name, u.full_name), 'role_label', s.role_label,
                  'cosign', s.signer_name is not null, 'signer_email', case when s.signer_name is not null and r.status = 'signed' then r.signer_email end,
                  'request_id', r.id, 'status', r.status, 'signed_at', x.signed_at, 'method', x.method, 'typed_name', x.typed_name,
                  'drawn_path', x.provider_signature, 'ip_address', host(x.ip_address), 'user_agent', x.user_agent, 'document_sha256', x.document_sha256)
                  order by s.sort_order, coalesce(s.signer_name, u.full_name)), '[]'::jsonb)
                  from company_document_signers s join users u on u.id = s.user_id
                  left join sign_requests r on r.id = s.sign_request_id
                  left join signature_records x on x.id = r.signature_record_id
                 where s.version_id = v.id));
end $$;

-- ================================================================ 3. writing
-- the signers given as [{user_id or email, role_label or role, name}]: each an active Admin. The same Admin more than once
-- only when each slot has its own name.
create or replace function app.company_document_signers_set(p_version uuid, p_signers jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  g jsonb;
  u users;
  n integer := 0;
  v_role text;
  v_name text;
  v_ids uuid[] := '{}';
begin
  if jsonb_typeof(p_signers) <> 'array' or jsonb_array_length(p_signers) = 0 then raise exception 'Name who signs it: at least one Admin' using errcode = '22023'; end if;
  if jsonb_array_length(p_signers) > 10 then raise exception 'At most 10 signers' using errcode = '22023'; end if;
  delete from company_document_signers where version_id = p_version;
  for g in select value from jsonb_array_elements(p_signers) loop
    if jsonb_typeof(g) = 'string' then g := jsonb_build_object('email', g #>> '{}'); end if;
    u := null;
    if nullif(g ->> 'user_id', '') is not null then select * into u from users where id = (g ->> 'user_id')::uuid;
    else select * into u from users where lower(email) = lower(btrim(coalesce(g ->> 'email', ''))) order by created_at limit 1; end if;
    if u.id is null or u.status <> 'active' or not app.user_is_admin(u.id) then
      raise exception 'Signer %: only an active Admin signs a company document', coalesce(g ->> 'email', g ->> 'user_id', '?') using errcode = '22023';
    end if;
    v_role := coalesce(nullif(btrim(coalesce(g ->> 'role_label', g ->> 'role', '')), ''), 'Signer');
    v_name := nullif(btrim(coalesce(g ->> 'name', '')), '');
    if v_name is not null and char_length(v_name) not between 2 and 120 then raise exception 'A signer''s name is 2 to 120 characters' using errcode = '22023'; end if;
    -- one login for two people: every slot of that login needs its own name
    if u.id = any (v_ids) then
      if v_name is null or exists (select 1 from company_document_signers where version_id = p_version and user_id = u.id and signer_name is null) then
        raise exception 'Two signers on the login % each need their own name', u.email using errcode = '22023';
      end if;
    end if;
    v_ids := v_ids || u.id;
    n := n + 1;
    if v_name is not null and exists (select 1 from company_document_signers where version_id = p_version and user_id = u.id and lower(btrim(signer_name)) = lower(v_name)) then
      raise exception 'Two signers on the login % each need their own name', u.email using errcode = '22023';
    end if;
    insert into company_document_signers (version_id, user_id, role_label, sort_order, signer_name) values (p_version, u.id, left(v_role, 160), n, v_name);
  end loop;
  return n;
end $$;

create or replace function app.company_document_send(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v company_document_versions;
  d company_documents;
  s record;
  v_doc uuid;
  v_sr uuid;
  v_req uuid;
  v_sha text := lower(btrim(coalesce(p ->> 'sha256', '')));
  v_title text;
  v_names text;
  n integer := 0;
begin
  perform app.assert_admin(p_user);
  select * into v from company_document_versions where id = (p ->> 'version')::uuid for update;
  if v.id is null or v.file_kind <> 'signable' then raise exception 'No such document to sign' using errcode = 'P0002'; end if;
  select * into d from company_documents where id = v.document_id;
  if v.version <> d.current_version then raise exception 'Only the latest version is signed' using errcode = '23514'; end if;
  if v.status <> 'draft' then raise exception 'This version is % already', replace(v.status, '_', ' ') using errcode = '23514'; end if;
  -- the PDF was rendered from this text and these fill-ins: anything changed since (under this row's lock) is refused
  if coalesce(p ->> 'content_sha256', '') <> app.company_document_content_sha(v.body_md, v.fields) then
    raise exception 'The text or the fill-ins changed while the PDF was made: send it again' using errcode = '23514';
  end if;
  if cardinality(app.company_document_missing(v.body_md, v.fields)) > 0 then
    raise exception 'Fill in first: %', array_to_string(app.company_document_missing(v.body_md, v.fields), ', ') using errcode = '23514';
  end if;
  if coalesce(p ->> 'path', '') !~ ('^company-documents/' || d.id || '/[0-9a-f-]{36}\.pdf$') then raise exception 'Render the PDF first' using errcode = '22023'; end if;
  if v_sha !~ '^[0-9a-f]{64}$' then raise exception 'The PDF''s fingerprint is missing' using errcode = '22023'; end if;
  if not exists (select 1 from company_document_signers where version_id = v.id) then raise exception 'Name who signs it' using errcode = '23514'; end if;
  if exists (select 1 from company_document_signers x join users u on u.id = x.user_id where x.version_id = v.id and (u.status <> 'active' or not app.user_is_admin(u.id))) then
    raise exception 'Every signer must be an active Admin' using errcode = '23514';
  end if;
  v_title := format('%s, version %s', d.title, v.version);
  insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, template_version)
  values ('company_document', v_title, 'agreements', p ->> 'path', 'application/pdf', v_sha, 'company_document:' || v.id)
  returning id into v_doc;
  select string_agg(coalesce(x.signer_name, u.full_name) || ' (' || x.role_label || ')', ', ' order by x.sort_order) into v_names
    from company_document_signers x join users u on u.id = x.user_id where x.version_id = v.id;
  for s in select x.id, x.user_id, x.role_label, coalesce(x.signer_name, u.full_name) as full_name, u.email from company_document_signers x join users u on u.id = x.user_id
            where x.version_id = v.id order by x.sort_order loop
    insert into signature_requests (document_id, provider, status, sent_at, created_by) values (v_doc, 'builtin', 'sent', now(), p_user) returning id into v_sr;
    insert into sign_requests (doc_type, signer_user_id, signer_name, signer_email, signer_role, title, document_id, document_sha256, template_version,
                               signature_request_id, status, extra, sent_by)
    values ('company_document', s.user_id, s.full_name, s.email, 'company_signer', v_title, v_doc, v_sha, 'company_document:' || v.id,
            v_sr, 'sent', jsonb_build_object('company_document_id', d.id, 'company_document_version_id', v.id, 'role_label', s.role_label), p_user)
    returning id into v_req;
    update company_document_signers set sign_request_id = v_req where id = s.id;
    perform app.ntf_emit('admin_company_document_to_sign', 'company_document', d.id, 'sign:' || v_req,
      jsonb_build_object('recipient_user_id', s.user_id, 'company_document_id', d.id, 'document_title', d.title, 'document_version', v.version::text,
        'signer_role_label', s.role_label, 'signers_text', v_names, '_url', app.ntf_link('admin_company_document', jsonb_build_object('company_document_id', d.id))));
    n := n + 1;
  end loop;
  update company_document_versions set status = 'to_sign', sent_at = now(), to_sign_document_id = v_doc, to_sign_sha256 = v_sha where id = v.id;
  return jsonb_build_object('document', d.id, 'version_id', v.id, 'version', v.version, 'status', 'to_sign', 'signers', n, 'admin_path', '/admin/company-documents/' || d.id);
end $$;

create or replace function app.company_document_attach_signed(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v company_document_versions;
  d company_documents;
  v_doc uuid;
  s record;
  v_names text;
begin
  perform app.assert_admin(p_user);
  select * into v from company_document_versions where id = (p ->> 'version')::uuid for update;
  if v.id is null or v.file_kind <> 'signable' then raise exception 'No such document to sign' using errcode = 'P0002'; end if;
  if v.status <> 'signed' then raise exception 'Not everyone has signed yet' using errcode = '23514'; end if;
  if v.path is not null then return jsonb_build_object('document', v.document_id, 'version_id', v.id, 'already', true); end if;
  if coalesce(p ->> 'path', '') <> ('company-documents/' || v.document_id || '/' || v.id || '-signed.pdf') then raise exception 'Unexpected path' using errcode = '22023'; end if;
  if coalesce(p ->> 'sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'The signed copy''s fingerprint is missing' using errcode = '22023'; end if;
  select * into d from company_documents where id = v.document_id;
  insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, template_version)
  values ('company_document', format('%s, version %s, signed', d.title, v.version), 'agreements', p ->> 'path', 'application/pdf', p ->> 'sha256', 'company_document:' || v.id)
  returning id into v_doc;
  update company_document_versions set bucket = 'agreements', path = p ->> 'path', sha256 = p ->> 'sha256', size_bytes = nullif(p ->> 'size_bytes', '')::integer,
         signed_document_id = v_doc where id = v.id;
  select string_agg(coalesce(x.signer_name, u.full_name) || ' (' || x.role_label || ')', ', ' order by x.sort_order) into v_names
    from company_document_signers x join users u on u.id = x.user_id where x.version_id = v.id;
  -- one notice for each login (a shared login holds several slots)
  for s in select distinct x.user_id from company_document_signers x where x.version_id = v.id loop
    perform app.ntf_emit('admin_company_document_signed', 'company_document', d.id, 'signed:' || v.id || ':' || s.user_id,
      jsonb_build_object('recipient_user_id', s.user_id, 'company_document_id', d.id, 'document_title', d.title, 'document_version', v.version::text,
        'signed_at', app.fmt_datetime(v.signed_at), 'signers_text', v_names, 'company_document_version_id', v.id,
        '_url', app.ntf_link('admin_company_document', jsonb_build_object('company_document_id', d.id))));
  end loop;
  return jsonb_build_object('document', d.id, 'version_id', v.id, 'signed_document_id', v_doc);
end $$;

-- ================================================================ 4. signing: the personal email of a shared login's signer
-- p.personal_email: required for a slot with a name; written on the sign request before the signature is taken (a refusal
-- later in the same call rolls it back). Not the login's own address, and not the one the other signer used.
alter function app.sign_request_sign(uuid, uuid, jsonb) rename to sign_request_sign_pre5710;
create function app.sign_request_sign(p_user uuid, p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r sign_requests;
  v_email text;
begin
  select * into r from sign_requests where id = p_id;
  -- one signer at a time per version: the other-signer email check below cannot be beaten by two simultaneous signs
  perform 1 from company_document_versions x join company_document_signers s on s.version_id = x.id where s.sign_request_id = p_id for update of x;
  if r.doc_type = 'company_document' and r.signer_user_id is not distinct from p_user and r.status = 'sent'
     and exists (select 1 from company_document_signers s where s.sign_request_id = r.id and s.signer_name is not null) then
    v_email := lower(btrim(coalesce(p ->> 'personal_email', '')));
    if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then raise exception 'Enter your personal email address' using errcode = '22023'; end if;
    if v_email = lower(coalesce((select u.email from users u where u.id = p_user), '')) then
      raise exception 'Use your own email address, not the shared Admin login''s' using errcode = '22023';
    end if;
    if exists (select 1 from company_document_signers a join company_document_signers b on b.version_id = a.version_id and b.id <> a.id
                 join sign_requests q on q.id = b.sign_request_id
                where a.sign_request_id = r.id and q.status = 'signed' and lower(q.signer_email) = v_email) then
      raise exception 'The other signer used that email address: each signer uses their own' using errcode = '22023';
    end if;
    update sign_requests set signer_email = v_email where id = p_id;
  end if;
  return app.sign_request_sign_pre5710(p_user, p_id, p);
end $$;
select pg_temp.copy_grants('app.sign_request_sign(uuid, uuid, jsonb)'::regprocedure, 'app.sign_request_sign_pre5710(uuid, uuid, jsonb)'::regprocedure);
