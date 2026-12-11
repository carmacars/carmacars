-- REQ-181 (Nov 29), follow-ups of the review of 5392. The owner: "Remove my name from the public website page. It
-- shouldn't be anywhere public at all. That's unacceptable."
--   1. app.owner_names() keeps an Admin's first name even when another staff member has the same first name. Left out:
--      words that are not a person's name (the brand, "admin", "team", "staff", "owner", "test", "verify"), names of one
--      or two letters, and test accounts (app.is_test_user), so a shared login named "CarmaCars Admin" never rewrites
--      the brand in a renter's email.
--   2. The outbox trigger covers the whole notice: the sender keys become "Our team", and every owner name (full name
--      or first name, whole word, any case) in to_name and in the subject, body and text of the payload is replaced.
--      It runs on insert and on every change of the payload or to_name.
--   3. The website chat: each staff message carried the sender's first name to the visitor (app.chat_messages_json,
--      "name"). A message from an Admin now says "A team member"; staff screens keep the real name.
-- Started from the live definitions (5392 for 1 and 2, 0060 for 3: no later patch).

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5395: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ 1. every Admin's first name, shared or not
create or replace function app.owner_names() returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(distinct w) filter (where w <> ''), '{}'::text[]) from (
    select lower(btrim(x)) w from users u join user_roles r on r.user_id = u.id and r.role = 'admin',
      lateral (values (u.full_name), (split_part(btrim(coalesce(u.full_name, '')), ' ', 1)), (u.greeting_name)) v(x)
     where not app.is_test_user(u.id)
    union all
    select lower(btrim(x)) from (select (app.settings()).*) s,
      lateral (values (s.signing_officer_name), (split_part(btrim(coalesce(s.signing_officer_name, '')), ' ', 1)),
                      (s.privacy_officer_name), (split_part(btrim(coalesce(s.privacy_officer_name, '')), ' ', 1))) v(x)
  ) t where w is not null and length(w) >= 3
     and w <> all (array['admin', 'team', 'staff', 'owner', 'owners', 'test', 'verify', 'carmacars', 'carmacars admin',
                         lower(coalesce((select brand_name from site_settings limit 1), 'carmacars'))])
$$;

-- text without any owner name (whole words, any case; full names first): p_with takes each one's place
create or replace function app.without_owner_names(p_text text, p_with text default 'our team') returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_re text;
begin
  if p_text is null or p_text = '' then return p_text; end if;
  select string_agg(regexp_replace(w, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g'), '|' order by length(w) desc) into v_re from unnest(app.owner_names()) w;
  if v_re is null then return p_text; end if;
  return regexp_replace(p_text, '\m(' || v_re || ')\M', p_with, 'gi');
end $$;
revoke all on function app.without_owner_names(text, text) from public, anon, authenticated;
grant execute on function app.without_owner_names(text, text) to service_role;

-- ================================================================ 2. the whole notice to non-staff
create or replace function app.outbox_no_owner_names() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare k text; v_names text[]; v text;
begin
  if new.audience like 'staff%' then return new; end if;
  v_names := app.owner_names();
  if cardinality(v_names) = 0 then return new; end if;
  if new.to_name is not null then new.to_name := nullif(btrim(app.without_owner_names(new.to_name, '')), ''); end if;
  if new.payload is null then return new; end if;
  foreach k in array array['staff_name', 'sender_name', 'agent', 'field_staff_name'] loop
    if lower(btrim(coalesce(new.payload ->> k, ''))) = any (v_names) then new.payload := new.payload || jsonb_build_object(k, 'Our team'); end if;
  end loop;
  foreach k in array array['subject', 'subject_line', 'message_subject', 'body', 'message_body', 'text', 'message', 'staff_name', 'sender_name', 'agent', 'field_staff_name'] loop
    if jsonb_typeof(new.payload -> k) = 'string' then
      v := app.without_owner_names(new.payload ->> k);
      if v is distinct from new.payload ->> k then new.payload := new.payload || jsonb_build_object(k, v); end if;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists a_outbox_no_owner_names on notification_outbox;
create trigger a_outbox_no_owner_names before insert or update of payload, to_name on notification_outbox
  for each row execute function app.outbox_no_owner_names();

-- ================================================================ 3. the website chat's messages
select pg_temp.patch_fn('app.chat_messages_json_pre0370(uuid,bigint,boolean)'::regprocedure,
  $o$'name', case m.sender when 'staff' then coalesce((select split_part(u.full_name, ' ', 1) from users u where u.id = m.staff_id), 'CarmaCars')$o$,
  $n$'name', case m.sender when 'staff' then case when not p_staff and exists (select 1 from user_roles r where r.user_id = m.staff_id and r.role = 'admin') then 'A team member'
                                 else coalesce((select split_part(u.full_name, ' ', 1) from users u where u.id = m.staff_id), 'CarmaCars') end$n$);
