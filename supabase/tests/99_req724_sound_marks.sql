-- 99 (REQ-724, migration 5540): the marks the portals' sounds compare. A newer lead, visitor, customer chat message or
-- notification raises its mark (milliseconds of its time; a chat message's id); the person's own lead, visit, chat reply or the notification of their own action does
-- not; test leads and excluded visits never count; office staff do not hear another person's lead or chat; field staff
-- hear only their own notifications. Fixture times are 50 years ahead, so other files' rows never come after them.
-- Fixtures start with "snd"; cleans up after itself.
select test.suite('99 REQ-724 sound marks');

select test.mk_user('snd_admin', 'admin');
select test.mk_user('snd_sales', 'va', 'sales');
select test.mk_user('snd_sales2', 'va', 'sales');
select test.mk_user('snd_field', 'field');

create or replace function test.snd(p_user text, p_scope text, p_key text) returns text
language sql as $$ select app.server_sound_marks(test.id(p_user), p_scope) ->> p_key $$;
create table test.snd_base as select date_trunc('second', now()) + interval '50 years' as t;
create or replace function test.snd_t(p_min int) returns timestamptz language sql stable as $$ select t + make_interval(mins => p_min) from test.snd_base $$;
create or replace function test.snd_ms(p_min int) returns text language sql stable as $$ select ((extract(epoch from test.snd_t(p_min)) * 1000)::bigint)::text $$;
create or replace function test.snd_alert(p_user text, p_scope text) returns jsonb
language sql as $$ select app.server_sound_marks(test.id(p_user), p_scope) -> 'alert' $$;

-- ================================================================== leads
insert into leads (id, kind, name, email, source, created_at) values (test.id('snd_l1'), 'contact', 'Lena Sound', 'snd_lena@example.test', 'web', test.snd_t(1));
select test.eq('a new lead is the Admin''s lead mark', test.snd('snd_admin', 'admin', 'lead'), test.snd_ms(1));
select test.eq('an unassigned lead is the salesperson''s lead mark', test.snd('snd_sales', 'office', 'lead'), test.snd_ms(1));
insert into leads (id, kind, name, email, source, sourced_by, created_at) values (test.id('snd_l2'), 'contact', 'Own Lead', 'snd_own@example.test', 'manual', test.id('snd_sales'), test.snd_t(2));
select test.eq('a lead the salesperson added makes no sound for them', test.snd('snd_sales', 'office', 'lead'), test.snd_ms(1));
select test.eq('the same lead is new for the Admin', test.snd('snd_admin', 'admin', 'lead'), test.snd_ms(2));
-- the assignment guards want an onboarded staff member (not a fixture); only the sound scope is tested here
set session_replication_role = replica;
insert into leads (id, kind, name, email, source, assigned_to, created_at) values (test.id('snd_l3'), 'contact', 'Theirs', 'snd_theirs@example.test', 'web', test.id('snd_sales2'), test.snd_t(3));
reset session_replication_role;
select test.eq('a lead assigned to someone else makes no sound for office staff', test.snd('snd_sales', 'office', 'lead'), test.snd_ms(1));
select test.eq('it does for the person it is assigned to', test.snd('snd_sales2', 'office', 'lead'), test.snd_ms(3));
insert into leads (id, kind, name, email, source, status, created_at) values (test.id('snd_l4'), 'contact', 'Spam', 'snd_spam@example.test', 'web', 'spam', test.snd_t(4));
select test.eq('a spam or closed (test) lead makes no sound', test.snd('snd_admin', 'admin', 'lead'), test.snd_ms(3));

-- ================================================================== visitors
insert into visitor_sessions (id, visitor_id, consent, current_path, started_at, last_seen_at) values (test.id('snd_s1'), test.id('snd_v1'), 'essential', '/cars', test.snd_t(1), test.snd_t(1) + interval '5 seconds');
select test.eq('a new visit is the visitor mark', test.snd('snd_sales', 'office', 'visitor'), test.snd_ms(1));
insert into visitor_sessions (id, visitor_id, user_id, consent, current_path, started_at, last_seen_at) values (test.id('snd_s2'), test.id('snd_v2'), test.id('snd_sales'), 'essential', '/', test.snd_t(2), test.snd_t(2) + interval '5 seconds');
insert into visitor_sessions (id, visitor_id, consent, current_path, started_at, last_seen_at) values (test.id('snd_s3'), test.id('snd_v3'), 'essential', '/', test.snd_t(3), test.snd_t(3));
select test.eq('a visit with no heartbeat yet (one hit, often a bot) makes no sound', test.snd('snd_sales', 'office', 'visitor'), test.snd_ms(1));
select test.eq('the person''s own visit makes no sound', test.snd('snd_sales', 'office', 'visitor'), test.snd_ms(1));
update visitor_sessions set exclude_reason = 'bot' where id = test.id('snd_s2');
select test.eq('an excluded visit (bot, staff, test) makes no sound', test.snd('snd_admin', 'admin', 'visitor'), test.snd_ms(1));
select test.eq('field staff get no visitor mark', test.snd('snd_field', 'self', 'visitor'), null::text);

-- ================================================================== chat
insert into chat_conversations (id, visitor_id, name, email) values (test.id('snd_c1'), test.id('snd_v1'), 'Cleo Chat', 'snd_cleo@example.test');
insert into chat_messages (conversation_id, sender, body) values (test.id('snd_c1'), 'visitor', 'Is the car free on Friday?');
select test.eq('a customer''s chat message is the chat mark',
  test.snd('snd_sales', 'office', 'chat'), (select max(id)::text from chat_messages where conversation_id = test.id('snd_c1')));
insert into chat_messages (conversation_id, sender, staff_id, body) values (test.id('snd_c1'), 'staff', test.id('snd_sales'), 'Yes it is.');
select test.eq('a staff reply makes no sound',
  test.snd('snd_sales', 'office', 'chat'), (select max(id)::text from chat_messages where conversation_id = test.id('snd_c1') and sender = 'visitor'));
update chat_conversations set assigned_to = test.id('snd_sales2') where id = test.id('snd_c1');
insert into chat_messages (conversation_id, sender, body) values (test.id('snd_c1'), 'visitor', 'Great, thanks');
select test.ok('a chat assigned to someone else makes no sound for office staff',
  test.snd('snd_sales', 'office', 'chat') is distinct from (select max(id)::text from chat_messages where conversation_id = test.id('snd_c1')));
select test.eq('it does for the person it is assigned to and for the Admin',
  test.snd('snd_sales2', 'office', 'chat') || '/' || test.snd('snd_admin', 'admin', 'chat'),
  (select max(id)::text || '/' || max(id)::text from chat_messages where conversation_id = test.id('snd_c1')));

-- ================================================================== notifications
delete from notifications where user_id = test.id('snd_field');
insert into app_events (id, code, entity, actor_user_id) overriding system value
  values (-724001, 'snd_test', 'test', test.id('snd_field')), (-724002, 'snd_test', 'test', test.id('snd_admin'));
insert into notifications (id, user_id, code, title, dedupe_key, event_id, created_at)
  values (test.id('snd_n1'), test.id('snd_field'), (select code from notification_catalogue where code not like '%lead%' and code not like '%chat%' and code not like '%visitor%' order by code limit 1),
          'Something new', 'snd_n1', -724002, test.snd_t(1));
select test.eq('a new notification is the alert mark, kind alert', test.snd_alert('snd_field', 'self'), jsonb_build_object('at', test.snd_ms(1)::bigint, 'kind', 'alert'));
insert into notifications (id, user_id, code, title, dedupe_key, event_id, created_at)
  values (test.id('snd_n2'), test.id('snd_field'), 'staff_lead_new', 'Own action', 'snd_n2', -724001, test.snd_t(2));
select test.eq('a notification of the person''s own action makes no sound', test.snd_alert('snd_field', 'self') ->> 'at', test.snd_ms(1));
update notifications set event_id = null where id = test.id('snd_n2');
select test.eq('a lead notification plays the lead sound', test.snd_alert('snd_field', 'self'), jsonb_build_object('at', test.snd_ms(2)::bigint, 'kind', 'lead'));
update notifications set read_at = now() where user_id = test.id('snd_field');
select test.ok('a read notification makes no sound', test.snd('snd_field', 'self', 'alert') is null);
select test.eq('field staff get no lead or chat mark', coalesce(test.snd('snd_field', 'self', 'lead'), '') || coalesce(test.snd('snd_field', 'self', 'chat'), ''), '');
select test.eq('only the service role reads the marks',
  (select has_function_privilege('authenticated', 'public.server_sound_marks(uuid, text)', 'execute')::text || has_function_privilege('anon', 'public.server_sound_marks(uuid, text)', 'execute')::text), 'falsefalse');

-- ================================================================== clean up
delete from notifications where id in (test.id('snd_n1'), test.id('snd_n2'));
delete from app_events where id in (-724001, -724002);
delete from chat_conversations where id = test.id('snd_c1');
delete from visitor_sessions where id in (test.id('snd_s1'), test.id('snd_s2'), test.id('snd_s3'));
delete from notifications where entity_id in (select test.id(x) from unnest(array['snd_l1','snd_l2','snd_l3','snd_l4']) x);
delete from leads where id in (select test.id(x) from unnest(array['snd_l1','snd_l2','snd_l3','snd_l4']) x);
drop function test.snd(text, text, text);
drop function test.snd_alert(text, text);
drop function test.snd_ms(int);
drop function test.snd_t(int);
drop table test.snd_base;
