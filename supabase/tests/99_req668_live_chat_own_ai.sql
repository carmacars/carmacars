-- 99: REQ-668, REQ-614 (migration 5585). Who answers a live chat message: the assistant again after a failed reply, a
-- person for an escalation, the assistant again after 15 minutes of a person's silence; the server's own model, never
-- Gemini; the salesperson of a customer alerted for every chat and inbound message. Fixtures start with "rq668".
select test.suite('99 req668 live chat on our own AI');

select test.mk_user('rq668_sales', 'va', 'sales');
select test.mk_user('rq668_other', 'va', 'sales');
select test.mk_user('rq668_cs', 'va', 'cs');
update program_settings set chat_ai_enabled = true;
create or replace function test.rq668_open(p text) returns text language sql as $$
  select app.server_chat_open(jsonb_build_object('vid', md5('rq668-vid:' || p)::uuid, 'sid', md5('rq668-sid:' || p)::uuid, 'page', '/cars')) ->> 'token' $$;
create or replace function test.rq668_conv(p_token text) returns chat_conversations language sql stable as $$ select * from chat_conversations where token = p_token $$;
create or replace function test.rq668_say(p_token text, p_body text) returns jsonb language sql as $$ select app.server_chat_visitor_message(p_token, p_body) $$;

-- ================================================================ 1. a failed reply is not a hand-over for good
select test.rq668_open('fail') as t \gset f_
select test.eq('a new chat: the assistant answers the first message', test.rq668_say(:'f_t', 'Hi, do you have SUVs?') ->> 'ai', 'true');
select app.server_chat_handoff(:'f_t', 'the assistant is not available');
select test.eq('the reply failed: the chat waits for a person, not as an escalation',
  (select status || ' ' || escalated from test.rq668_conv(:'f_t')), 'waiting false');
select test.eq('the next message goes back to the assistant', (select v ->> 'status' || ' ' || (v ->> 'ai') from (select test.rq668_say(:'f_t', 'Hello?') v) x), 'ai true');
select test.ok('staff read why in a note the visitor never sees',
  exists (select 1 from chat_messages m where m.conversation_id = (test.rq668_conv(:'f_t')).id and (m.meta ->> 'staff_only')::boolean and m.body like 'The assistant answers again%'));

-- ================================================================ 2. an escalation stays with a person
select test.rq668_open('esc') as t \gset e_
select test.rq668_say(:'e_t', 'I want to speak to someone');
select public.server_chat_handoff(:'e_t', 'asked for a person', null, true);
select test.eq('an escalation waits for a person', (select v ->> 'status' || ' ' || (v ->> 'ai') from (select test.rq668_say(:'e_t', 'Anyone there?') v) x), 'waiting false');
select test.ok('it is marked escalated', (test.rq668_conv(:'e_t')).escalated);

-- ================================================================ 3. a person who goes quiet for 15 minutes hands back
select app.chat_staff_do(test.id('rq668_cs'), 'chat_reply', jsonb_build_object('id', (test.rq668_conv(:'e_t')).id, 'body', 'Hi, I am here. How can I help?'));
select test.eq('a person replied: the chat is theirs and the escalation is answered', (select status || ' ' || escalated from test.rq668_conv(:'e_t')), 'human false');
select test.eq('within 15 minutes the assistant stays quiet', (select v ->> 'status' || ' ' || (v ->> 'ai') from (select test.rq668_say(:'e_t', 'One sec') v) x), 'human false');
update chat_messages set at = at - interval '16 minutes' where conversation_id = (test.rq668_conv(:'e_t')).id and sender = 'staff';
select test.eq('16 minutes of silence: the next message goes to the assistant', (select v ->> 'status' || ' ' || (v ->> 'ai') from (select test.rq668_say(:'e_t', 'Hello??') v) x), 'ai true');
select test.ok('the visitor reads that the assistant is back',
  exists (select 1 from chat_messages m where m.conversation_id = (test.rq668_conv(:'e_t')).id and m.sender = 'system' and (m.meta ->> 'auto')::boolean and (m.meta ->> 'hand_back')::boolean));
select test.rq668_open('join') as t \gset j_
select test.rq668_say(:'j_t', 'Hi');
select app.chat_staff_do(test.id('rq668_cs'), 'chat_take', jsonb_build_object('id', (test.rq668_conv(:'j_t')).id));
select test.eq('a person who joined and wrote nothing keeps the chat for 15 minutes', test.rq668_say(:'j_t', 'Hi again') ->> 'ai', 'false');
update chat_messages set at = at - interval '16 minutes' where conversation_id = (test.rq668_conv(:'j_t')).id;
select test.eq('then hands it back', test.rq668_say(:'j_t', 'Still there?') ->> 'ai', 'true');

select test.rq668_open('back') as t \gset b_
select test.rq668_say(:'b_t', 'A person please');
select public.server_chat_handoff(:'b_t', 'asked for a person', null, true);
select app.chat_staff_do(test.id('rq668_cs'), 'chat_hand_back', jsonb_build_object('id', (test.rq668_conv(:'b_t')).id));
select app.server_chat_handoff(:'b_t', 'the assistant is not available');
select test.eq('handed back by hand, then a failed reply: not an escalation, the assistant tries again',
  (select v ->> 'status' from (select test.rq668_say(:'b_t', 'Hi?') v) x), 'ai');

