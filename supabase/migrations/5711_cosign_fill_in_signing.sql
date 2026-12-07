-- 5711: the signers fill in the blanks of a document to sign themselves (follows 5710, co-signing).
--
-- The owner (Dec 5, 2026): the shareholder agreement's blanks (Holdco names and jurisdictions, share counts, dates, accountant,
-- notice addresses, franchisor) are fields the signers fill in; he will not type them. The rule, by the placeholder's name:
--   s1_holdco_name   an item of the first signer: only the first signer fills it
--   s2_holdco_name   an item of the second signer ... (s1_ to s9_)
--   anything else    a shared item: the first signer fills it, every other signer confirms it
-- When every blank has a value and every other signer confirmed the shared items, the document is rendered and sent for
-- signing as before. A shared item changed after a confirmation clears the confirmations. The Admin who uploads can still
-- set any value (company_document_fields). Values filled here are in the version's fields: the signed text, the content
-- SHA-256 and the freeze at the first signature are as before.
set local check_function_bodies = off;

-- who may fill an item: 0 = shared, n = the signer in place n
create function app.company_document_item_owner(p_key text) returns integer
language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_key ~ '^s[1-9]_' then substr(p_key, 2, 1)::integer else 0 end
$$;

-- p: version, slot (a company_document_signers id of this person), values (placeholder to value), confirm (boolean)
create function app.company_document_fill(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v company_document_versions;
  s company_document_signers;
  k text;
  val jsonb;
  v_new jsonb := '{}'::jsonb;
  v_keys text[];
  v_confirmed text;
  v_shared_changed boolean := false;
  v_missing text[];
  v_others integer;
  v_done integer;
begin
  perform app.assert_admin(p_user);
  select * into v from company_document_versions where id = (p ->> 'version')::uuid for update;
  if v.id is null or v.file_kind <> 'signable' then raise exception 'No such document' using errcode = 'P0002'; end if;
  select * into s from company_document_signers where id = nullif(p ->> 'slot', '')::uuid and version_id = v.id and user_id = p_user;
  if s.id is null then raise exception 'Not found' using errcode = 'P0002'; end if;
  if v.version <> (select d.current_version from company_documents d where d.id = v.document_id) then raise exception 'Only the latest version is filled in' using errcode = '23514'; end if;
  if v.status <> 'draft' or app.company_document_frozen(v.id) then raise exception 'This version is not waiting for fill-ins' using errcode = '23514'; end if;
  v_keys := app.company_document_placeholders(v.body_md);
  if jsonb_typeof(coalesce(p -> 'values', '{}'::jsonb)) <> 'object' then raise exception 'values: an object of item and value' using errcode = '22023'; end if;
  for k, val in select key, value from jsonb_each(coalesce(p -> 'values', '{}'::jsonb)) loop
    if not k = any (v_keys) then raise exception '% is not an item of this document', k using errcode = '22023'; end if;
    if app.company_document_item_owner(k) = 0 then
      if s.sort_order <> 1 then raise exception 'The first signer fills the shared items; you confirm them' using errcode = '42501'; end if;
      if coalesce(v.fields ->> k, '') is distinct from btrim(coalesce(val #>> '{}', '')) then v_shared_changed := true; end if;
    elsif app.company_document_item_owner(k) <> s.sort_order then
      raise exception 'That item is for signer %, not for you', app.company_document_item_owner(k) using errcode = '42501';
    end if;
    v_new := v_new || jsonb_build_object(k, val);
  end loop;
  v_confirmed := case when v_shared_changed then '' else coalesce(v.fields ->> '_confirmed', '') end;
  if coalesce((p ->> 'confirm')::boolean, false) then
    if s.sort_order = 1 then raise exception 'You fill the shared items: the other signers confirm them' using errcode = '22023'; end if;
    if exists (select 1 from unnest(v_keys) x where app.company_document_item_owner(x) = 0
                and nullif(btrim(coalesce((v.fields || v_new) ->> x, '')), '') is null) then
      raise exception 'The shared items are not all filled in yet' using errcode = '23514';
    end if;
    if not (s.id::text = any (string_to_array(v_confirmed, ','))) then v_confirmed := trim(both ',' from v_confirmed || ',' || s.id); end if;
  end if;
  v_new := v_new || jsonb_build_object('_confirmed', v_confirmed);
  update company_document_versions set fields = app.company_document_fields_merge(fields, v_new) where id = v.id returning * into v;
  v_missing := app.company_document_missing(v.body_md, v.fields);
  select count(*) filter (where x.sort_order <> 1), count(*) filter (where x.sort_order <> 1 and x.id::text = any (string_to_array(coalesce(v.fields ->> '_confirmed', ''), ',')))
    into v_others, v_done from company_document_signers x where x.version_id = v.id;
  return jsonb_build_object('document', v.document_id, 'version_id', v.id, 'missing', to_jsonb(v_missing), 'unconfirmed', v_others - v_done,
    'ready', cardinality(v_missing) = 0 and v_others = v_done
             and exists (select 1 from company_document_signers x where x.version_id = v.id));
end $$;

create function public.server_company_document_fill(p_by uuid, p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.company_document_fill(p_by, p) $$;
revoke all on function app.company_document_item_owner(text), app.company_document_fill(uuid, jsonb), public.server_company_document_fill(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.company_document_item_owner(text), app.company_document_fill(uuid, jsonb), public.server_company_document_fill(uuid, jsonb) to service_role;

-- the page: the viewer's slots (a shared login holds several), with their place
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
    'slots', (select coalesce(jsonb_agg(jsonb_build_object('slot_id', x.id, 'place', x.sort_order, 'name', coalesce(x.signer_name, u.full_name), 'role_label', x.role_label,
                'confirmed', x.id::text = any (string_to_array(coalesce(v.fields ->> '_confirmed', ''), ','))) order by x.sort_order), '[]'::jsonb)
                from company_document_signers x join users u on u.id = x.user_id where x.version_id = v.id and x.user_id = p_user),
    'me', case when s.id is null then null else jsonb_build_object('role_label', s.role_label, 'request_id', r.id, 'status', r.status, 'sha256', r.document_sha256,
            'signer_name', r.signer_name, 'cosign', s.signer_name is not null, 'title', r.title, 'signed_at', r.signed_at) end);
end $$;
