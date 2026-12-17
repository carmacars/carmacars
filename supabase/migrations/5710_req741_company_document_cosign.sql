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

-- ================================================================ 4. signing: the personal email of a shared login's signer, confirmed by a code
-- A slot with a name must (1) ask for a code to the personal email, (2) enter it (company_document_code_check, which keeps its
-- failed tries), (3) sign with the same email: the wrapper below refuses the signature without a confirmed code for exactly that
-- email, and uses it once. The code is made by the web server (crypto-random), only its SHA-256 is kept here (the email event
-- carries it, as for every identity code). Five codes an hour, five tries a code, valid for esign_code_minutes (10 by default).
create table if not exists company_document_email_codes (
  request_id   uuid primary key references sign_requests (id) on delete cascade,
  email        text not null,
  code_hash    text not null,
  expires_at   timestamptz not null,
  attempts     integer not null default 0,
  sends        integer not null default 0,
  window_start timestamptz not null default now(),
  verified_at  timestamptz
);
comment on table company_document_email_codes is '5710: the email code of a co-signer''s personal address (hash only), one row per sign request. Server only.';
alter table company_document_email_codes enable row level security;
revoke all on company_document_email_codes from public, anon, authenticated;
grant all on company_document_email_codes to service_role;
create policy admin_all on company_document_email_codes for all to authenticated using (app.is_admin()) with check (app.is_admin());
-- the audit log keeps the change; the hash and the email are redacted
create trigger audit_company_document_email_codes after insert or update or delete on company_document_email_codes for each row execute function app.audit_row('redact');

-- the personal email of a slot with a name: letters, not the login's own, not the other signer's
create function app.company_document_cosign_email(p_user uuid, p_request uuid, p_email text) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then raise exception 'Enter your personal email address' using errcode = '22023'; end if;
  if v_email = lower(coalesce((select u.email from users u where u.id = p_user), '')) then
    raise exception 'Use your own email address, not the shared Admin login''s' using errcode = '22023';
  end if;
  if exists (select 1 from company_document_signers a join company_document_signers b on b.version_id = a.version_id and b.id <> a.id
               join sign_requests q on q.id = b.sign_request_id
              where a.sign_request_id = p_request and q.status = 'signed' and lower(q.signer_email) = v_email) then
    raise exception 'The other signer used that email address: each signer uses their own' using errcode = '22023';
  end if;
  return v_email;
end $$;

-- a request this person may sign as a named slot (else null)
create function app.company_document_cosign_request(p_user uuid, p_request uuid) returns sign_requests
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r sign_requests;
begin
  select * into r from sign_requests where id = p_request;
  if r.id is null or r.doc_type <> 'company_document' or r.signer_user_id is distinct from p_user or r.status <> 'sent'
     or not exists (select 1 from company_document_signers s where s.sign_request_id = r.id and s.signer_name is not null) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return r;
end $$;

