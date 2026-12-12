-- 6441 (REQ-917, REQ-923; owner Dec 7 and Dec 9 2026): emails to the company's inboxes become leads, and sales answer them from
-- the lead page.
-- The owner, Dec 7: "Leads from emails for renters as well as for owners should show up on the website as well. Figure out a way to
-- do that." Dec 9: "Make sure that email leads for owners and renters are showing up on the website, and they have a way to,
-- like salespeople have a way to respond to them efficiently."
--   1. app.email_lead_capture (public.server_email_lead for the site): one lead per email (the message id keeps a retry from
--      making two), through app.submit_lead so the task, the alerts, the owner pipeline and the duplicate merge are the same as
--      for a form. kind owner_program for the owner inboxes (owners, owner), contact for the others (contact, hello, rent, info,
--      sales, help); source 'email', so Sales shows it as "Email". The site calls it from /api/inbound/ask.
--   2. app.lead_email_reply (door lead_reply): a salesperson's Quick reply. The same claim rules as a call or text (lead_contact
--      logs it and extends the claim); the words must hold no phone number or email address (REQ-613, app.contact_leaks); one
--      email, sales_lead_reply, from hello@. The reply to it comes back to the same inbox and becomes a new lead, merged by person.
-- No applied migration is edited: app.door, app.notification_recipients and app.notification_payload are wrapped.
-- SCHEMA_MARKER 6441.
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

