-- REQ-668, REQ-614, REQ-266 (Dec 4): the live chat answers every message on our own server's AI, hands a chat back to
-- the AI after 15 minutes of human silence, keeps escalations with a person, and alerts the salesperson of a customer.
--   1. Why visitors got no reply: one failed AI reply (Gemini answered 404 from Dec 1) handed the chat to a person
--      ('waiting'), and a waiting chat never went back to the AI, so every later message waited for a person too.
--      Now only an escalation (the visitor asked for a person, or the assistant handed over: complaint, damage,
--      payment, ...) keeps a chat waiting. A chat waiting because the AI failed, or is over its share, tries the AI
--      again on the visitor's next message.
--   2. A person who took a chat (joined or replied) and wrote nothing for 15 minutes hands it back to the AI on the
--      visitor's next message. The AI answers whenever the chat is the AI's and the Admin switch "the AI assistant
--      answers first" is on. The Workers AI neuron share no longer stops it: the server's model costs nothing.
--   3. Live chat and the auto-replies run only on the server's own model (route local_only): never Gemini, and not
--      Workers AI (Abbas, Dec 4 16:54: no longer paid for; the server's model is free and may take its time).
--   4. REQ-614: every live chat message and every inbound message (text, email, portal) from a customer a salesperson
--      handles (their open offer or booking, a sale they closed, a lead assigned to or claimed by them) alerts that
--      salesperson (bell and push, 'sales_customer_message'), whoever has the chat. They no longer get the general
--      chat alert for the same message.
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

-- ================================================================ 1. escalations stay with a person
alter table chat_conversations add column if not exists escalated boolean not null default false;
comment on column chat_conversations.escalated is 'REQ-668 (5585): a person is required (the visitor asked, or the assistant handed over). A chat waiting for any other reason goes back to the AI on the visitor''s next message.';

alter function app.server_chat_handoff(text, text, text) rename to server_chat_handoff_pre5585;
create function app.server_chat_handoff(p_token text, p_reason text, p_message text default null, p_escalate boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare r jsonb := app.server_chat_handoff_pre5585(p_token, p_reason, p_message);
begin
  if p_escalate then update chat_conversations set escalated = true where token = p_token and status <> 'closed'; end if;
  return r;
end $$;
select pg_temp.copy_grants('app.server_chat_handoff(text, text, text, boolean)'::regprocedure, 'app.server_chat_handoff_pre5585(text, text, text)'::regprocedure);
revoke all on function app.server_chat_handoff_pre5585(text, text, text) from public, anon, authenticated;
grant execute on function app.server_chat_handoff_pre5585(text, text, text) to service_role;

drop function public.server_chat_handoff(text, text, text);
create function public.server_chat_handoff(p_token text, p_reason text, p_message text default null, p_escalate boolean default false) returns jsonb
language sql security definer set search_path = public, app as $$ select app.server_chat_handoff(p_token, p_reason, p_message, p_escalate) $$;
revoke all on function public.server_chat_handoff(text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.server_chat_handoff(text, text, text, boolean) to service_role;

-- a person takes the chat, or it goes back to the assistant (a hand-back by hand too): the escalation is answered
create or replace function app.chat_clear_escalated() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  new.escalated := false;
  return new;
end $$;
drop trigger if exists chat_conversations_clear_escalated on chat_conversations;
create trigger chat_conversations_clear_escalated before update of status on chat_conversations for each row
  when (new.status in ('human', 'ai') and new.escalated) execute function app.chat_clear_escalated();

-- ================================================================ 2. the salesperson of a customer
-- The active Sales people who handle a customer: an open offer or booking credited to them, a sale they closed
-- (app.sales_owns_customer), or a lead assigned to them or held by their claim (by the lead, its email or its phone).
create function app.sales_handlers(p_renter uuid, p_email text, p_phone text, p_lead uuid default null) returns uuid[]
language sql stable security definer set search_path = public, app as $$
  with k as (select nullif(lower(btrim(coalesce(p_email, ''))), '') as email,
                    nullif(right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10), '') as phone),
  l as (select x.id, x.assigned_to from leads x, k
         where x.status not in ('closed', 'spam')
           and (x.id = p_lead or (k.email is not null and lower(x.email) = k.email)
                or (length(k.phone) = 10 and right(regexp_replace(coalesce(x.phone, ''), '\D', '', 'g'), 10) = k.phone)))
  select coalesce(array_agg(distinct u.id), '{}'::uuid[])
    from users u
   where u.status = 'active' and app.user_va_has(u.id, 'sales') and app.live_staff_ok(u.id)
     and (exists (select 1 from bookings b where p_renter is not null and b.renter_id = p_renter and b.sales_staff_id = u.id
                    and b.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent'))
          or app.sales_owns_customer(u.id, p_renter)
          or exists (select 1 from l where l.assigned_to = u.id)
          or exists (select 1 from l join lead_claims c on c.lead_id = l.id where c.claimed_by = u.id and c.expires_at > now()))
$$;
revoke all on function app.sales_handlers(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function app.sales_handlers(uuid, text, text, uuid) to service_role;

create function app.chat_sales_handlers(c chat_conversations) returns uuid[]
language sql stable security definer set search_path = public, app as $$
  select app.sales_handlers(coalesce(c.renter_id, (select b.renter_id from bookings b where b.id = c.booking_id)), c.email, c.phone, c.lead_id)
$$;
revoke all on function app.chat_sales_handlers(chat_conversations) from public, anon, authenticated;
grant execute on function app.chat_sales_handlers(chat_conversations) to service_role;

insert into notification_catalogue (code, audience, also_sent_to, category, subject, preheader, has_email, priority, emitted_by, link_path, push_topic)
values ('sales_customer_message', 'staff_va_sales', '{}'::text[], 'transactional', 'Your customer {{customer_name}} wrote ({{channel}})',
        '{{message_excerpt}}', false, 3, 'app.sales_customer_alert, app.server_chat_visitor_message (5585)', null, 'messages')
on conflict (code) do update set audience = excluded.audience, also_sent_to = excluded.also_sent_to, subject = excluded.subject, preheader = excluded.preheader,
  has_email = excluded.has_email, emitted_by = excluded.emitted_by, push_topic = excluded.push_topic;

-- an inbound text, email or portal message from a customer a salesperson handles
create function app.sales_customer_alert() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_renter uuid := coalesce(new.renter_id, (select b.renter_id from bookings b where b.id = new.booking_id));
  v_to uuid[];
begin
  v_to := app.sales_handlers(v_renter,
    case when new.channel = 'email' then coalesce(substring(new.from_address from '<([^>]+)>'), new.from_address) end,
    case when new.channel in ('sms', 'whatsapp', 'phone') then new.from_address end);
  if cardinality(v_to) > 0 then
    perform app.ntf_emit('sales_customer_message', 'message', new.id, 'in', jsonb_build_object('to', to_jsonb(v_to)));
  end if;
  return null;
exception when others then
  raise warning 'sales customer alert not raised for message %: %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists messages_z_sales_alert on messages;
create trigger messages_z_sales_alert after insert on messages for each row when (new.direction = 'inbound') execute function app.sales_customer_alert();

alter function app.notification_recipients(app_events, notification_catalogue) rename to notification_recipients_pre5585;
create function app.notification_recipients(p_event app_events, p_c notification_catalogue)
returns table (audience text, user_id uuid, email text, name text, renter_id uuid, owner_id uuid, immediate boolean)
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_skip uuid[] := '{}';
  c chat_conversations;
begin
  if p_c.code = 'sales_customer_message' then
    return query select 'staff_va_sales'::text, u.id, u.email, u.full_name, null::uuid, null::uuid, true
                   from users u
                  where u.id in (select (x #>> '{}')::uuid from jsonb_array_elements(coalesce(p_event.payload -> 'to', '[]'::jsonb)) x)
                    and u.status = 'active' and app.live_staff_ok(u.id);
    return;
  end if;
  if p_c.code = 'staff_chat_message' then
    -- the customer's salesperson has their own alert for the same message
    select * into c from chat_conversations x where x.id = p_event.entity_id;
    if c.id is not null then v_skip := app.chat_sales_handlers(c); end if;
  end if;
  return query select r.* from app.notification_recipients_pre5585(p_event, p_c) r where r.user_id is null or not (r.user_id = any (v_skip));
end $$;
select pg_temp.copy_grants('app.notification_recipients(app_events, notification_catalogue)'::regprocedure, 'app.notification_recipients_pre5585(app_events, notification_catalogue)'::regprocedure);

alter function app.notification_payload(text, app_events, jsonb) rename to ntf_payload_pre5585;
create function app.notification_payload(p_code text, p_event app_events, p_to jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  x jsonb := app.ntf_payload_pre5585(p_code, p_event, p_to);
  c chat_conversations;
  m messages;
  v_path text;
begin
  if p_code <> 'sales_customer_message' then return x; end if;
  if p_event.entity = 'chat_conversation' then
    select * into c from chat_conversations where id = p_event.entity_id;
    return x || jsonb_build_object('customer_name', app.visitor_chat_name(c), 'channel', 'live chat',
      'message_excerpt', left(coalesce((select cm.body from chat_messages cm where cm.id = (p_event.payload ->> 'message_id')::bigint), ''), 140),
      '_url', app.ntf_link('va_chat') || '?id=' || c.id);
  end if;
  select * into m from messages where id = p_event.entity_id;
  v_path := coalesce(app.alert_record_path(false, 'booking', m.booking_id), '/staff/messages');
  return x || jsonb_build_object(
    'customer_name', coalesce((select nullif(btrim(r.legal_name), '') from renters r where r.id = coalesce(m.renter_id, (select b.renter_id from bookings b where b.id = m.booking_id))),
                              nullif(btrim(m.from_address), ''), 'a customer'),
    'channel', case m.channel when 'sms' then 'text' when 'portal' then 'booking message' else m.channel end,
    'message_excerpt', left(btrim(coalesce(m.subject || ': ', '') || coalesce(m.body, '')), 140),
    '_url', rtrim((app.settings()).notify_base_url, '/') || v_path);
end $$;
select pg_temp.copy_grants('app.notification_payload(text, app_events, jsonb)'::regprocedure, 'app.ntf_payload_pre5585(text, app_events, jsonb)'::regprocedure);

-- ================================================================ 3. the visitor's message: who answers it
alter function app.server_chat_visitor_message(text, text) rename to server_chat_visitor_message_pre5585;
create function app.server_chat_visitor_message(p_token text, p_body text) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  r jsonb := app.server_chat_visitor_message_pre5585(p_token, p_body);
  c chat_conversations;
  v_on boolean;
  v_person_at timestamptz;
  v_quiet boolean;
  v_to uuid[];
begin
  if not coalesce((r ->> 'ok')::boolean, false) then return r; end if;
  select * into c from chat_conversations where token = p_token for update;
  v_on := coalesce((app.chat_budget() ->> 'ai_enabled')::boolean, false);
  -- the person's last word: a reply, or joining the chat
  select max(m.at) into v_person_at from chat_messages m
   where m.conversation_id = c.id and (m.sender = 'staff' or coalesce((m.meta ->> 'joined')::boolean, false));
  v_quiet := v_person_at is null or v_person_at < now() - interval '15 minutes';
  if v_on and v_quiet and c.status = 'human' then
    update chat_conversations set status = 'ai', assigned_to = null where id = c.id returning * into c;
    insert into chat_messages (conversation_id, sender, body, meta)
    values (c.id, 'system', 'The CarmaCars assistant is back to help. Ask for a person any time.', '{"hand_back": true, "auto": true}');
  elsif v_on and v_quiet and c.status = 'waiting' and not c.escalated then
    update chat_conversations set status = 'ai' where id = c.id returning * into c;
    perform app.chat_staff_note(c.id, 'The assistant answers again (the chat waited because ' || coalesce(c.human_reason, 'the assistant could not reply') || '). Reply here to take over.');
  end if;
  -- REQ-614: the customer's salesperson hears about every message, whoever has the chat
  begin
    v_to := app.chat_sales_handlers(c);
    if cardinality(v_to) > 0 then
      perform app.ntf_emit('sales_customer_message', 'chat_conversation', c.id, r ->> 'id', jsonb_build_object('message_id', (r ->> 'id')::bigint, 'to', to_jsonb(v_to)));
    end if;
  exception when others then raise warning 'sales customer alert not raised for chat %: %', c.number, sqlerrm;
  end;
  return r || jsonb_build_object('status', c.status, 'ai', c.status = 'ai' and v_on, 'staff_replied', false,
    'ai_reason', case when c.status <> 'ai' then 'person' when not v_on then 'off' end,
    'reason', case when c.status = 'ai' and not v_on then app.chat_budget() ->> 'reason' end);
end $$;
select pg_temp.copy_grants('app.server_chat_visitor_message(text, text)'::regprocedure, 'app.server_chat_visitor_message_pre5585(text, text)'::regprocedure);

-- ================================================================ 4. our own server's model, never Gemini
alter function app.ai_private(text) rename to ai_private_pre5585;
create function app.ai_private(p_purpose text) returns boolean language sql immutable set search_path = public, app, pg_temp as $$
  select p_purpose = 'chat' or app.ai_private_pre5585(p_purpose) $$;
select pg_temp.copy_grants('app.ai_private(text)'::regprocedure, 'app.ai_private_pre5585(text)'::regprocedure);

insert into app.ai_routes (purpose, route, updated_at) values ('chat', 'local_only', now()), ('faq_reply', 'local_only', now())
on conflict (purpose) do update set route = excluded.route, updated_by = null, updated_at = excluded.updated_at;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['server_chat_visitor_message_pre5585', 'notification_recipients_pre5585', 'ntf_payload_pre5585',
                                                                'ai_private_pre5585', 'chat_clear_escalated', 'sales_customer_alert'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