create function app.company_document_code_issue(p_user uuid, p_request uuid, p_email text, p_code text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r sign_requests := app.company_document_cosign_request(p_user, p_request);
  v_email text := app.company_document_cosign_email(p_user, p_request, p_email);
  c company_document_email_codes;
  v_min integer := coalesce((app.settings()).esign_code_minutes, 10);
  v_sends integer;
begin
  if coalesce(p_code, '') !~ '^[0-9]{6}$' then raise exception 'Bad code' using errcode = '22023'; end if;
  select * into c from company_document_email_codes where request_id = r.id for update;
  if c.request_id is not null and c.window_start > now() - interval '1 hour' and c.sends >= 5 then
    raise exception 'Too many codes asked for: try again in an hour' using errcode = '23514';
  end if;
  v_sends := case when c.request_id is null or c.window_start <= now() - interval '1 hour' then 1 else c.sends + 1 end;
  insert into company_document_email_codes (request_id, email, code_hash, expires_at, attempts, sends, window_start, verified_at)
  values (r.id, v_email, encode(sha256(convert_to(r.id || ':' || p_code, 'UTF8')), 'hex'), now() + make_interval(mins => v_min), 0, v_sends, now(), null)
  on conflict (request_id) do update set email = excluded.email, code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0,
         sends = excluded.sends, window_start = case when v_sends = 1 then now() else company_document_email_codes.window_start end, verified_at = null;
  perform app.emit_event('document_signing_code', 'sign_request', r.id,
    jsonb_build_object('signer_email', v_email, 'signer_name', r.signer_name, 'code', p_code, 'document_label', 'the document: ' || r.title),
    'cdoc_code:' || r.id || ':' || extract(epoch from clock_timestamp())::text);
  return jsonb_build_object('sent', true, 'email', v_email, 'minutes', v_min);
end $$;

-- run in its own call so the failed tries are kept (a refusal inside the signing call would roll them back)
create function app.company_document_code_check(p_user uuid, p_request uuid, p_email text, p_code text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r sign_requests := app.company_document_cosign_request(p_user, p_request);
  v_email text := lower(btrim(coalesce(p_email, '')));
  c company_document_email_codes;
begin
  select * into c from company_document_email_codes where request_id = r.id for update;
  if c.request_id is null or c.email <> v_email then raise exception 'Ask for a code to that email address first' using errcode = '23514'; end if;
  if c.expires_at <= now() then raise exception 'That code has expired: ask for a new one' using errcode = '23514'; end if;
  if c.attempts >= 5 then raise exception 'Too many wrong tries: ask for a new code' using errcode = '23514'; end if;
  if c.code_hash = encode(sha256(convert_to(r.id || ':' || regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g'), 'UTF8')), 'hex') then
    update company_document_email_codes set verified_at = now(), attempts = attempts where request_id = r.id;
    return jsonb_build_object('verified', true);
  end if;
  update company_document_email_codes set attempts = attempts + 1 where request_id = r.id;
  return jsonb_build_object('verified', false, 'tries_left', 4 - c.attempts);
end $$;

create function public.server_company_document_code_issue(p_by uuid, p_request uuid, p_email text, p_code text) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.company_document_code_issue(p_by, p_request, p_email, p_code) $$;
create function public.server_company_document_code_check(p_by uuid, p_request uuid, p_email text, p_code text) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.company_document_code_check(p_by, p_request, p_email, p_code) $$;
revoke all on function app.company_document_cosign_email(uuid, uuid, text), app.company_document_cosign_request(uuid, uuid),
  app.company_document_code_issue(uuid, uuid, text, text), app.company_document_code_check(uuid, uuid, text, text),
  public.server_company_document_code_issue(uuid, uuid, text, text), public.server_company_document_code_check(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function app.company_document_cosign_email(uuid, uuid, text), app.company_document_cosign_request(uuid, uuid),
  app.company_document_code_issue(uuid, uuid, text, text), app.company_document_code_check(uuid, uuid, text, text),
  public.server_company_document_code_issue(uuid, uuid, text, text), public.server_company_document_code_check(uuid, uuid, text, text) to service_role;

alter function app.sign_request_sign(uuid, uuid, jsonb) rename to sign_request_sign_pre5710;
create function app.sign_request_sign(p_user uuid, p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r sign_requests;
  v_email text;
  c company_document_email_codes;
begin
  select * into r from sign_requests where id = p_id;
  -- one signer at a time per version: the other-signer email check cannot be beaten by two simultaneous signs
  perform 1 from company_document_versions x join company_document_signers s on s.version_id = x.id where s.sign_request_id = p_id for update of x;
  if r.doc_type = 'company_document' and r.signer_user_id is not distinct from p_user and r.status = 'sent'
     and exists (select 1 from company_document_signers s where s.sign_request_id = r.id and s.signer_name is not null) then
    v_email := app.company_document_cosign_email(p_user, r.id, p ->> 'personal_email');
    select * into c from company_document_email_codes where request_id = r.id for update;
    if c.request_id is null or c.verified_at is null or c.email <> v_email or c.verified_at < now() - interval '30 minutes' then
      raise exception 'Confirm your personal email with the code we send you first' using errcode = '23514';
    end if;
    update sign_requests set signer_email = v_email where id = p_id;
    delete from company_document_email_codes where request_id = r.id;   -- a code is used once
  end if;
  return app.sign_request_sign_pre5710(p_user, p_id, p);
end $$;
select pg_temp.copy_grants('app.sign_request_sign(uuid, uuid, jsonb)'::regprocedure, 'app.sign_request_sign_pre5710(uuid, uuid, jsonb)'::regprocedure);
