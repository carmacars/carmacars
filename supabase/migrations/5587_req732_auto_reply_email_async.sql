-- REQ-732 (Abbas, Dec 4 19:36 and the coordinator's follow-up): an email to an auto-reply inbox is accepted at once and the
-- server's own AI takes as long as it needs; its answer goes out as a separate CarmaCars email (renter_auto_reply_email),
-- not inside the sender's mail session. Failure of the AI itself still becomes a To do for staff (app.server_auto_reply_record).
-- No applied migration is edited: functions are wrapped.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('renter_auto_reply_email', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Re: {{question_subject}}', 'Our answer to your email.', 'Immediate once the AI has answered (a small model on the company''s server: seconds to minutes)', 'REQ-732 (5587): someone emailed one of the auto-reply inboxes (help@ by default) with a basic question the FAQ answers, or a person will answer it. The site accepts the email at once, the server''s own AI takes the time it needs, and this email carries its answer to the sender. One email per question. It is the answer to what they asked, so it is transactional.', null, '/cars', '[{"name":"answer_text","type":"string"},{"name":"company_address","type":"string"},{"name":"contact_email","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url"},{"name":"opening_hours","type":"string"},{"name":"question_subject","type":"string"},{"name":"reply_time","type":"string"},{"name":"support_phone","type":"string"},{"name":"tiktok_url","type":"url"}]'::jsonb, 'templates/renter_auto_reply_email.html', 'templates/renter_auto_reply_email.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
-- the sender is an email address, not a renter with a mobile: no text version
update notification_catalogue set emitted_by = 'public.server_auto_reply_email_send (5587)', no_text = true where code = 'renter_auto_reply_email';

-- The site asks for the answer to be emailed: one event per question (a retried delivery makes no second email).
create function app.auto_reply_email_send(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  v_to text := lower(btrim(coalesce(p ->> 'to', '')));
  v_ref text := left(coalesce(nullif(btrim(p ->> 'ref'), ''), v_to || coalesce(p ->> 'subject', '')), 300);
  v_id uuid := md5('auto-reply-email:' || v_to || ':' || v_ref)::uuid;
  v_ev bigint;
begin
  if v_to !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then return jsonb_build_object('ok', false, 'error', 'bad address'); end if;
  if nullif(btrim(coalesce(p ->> 'answer', '')), '') is null then return jsonb_build_object('ok', false, 'error', 'no answer'); end if;
  v_ev := app.emit_event('renter_auto_reply_email', 'auto_reply_email', v_id,
    jsonb_build_object('to', v_to, 'subject', left(coalesce(nullif(btrim(p ->> 'subject'), ''), 'your question'), 200), 'answer', left(p ->> 'answer', 4000)),
    'renter_auto_reply_email:' || v_id);
  return jsonb_build_object('ok', true, 'event', v_ev);
end $$;
revoke all on function app.auto_reply_email_send(jsonb) from public, anon, authenticated;
grant execute on function app.auto_reply_email_send(jsonb) to service_role;
create function public.server_auto_reply_email_send(p jsonb) returns jsonb
language sql security definer set search_path = public, app as $$ select app.auto_reply_email_send(p) $$;
revoke all on function public.server_auto_reply_email_send(jsonb) from public, anon, authenticated;
grant execute on function public.server_auto_reply_email_send(jsonb) to service_role;

alter function app.notification_recipients(app_events, notification_catalogue) rename to notification_recipients_pre5587;
create function app.notification_recipients(p_event app_events, p_c notification_catalogue)
returns table (audience text, user_id uuid, email text, name text, renter_id uuid, owner_id uuid, immediate boolean)
language plpgsql stable security definer set search_path = public, app as $$
begin
  if p_c.code = 'renter_auto_reply_email' then
    return query select 'renter'::text, null::uuid, p_event.payload ->> 'to', null::text, null::uuid, null::uuid, true;
    return;
  end if;
  return query select * from app.notification_recipients_pre5587(p_event, p_c);
end $$;
select pg_temp.copy_grants('app.notification_recipients(app_events, notification_catalogue)'::regprocedure, 'app.notification_recipients_pre5587(app_events, notification_catalogue)'::regprocedure);

alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre5587;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare x jsonb := app.ntf_payload_pre5587(p_code, p_event, p_to);
begin
  if p_code = 'renter_auto_reply_email' then
    x := x || jsonb_build_object('first_name', 'there', 'question_subject', p_event.payload ->> 'subject', 'answer_text', p_event.payload ->> 'answer');
  end if;
  return x;
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.ntf_payload_pre5587(text, app_events, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['notification_recipients_pre5587', 'ntf_payload_pre5587'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
