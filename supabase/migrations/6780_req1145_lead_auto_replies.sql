-- 6780 (REQ-1145, Abbas Dec 13: "The autoresponder to leads via email, text, and WhatsApp and live chat is not working ... This
-- should be hard-coded responses followed by AI responses, then flag to team"). Checked live Dec 10 to 13: texts got only Quo's own
-- "Thanks for messaging" line and an answer only for a strict FAQ question; emails to contact@, owners@, rent@ and info@ got nothing
-- (only help@ was answered); WhatsApp got nothing (no number id). The flow is now the same on every channel:
--   1. an instant fixed reply (app.inbound_ack): the REQ-1104 confirmation text or email (app.contact_confirm, once per person a
--      day across every form, opt-outs, staff, owners and test accounts kept out), or for Messenger, Instagram and WhatsApp a fixed
--      line sent by the website; never a second one when Quo or a person already texted them in the last 10 minutes
--   2. the answer: the FAQ in code, then the chat assistant's rules, then Workers AI (web/src/server/auto-reply.ts)
--   3. the team: the lead (REQ-917 emails, REQ-1062 texts), the hand-over To do, and the new watch below
-- The watch (app.job_lead_reply_watch, every 5 minutes): a text, an email to a lead inbox or a chat message that got no reply of
-- any kind (automatic or a person) in 10 minutes raises the urgent alert "Nobody answered a customer" for Admin and the people on
-- duty, and the Admin alert email.
-- SCHEMA_MARKER 6780. No applied migration is edited.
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

-- ================================================================ 1. the instant reply
-- the once-a-day registry of 6699 also holds the Meta channels' fixed line
alter table contact_confirmations drop constraint if exists contact_confirmations_channel_check;
alter table contact_confirmations add constraint contact_confirmations_channel_check check (channel in ('text', 'email', 'whatsapp', 'messenger', 'instagram'));

-- p: {channel, sender, name, body}. Returns {sent, text (Meta channels: the line the website sends), answer (may the answer step run)}.
create function app.inbound_ack(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_channel text := p ->> 'channel';
  v_sender text := left(btrim(coalesce(p ->> 'sender', '')), 200);
  v_name text := nullif(left(btrim(coalesce(p ->> 'name', '')), 120), '');
  v_body text := left(coalesce(p ->> 'body', ''), 1000);
  v_to text;
  v_email text;
  v_live boolean := false;
  r jsonb;
begin
  if v_sender = '' or v_channel is null then return jsonb_build_object('sent', false, 'answer', false, 'why', 'no sender'); end if;
  if v_channel = 'sms' then
    v_to := app.phone_e164(v_sender);
    if v_to is null then return jsonb_build_object('sent', false, 'answer', false, 'why', 'not a phone number'); end if;
    -- REQ-814: a code or a machine's text gets nothing
    if app.sender_is_automated(v_to, v_body) or exists (select 1 from phone_threads t where t.number = v_to
         and (t.automated or t.staff_user_id is not null or t.owner_id is not null or t.match_kind in ('staff', 'owner') or t.opted_out_at is not null)) then
      return jsonb_build_object('sent', false, 'answer', false, 'why', 'staff, owner, opted out or a machine');
    end if;
    v_live := exists (select 1 from bookings b join renters rn on rn.id = b.renter_id where app.phone_e164(rn.mobile) = v_to
                        and b.status::text in ('requested', 'offered', 'offer_sent', 'approved', 'confirmed', 'on_rent'));
    -- Quo's own line or a person already texted them: no second "we got it"
    if exists (select 1 from phone_activity a join phone_threads t on t.id = a.thread_id
                where t.number = v_to and a.direction = 'out' and a.started_at > now() - interval '10 minutes')
       or exists (select 1 from phone_outbox o where o.to_number = v_to and o.created_at > now() - interval '10 minutes' and o.status <> 'skipped') then
      return jsonb_build_object('sent', false, 'answer', not v_live, 'why', 'texted in the last 10 minutes');
    end if;
    r := app.contact_confirm(v_name, null, v_to, 'inbound:sms', 'your message');
    return jsonb_build_object('sent', r ? 'text', 'answer', not v_live, 'why', case when r ? 'text' then null else 'already confirmed today' end);
  elsif v_channel = 'email' then
    v_email := app.capture_clean_email(v_sender);
    if v_email is null then return jsonb_build_object('sent', false, 'answer', false, 'why', 'not an email address'); end if;
    -- a bank, Interac or other machine sender (the e-Transfer notices reach rent@): never a reply
    if app.sender_is_automated(v_email, v_body) or v_email ~ '@([a-z0-9-]+\.)*(interac\.ca|turo\.com|airwallex\.com|quo\.com|openphone\.com)$' then
      return jsonb_build_object('sent', false, 'answer', false, 'why', 'a machine sender');
    end if;
    v_live := exists (select 1 from bookings b join renters rn on rn.id = b.renter_id where lower(rn.email) = v_email
                        and b.status::text in ('requested', 'offered', 'offer_sent', 'approved', 'confirmed', 'on_rent'));
    r := app.contact_confirm(v_name, v_email, null, 'inbound:email', 'your email');
    return jsonb_build_object('sent', r ? 'email', 'answer', not v_live and not app.contact_confirm_internal(v_email, null),
                              'why', case when r ? 'email' then null else 'already confirmed today, or staff, owner or unsubscribed' end);
  elsif v_channel in ('whatsapp', 'messenger', 'instagram') then
    if not app.auto_reply_on(v_channel) or not (app.settings()).contact_confirm_enabled then return jsonb_build_object('sent', false, 'answer', false, 'why', 'off'); end if;
    if not app.contact_confirm_claim(v_channel, v_sender, 'inbound:' || v_channel) then return jsonb_build_object('sent', false, 'answer', true, 'why', 'already confirmed today'); end if;
    -- REQ-613: no phone number or email address in it
    return jsonb_build_object('sent', true, 'answer', true,
      'text', 'Hi, it''s CarmaCars. Thanks for your message, we got it. A real person on our team will reply here shortly. You can also see every car and send a booking request at carmacars.ca.');
  end if;
  return jsonb_build_object('sent', false, 'answer', false, 'why', 'unknown channel');
exception when others then
  raise warning 'inbound_ack: %', sqlerrm;
  return jsonb_build_object('sent', false, 'answer', false, 'why', 'error');
end $$;

create function public.server_inbound_ack(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.inbound_ack(p) $$;
revoke all on function app.inbound_ack(jsonb), public.server_inbound_ack(jsonb) from public, anon, authenticated;
grant execute on function app.inbound_ack(jsonb), public.server_inbound_ack(jsonb) to service_role;

-- ================================================================ 2. the answer: a short back-and-forth, not one answer a day
-- (each answer is still checked by the rules; a person talking with them stops it, as before)
select set_config('app.settings_gen', gen_random_uuid()::text, true);
update program_settings set auto_reply_per_sender_day = 5 where auto_reply_per_sender_day < 5;

-- ================================================================ 3. the watch
insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort)
values ('lead_unanswered', 'Nobody answered a customer in 10 minutes', 'Leads', '{admin,unassigned_on_duty:cs,unassigned_on_duty:sales}', 'urgent', 'leads', true, false,
        '6780 (REQ-1145): a text, an email to a lead inbox or a chat message got no reply of any kind, not even the automatic one, in 10 minutes.', 11)
on conflict (rule) do nothing;

-- every unanswered message of the last day, oldest first (also read by the Admin connector and the live check)
create function app.lead_unanswered(p_now timestamptz default now(), p_minutes integer default 10)
returns table (channel text, entity text, entity_id uuid, contact text, body text, received_at timestamptz, path text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  -- texts: the newest inbound text of each thread with nothing sent to that number after it (Quo's line, ours or a person's)
  select * from (
    select distinct on (t.id) 'text'::text, 'phone_thread'::text, t.id, t.number, left(btrim(a.body), 200), a.started_at, '/admin/inbox'::text
      from phone_activity a join phone_threads t on t.id = a.thread_id
     where a.kind = 'text' and a.direction = 'in' and nullif(btrim(coalesce(a.body, '')), '') is not null
       and a.started_at > p_now - interval '1 day' and a.started_at <= p_now - make_interval(mins => p_minutes)
       and t.staff_user_id is null and t.owner_id is null and not t.automated and t.opted_out_at is null
       and coalesce(t.match_kind, '') not in ('staff', 'owner')
       and not app.sender_is_automated(t.number, a.body)
       and not exists (select 1 from phone_activity o where o.thread_id = t.id and o.direction = 'out' and o.started_at > a.started_at)
       and not exists (select 1 from phone_outbox o where o.to_number = t.number and o.created_at > a.started_at and o.status in ('queued', 'sending', 'sent'))
     order by t.id, a.started_at desc) x
  union all
  -- emails to a lead inbox: nothing sent to that address after it (the confirmation, an answer or a person's reply from the site)
  select 'email', 'inbound_email', e.id, lower(e.from_address), left(btrim(coalesce(e.subject, '') || ': ' || coalesce(e.body, '')), 200), e.received_at, '/admin/leads'
    from inbound_emails e
   where not e.automated and e.received_at > p_now - interval '1 day' and e.received_at <= p_now - make_interval(mins => p_minutes)
     and e.owner_id is null and app.email_lead_inbox_kind(split_part(lower(coalesce(e.to_address, '')), '@', 1)) is not null
     and not app.contact_confirm_internal(lower(e.from_address), null)
     and not exists (select 1 from notification_outbox n where lower(n.to_address) = lower(e.from_address) and n.created_at > e.received_at)
     and not exists (select 1 from leads l where lower(l.email) = lower(e.from_address) and l.status::text = 'spam')
  union all
  -- the live chat: a visitor message with no answer from the assistant or a person after it
  select 'chat', 'chat_conversation', c.id, coalesce(c.email, c.phone, c.name, 'a visitor'), left(btrim(m.body), 200), m.at, '/admin/chat'
    from chat_conversations c
    join lateral (select mm.body, mm.at from chat_messages mm where mm.conversation_id = c.id and mm.sender = 'visitor' order by mm.id desc limit 1) m on true
   where m.at > p_now - interval '1 day' and m.at <= p_now - make_interval(mins => p_minutes)
     and not exists (select 1 from chat_messages r where r.conversation_id = c.id and r.sender in ('ai', 'staff') and r.at > m.at)
$$;

create function app.job_lead_reply_watch(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
begin
  for r in select * from app.lead_unanswered(p_now) order by received_at limit 50 loop
    if app.staff_alert('lead_unanswered', r.entity, r.entity_id, r.channel || ':' || to_char(r.received_at at time zone 'America/Toronto', 'YYYY-MM-DD"T"HH24:MI'),
         'Nobody answered a ' || case r.channel when 'text' then 'text' when 'email' then 'customer email' else 'live chat' end,
         left(format('%s wrote: %s. No reply after 10 minutes, not even the automatic one.', r.contact, r.body), 240),
         jsonb_build_object('path_admin', r.path, 'path_staff', case r.channel when 'chat' then '/staff/chat' else '/staff/sales-leads' end)) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.lead_unanswered(timestamptz, integer), app.job_lead_reply_watch(timestamptz) from public, anon, authenticated;
grant execute on function app.lead_unanswered(timestamptz, integer), app.job_lead_reply_watch(timestamptz) to service_role;

-- the Admin alert email too (as for a booked live call and a dispute deadline, 5051)
alter function app.staff_alert(text, text, uuid, text, text, text, jsonb) rename to staff_alert_pre6780;
create function app.staff_alert(p_rule text, p_entity text, p_id uuid, p_disc text, p_title text, p_body text, p_extra jsonb default '{}'::jsonb)
returns bigint
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v bigint := app.staff_alert_pre6780(p_rule, p_entity, p_id, p_disc, p_title, p_body, p_extra);
begin
  if v is not null and p_rule = 'lead_unanswered' then
    begin
      perform app.admin_now_email(p_rule || ':' || coalesce(p_id::text, '') || ':' || coalesce(p_disc, 'x'),
        left(p_title, 140) || coalesce(': ' || nullif(left(btrim(coalesce(p_body, '')), 140), ''), ''),
        rtrim((app.settings()).notify_base_url, '/') || coalesce(nullif(p_extra ->> 'path_admin', ''), '/admin/alerts'),
        app.notify_type_of('staff_alert_normal', p_rule));
    exception when others then raise warning 'admin alert email not queued for %: %', p_rule, sqlerrm;
    end;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.staff_alert(text, text, uuid, text, text, text, jsonb)'::regprocedure, 'app.staff_alert_pre6780(text, text, uuid, text, text, text, jsonb)'::regprocedure);

do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the lead reply watch is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-req1145-lead-reply-watch', '*/5 * * * *', $q$select app.job_lead_reply_watch()$q$);
end $$;