-- ================================================================ 4. the Admin switch still holds
update program_settings set chat_ai_enabled = false;
select test.rq668_open('off') as t \gset o_
select test.eq('the AI assistant turned off: the chat is for a person from the start', (select (v ->> 'ai') || ' ' || (v ->> 'ai_reason') from (select test.rq668_say(:'o_t', 'Hi') v) x), 'false person');
select app.server_chat_handoff(:'o_t', 'the AI assistant is turned off');
select test.eq('a chat waiting while it is off stays with a person', test.rq668_say(:'o_t', 'Hello?') ->> 'status', 'waiting');
update program_settings set chat_ai_enabled = true;

-- ================================================================ 5. our own server's model, never Gemini
select test.ok('live chat is private: never sent to Gemini', app.ai_private('chat') and app.ai_private('faq_reply'));
-- 99_ai_chain deletes every route: the migration's two rows are put back, then read
insert into app.ai_routes (purpose, route) values ('chat', 'local_only'), ('faq_reply', 'local_only') on conflict (purpose) do update set route = excluded.route;
select test.eq('live chat and the auto-replies ask only the server''s own model',
  (select string_agg(purpose || '=' || route, ',' order by purpose) from app.ai_routes where purpose in ('chat', 'faq_reply')), 'chat=local_only,faq_reply=local_only');

-- ================================================================ 6. REQ-614: the salesperson of a customer is alerted
-- the lead's own triggers are off for this fixture (the test fences close a test email's lead and never let a test
-- account be its assignee)
set session_replication_role = replica;
insert into leads (kind, name, email, phone, assigned_to) values ('contact', 'Rq Six', 'rq668-buyer@example.test', '(416) 555-0668', test.id('rq668_sales'));
set session_replication_role = origin;
select test.rq668_open('sale') as t \gset s_
select app.server_chat_contact(:'s_t', jsonb_build_object('name', 'Rq Six', 'email', 'RQ668-buyer@example.test'));
select test.eq('the lead''s salesperson handles the chat (by its email), nobody else',
  app.chat_sales_handlers(test.rq668_conv(:'s_t')), array[test.id('rq668_sales')]);
select test.rq668_say(:'s_t', 'Is the Camry free Friday?');
select test.eq('a chat message the assistant answers still alerts the salesperson',
  (select count(*) from app_events e where e.code = 'sales_customer_message' and e.entity_id = (test.rq668_conv(:'s_t')).id), 1::bigint);
select test.eq('to them alone, sent at once (immediate)',
  (select string_agg(r.user_id::text || ' ' || r.immediate, ',') from app_events e, app.notification_recipients(e, (select c from notification_catalogue c where c.code = 'sales_customer_message')) r
    where e.code = 'sales_customer_message' and e.entity_id = (test.rq668_conv(:'s_t')).id),
  test.id('rq668_sales')::text || ' true');
select test.eq('the alert names the customer and the channel',
  (select p ->> 'customer_name' || ' | ' || (p ->> 'channel') || ' | ' || (p ->> 'message_excerpt') from app_events e,
     lateral app.notification_payload('sales_customer_message', e, '{}'::jsonb) p where e.code = 'sales_customer_message' and e.entity_id = (test.rq668_conv(:'s_t')).id),
  'Rq Six | live chat | Is the Camry free Friday?');
select public.server_chat_handoff(:'s_t', 'asked for a person', null, true);
select test.rq668_say(:'s_t', 'Please call me');
select test.ok('the general chat alert skips the salesperson (they have their own) and still reaches customer service',
  (select coalesce(bool_and(r.user_id <> test.id('rq668_sales')) and bool_or(r.user_id = test.id('rq668_cs')), false)
     from app_events e, app.notification_recipients(e, (select c from notification_catalogue c where c.code = 'staff_chat_message')) r
    where e.code = 'staff_chat_message' and e.entity_id = (test.rq668_conv(:'s_t')).id));
insert into messages (direction, channel, body, from_address, status) values ('inbound', 'sms', 'Any update on my quote?', '+1 416-555-0668', 'received');
select test.eq('a text from the lead''s phone alerts the salesperson',
  (select count(*) from app_events e join messages m on m.id = e.entity_id where e.code = 'sales_customer_message' and m.body = 'Any update on my quote?'), 1::bigint);
insert into messages (direction, channel, body, from_address, status) values ('inbound', 'sms', 'Who is this?', '+1 416-555-0999', 'received');
select test.eq('a text from anyone else alerts no salesperson',
  (select count(*) from app_events e join messages m on m.id = e.entity_id where e.code = 'sales_customer_message' and m.body = 'Who is this?'), 0::bigint);
update leads set status = 'closed' where email = 'rq668-buyer@example.test';
select test.eq('a closed lead is no longer theirs', app.sales_handlers(null, 'rq668-buyer@example.test', null), '{}'::uuid[]);

select test.ok('privileges: only the server calls the new functions',
  not has_function_privilege('authenticated', 'app.sales_handlers(uuid, text, text, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.server_chat_handoff(text, text, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'app.server_chat_visitor_message_pre5585(text, text)', 'execute'));
