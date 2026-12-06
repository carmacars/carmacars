-- 99: the live chat's "we will answer by text or email" notice after 5 minutes without an answer (5586). Fixtures start with "nr5586".
select test.suite('99 live chat no reply notice');
create or replace function test.nr_open(p text) returns text language sql as $$
  select app.server_chat_open(jsonb_build_object('vid', md5('nr5586-vid:' || p)::uuid, 'sid', md5('nr5586-sid:' || p)::uuid, 'page', '/cars')) ->> 'token' $$;
create or replace function test.nr_conv(p_token text) returns chat_conversations language sql stable as $$ select * from chat_conversations where token = p_token $$;
create or replace function test.nr_notices(p_token text) returns bigint language sql stable as $$
  select count(*) from chat_messages where conversation_id = (test.nr_conv(p_token)).id and meta ->> 'no_reply_notice' = 'true' $$;

select test.nr_open('a') as t \gset a_
select app.server_chat_visitor_message(:'a_t', 'Is the Camry free Friday?');
select app.job_chat_no_reply_notice();
select test.eq('not before 5 minutes', test.nr_notices(:'a_t'), 0::bigint);
select test.eq('after 5 minutes of silence: one notice asking for contact details',
  (select app.job_chat_no_reply_notice(now() + interval '6 minutes')), 'notices 1');
select test.ok('it asks for a phone number or email and names the channel',
  exists (select 1 from chat_messages m where m.conversation_id = (test.nr_conv(:'a_t')).id and m.meta ->> 'no_reply_notice' = 'true'
            and m.body like '%Leave your phone number or email%' and m.body like '%by text or email%' and m.body !~ '@'));
select app.job_chat_no_reply_notice(now() + interval '20 minutes');
select test.eq('once per visitor message', test.nr_notices(:'a_t'), 1::bigint);
select app.server_chat_visitor_message(:'a_t', 'Hello?');
select app.job_chat_no_reply_notice(now() + interval '30 minutes');
select test.eq('a new unanswered message gets its own notice', test.nr_notices(:'a_t'), 2::bigint);

select test.nr_open('b') as t \gset b_
select app.server_chat_visitor_message(:'b_t', 'Any SUVs?');
select app.server_chat_contact(:'b_t', jsonb_build_object('name', 'Nr Five', 'email', 'nr5586@example.test'));
select app.job_chat_no_reply_notice(now() + interval '6 minutes');
select test.ok('with contact details it says we will answer by text or email',
  exists (select 1 from chat_messages m where m.conversation_id = (test.nr_conv(:'b_t')).id and m.meta ->> 'no_reply_notice' = 'true'
            and m.body like '%We have your contact details%'));

select test.nr_open('c') as t \gset c_
select app.server_chat_visitor_message(:'c_t', 'Hi');
select app.server_chat_ai_reply(:'c_t', '{"body": "Hello! How can I help?", "neurons": 0, "model": "local"}');
select app.job_chat_no_reply_notice(now() + interval '6 minutes');
select test.eq('an answered message gets no notice', test.nr_notices(:'c_t'), 0::bigint);
select test.ok('the visitor reads the notice in the poll',
  exists (select 1 from jsonb_array_elements(app.chat_poll(:'a_t', 0) -> 'messages') m where m ->> 'body' like 'Nobody has answered yet%'));
select test.ok('privileges: only the server runs the job', not has_function_privilege('authenticated', 'app.job_chat_no_reply_notice(timestamptz)', 'execute'));