-- ================================================================ 1. a lead from an email
create function app.email_lead_inbox_kind(p_inbox text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case lower(btrim(coalesce(p_inbox, '')))
           when 'owners' then 'owner_program' when 'owner' then 'owner_program'
           when 'contact' then 'contact' when 'hello' then 'contact' when 'rent' then 'contact'
           when 'info' then 'contact' when 'sales' then 'contact' when 'help' then 'contact' end
$$;

-- p: {from, name?, subject?, body?, inbox, ref (the message id)}
create function app.email_lead_capture(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_from text := lower(btrim(coalesce(p ->> 'from', '')));
  v_kind text := app.email_lead_inbox_kind(p ->> 'inbox');
  v_ref text := left(coalesce(nullif(btrim(p ->> 'ref'), ''), v_from || '|' || coalesce(p ->> 'subject', '') || '|' || left(coalesce(p ->> 'body', ''), 200)), 300);
  v_subject text := left(btrim(coalesce(p ->> 'subject', '')), 200);
  v_body text := left(btrim(coalesce(p ->> 'body', '')), 3000);
  v_id uuid;
  r jsonb;
begin
  if v_kind is null then return jsonb_build_object('ok', false, 'error', 'not a lead inbox'); end if;
  if v_from !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then return jsonb_build_object('ok', false, 'error', 'bad address'); end if;
  select l.id into v_id from leads l where l.source = 'email' and l.payload ->> 'message_id' = v_ref limit 1;
  if v_id is not null then return jsonb_build_object('ok', true, 'lead_id', v_id, 'duplicate', true); end if;
  r := app.submit_lead(jsonb_build_object(
         'kind', v_kind, 'name', nullif(left(btrim(coalesce(p ->> 'name', '')), 120), ''), 'email', v_from,
         'message', nullif(concat_ws(E'\n\n', nullif(v_subject, ''), nullif(v_body, '')), ''), 'source', 'email',
         'payload', jsonb_build_object('form', 'inbound_email', 'message_id', v_ref, 'subject', v_subject, 'inbox', lower(btrim(p ->> 'inbox')))));
  return r;
end $$;
revoke all on function app.email_lead_inbox_kind(text), app.email_lead_capture(jsonb) from public, anon, authenticated;
grant execute on function app.email_lead_inbox_kind(text), app.email_lead_capture(jsonb) to service_role;
create function public.server_email_lead(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.email_lead_capture(p) $$;
revoke all on function public.server_email_lead(jsonb) from public, anon, authenticated;
grant execute on function public.server_email_lead(jsonb) to service_role;
create function public.server_email_lead_inbox(p_inbox text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.email_lead_inbox_kind(p_inbox) $$;
revoke all on function public.server_email_lead_inbox(text) from public, anon, authenticated;
grant execute on function public.server_email_lead_inbox(text) to service_role;

-- ================================================================ 2. Quick reply
-- p: {lead, body}
create function app.lead_email_reply(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  l leads;
  v_body text := btrim(coalesce(p ->> 'body', ''));
  v_id uuid;
begin
  l := app.sl_lead_for(p_by, (p ->> 'lead')::uuid, true);
  if nullif(btrim(coalesce(l.email, '')), '') is null then raise exception 'This lead has no email address' using errcode = '22023'; end if;
  if length(v_body) < 2 then raise exception 'Write your reply' using errcode = '22023'; end if;
  if length(v_body) > 3000 then raise exception 'Keep the reply under 3000 characters' using errcode = '22023'; end if;
  if cardinality(app.contact_leaks(v_body)) > 0 then
    raise exception 'Take the phone number or email address out of the reply. We never send one to a customer.' using errcode = '23514';
  end if;
  -- the claim rules and the contact log are a call's or text's (it claims the lead when nobody has)
  perform app.lead_contact(p_by, jsonb_build_object('lead', l.id, 'channel', 'email', 'note', 'Replied by email'));
  v_id := gen_random_uuid();
  perform app.emit_event('sales_lead_reply', 'lead_reply', v_id,
    jsonb_build_object('to', lower(btrim(l.email)), 'first_name', coalesce(nullif(split_part(btrim(coalesce(l.name, '')), ' ', 1), ''), 'there'),
                       'subject', left(coalesce(nullif(btrim(l.payload ->> 'subject'), ''), 'your question'), 200), 'answer', v_body),
    'sales_lead_reply:' || v_id);
  return jsonb_build_object('lead', l.id, 'sent', true);
end $$;
revoke all on function app.lead_email_reply(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.lead_email_reply(uuid, jsonb) to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6441;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_do', 'va_do', 'admin_do') and p_name = 'lead_reply' then
    perform app.door_begin(p_user, p_aal);
    return app.lead_email_reply(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6441(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6441(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 3. the email
alter function app.notification_recipients(app_events, notification_catalogue) rename to notification_recipients_pre6441;
create function app.notification_recipients(p_event app_events, p_c notification_catalogue)
returns table (audience text, user_id uuid, email text, name text, renter_id uuid, owner_id uuid, immediate boolean)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_c.code = 'sales_lead_reply' then
    return query select 'renter'::text, null::uuid, p_event.payload ->> 'to', null::text, null::uuid, null::uuid, true
                  where nullif(p_event.payload ->> 'to', '') is not null;
    return;
  end if;
  return query select * from app.notification_recipients_pre6441(p_event, p_c);
end $$;
select pg_temp.copy_grants('app.notification_recipients(app_events, notification_catalogue)'::regprocedure, 'app.notification_recipients_pre6441(app_events, notification_catalogue)'::regprocedure);

alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre6441;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare x jsonb := app.ntf_payload_pre6441(p_code, p_event, p_to);
begin
  if p_code = 'sales_lead_reply' then
    x := x || jsonb_build_object('first_name', coalesce(nullif(p_event.payload ->> 'first_name', ''), 'there'),
                                 'question_subject', p_event.payload ->> 'subject', 'answer_text', p_event.payload ->> 'answer');
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.ntf_payload_pre6441(text, app_events, jsonb)'::regprocedure);

-- CATALOGUE 6441 START (generated by supabase/seed/6441_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('sales_lead_reply', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Re: {{question_subject}}', 'A reply from CarmaCars.', 'Immediate, when the salesperson presses Send', 'REQ-923 (6441): a salesperson answers a lead that wrote to us by email (or any lead with an email address) with Quick reply on the lead page. The words are the salesperson''s own, checked so they hold no phone number or email address. One email per press of Send. It is the answer to what the person asked, so it is transactional.', null, null, '[{"name":"answer_text","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"question_subject","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/sales_lead_reply.html', 'templates/sales_lead_reply.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 6441 END
update notification_catalogue set emitted_by = 'app.lead_email_reply (6441): Quick reply on a lead', no_text = true where code = 'sales_lead_reply';

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['notification_recipients_pre6441', 'ntf_payload_pre6441', 'door_pre6441'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
