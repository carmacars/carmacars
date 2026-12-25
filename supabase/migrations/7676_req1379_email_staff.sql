-- 7676 (REQ-1379, owner Dec 25 2026: "Email staff that you need stuff from."): the Admin connector emails a staff member from
-- their staff record. The connector could only email renters and leads, so nobody could write to staff about their pay details.
--   1. app.staff_admin_message (door admin_do staff_message, connector tool email_staff): one email, staff_admin_message, to
--      users.email of the staff record. The address is never an argument. Admins only; an agent is refused. The generic
--      connector path (0732) previews it (runs it and rolls it back), confirms it once, and keeps it in api_calls.
--   2. The email goes by itself, never folded into the staff digest and not switched off by a preference: it is a person writing.
--      It is read from the record again when it is built, and it also reaches someone whose access is locked or
--      ended (their last pay). A person's own quiet hours still move it to the morning.
-- No applied migration is edited: app.door, app.api_action, app.notification_recipients, app.staff_email_own and app.staff_notice_block are
-- changed in place (one branch each). SCHEMA_MARKER 7676.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); n integer := position(p_old in d);
begin
  if n = 0 then raise exception '7676: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute overlay(d placing p_new from n for length(p_old));
end $$;

-- ================================================================ 1. the message
create function app.staff_admin_message(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  u users;
  v_subject text := btrim(regexp_replace(coalesce(p ->> 'subject', ''), '\s+', ' ', 'g'));
  v_body text := btrim(coalesce(p ->> 'body', ''), E' \t\r\n');
  v_to text;
  v_id uuid := gen_random_uuid();
  v_recent jsonb;
begin
  if not app.user_is_admin(p_by) or exists (select 1 from agent_roles ar where ar.user_id = p_by) then
    raise exception 'Only an Admin emails a staff member' using errcode = '42501';
  end if;
  if coalesce(p ->> 'user_id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    raise exception 'Give the user_id of the staff member (list_staff)' using errcode = '22023';
  end if;
  select * into u from users where id = (p ->> 'user_id')::uuid;
  if u.id is null or exists (select 1 from agent_roles ar where ar.user_id = u.id)
     or not (exists (select 1 from staff_profiles sp where sp.user_id = u.id)
             or exists (select 1 from user_roles r where r.user_id = u.id and r.role in ('va', 'field', 'admin'))) then
    raise exception 'That person is not on the staff list' using errcode = 'P0002';
  end if;
  v_to := lower(btrim(coalesce(u.email, '')));
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'There is no email address on this staff record' using errcode = '23514'; end if;
  if exists (select 1 from email_suppressions s where s.email = v_to and s.scope = 'all' and s.lifted_at is null) then
    raise exception 'Emails to % are blocked because one bounced or was refused. Correct the address, or lift the block in Settings > Logs > Blocked addresses', v_to using errcode = '23514';
  end if;
  if length(v_subject) < 3 or length(v_subject) > 150 then raise exception 'Write a subject of 3 to 150 characters' using errcode = '22023'; end if;
  if length(v_body) < 2 or length(v_body) > 5000 then raise exception 'Write a message of up to 5,000 characters' using errcode = '22023'; end if;

  -- what this person already got this way, so nobody is asked the same thing twice
  select coalesce(jsonb_agg(jsonb_build_object('subject', o.payload ->> 'message_subject', 'status', o.status, 'created_at', o.created_at, 'sent_at', o.sent_at) order by o.created_at desc), '[]'::jsonb)
    into v_recent
    from (select * from notification_outbox x where x.code = 'staff_admin_message' and x.recipient_user_id = u.id order by x.created_at desc limit 5) o;

  perform app.emit_event('staff_admin_message', 'user', u.id,
    jsonb_build_object('staff_user_id', u.id, 'message_subject', v_subject, 'message_text', v_body), 'staff_admin_message:' || v_id);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'staff_message', 'users', u.id::text, jsonb_build_object('subject', v_subject, 'chars', length(v_body)));
  return jsonb_build_object('user_id', u.id, 'name', u.full_name, 'to', v_to, 'subject', v_subject, 'body', v_body, 'status', 'queued', 'earlier_messages', v_recent);
end $$;
revoke all on function app.staff_admin_message(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.staff_admin_message(uuid, jsonb) to service_role;

select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || $b$
  if p_call = 'admin_do' and p_name = 'staff_message' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_admin_message(p_user, coalesce(p, '{}'::jsonb));
  end if;
$b$);
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, E'case p_tool\n',
  E'case p_tool\n' || $b$    when 'email_staff' then '{"call":"admin_do","name":"staff_message","target":"staff"}'::jsonb
$b$);

-- ================================================================ 2. the email
select pg_temp.patch_fn('app.notification_recipients(app_events, notification_catalogue)'::regprocedure, E'\nbegin\n', E'\nbegin\n' || $b$
  if p_c.code = 'staff_admin_message' then
    return query select 'staff_field'::text, u.id, lower(btrim(u.email)), coalesce(nullif(btrim(u.full_name), ''), 'there'), null::uuid, null::uuid, true
                   from users u where u.id = (p_event.payload ->> 'staff_user_id')::uuid and nullif(btrim(coalesce(u.email, '')), '') is not null;
    return;
  end if;
$b$);
select pg_temp.patch_fn('app.staff_email_own(text)'::regprocedure, 'p_code in (''staff_calendar_invite'',', 'p_code in (''staff_admin_message'', ''staff_calendar_invite'',');
-- a locked account (inactivity, townhall) or switched-off staff notices hold the automatic notices, not a person writing: the ones
-- we need something from are often locked
select pg_temp.patch_fn('app.staff_notice_block(uuid, text)'::regprocedure, 'when p_user is null or ', 'when p_user is null or p_code = ''staff_admin_message'' or ');

-- CATALOGUE 7676 START (generated by supabase/seed/7676_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('staff_admin_message', 'staff_field', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{message_subject}}', 'A message from the CarmaCars team.', 'When the Admin confirms (after the person''s own quiet hours)', 'REQ-1379 (7676): an Admin writes to one staff member from the Admin connector (email_staff). It goes only to the address on the staff record. The subject and the words are the Admin''s own. One email per confirmed preview.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"message_subject","type":"string"},{"name":"message_text","type":"string"}]'::jsonb, 'templates/staff_admin_message.html', 'templates/staff_admin_message.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7676 END
update notification_catalogue set emitted_by = 'app.staff_admin_message (7676): an Admin writes to a staff member from the connector', no_text = true, pref_type = null,
       push_topic = 'messages'  -- the app alert comes with the email, never instead of it: no preference type means always sent (3260)
 where code = 'staff_admin_message';
