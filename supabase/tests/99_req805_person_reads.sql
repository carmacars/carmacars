-- 99: REQ-805, the lead page reads (6100); REQ-1053, the Messages list and badge (6603). app.person_phone and app.person_sessions find the same rows as before, by index:
-- a call on the lead, a text on a thread with the person's number, a visit with their email, a visit from the chat of the lead.
-- Fixtures start with "p805"; every address is example.test.
select test.suite('99 person reads for the lead page');
insert into leads (id, kind, email, phone, name, message) values (test.id('lead:p805'), 'contact', 'p805@example.test', '416-555-0805', 'P 805', 'hi');
insert into phone_threads (id, number) values (test.id('thr:p805a'), '+14165550805'), (test.id('thr:p805b'), '+14165550899');
insert into phone_activity (id, thread_id, kind, direction, body, lead_id) values
  (test.id('act:p805lead'), test.id('thr:p805b'), 'call', 'in', 'on the lead', test.id('lead:p805')),
  (test.id('act:p805thread'), test.id('thr:p805a'), 'text', 'in', 'on the number', null),
  (test.id('act:p805other'), test.id('thr:p805b'), 'text', 'in', 'someone else', null);
insert into phone_activity (id, thread_id, kind, direction, body, started_at) values
  (test.id('act:p805old'), test.id('thr:p805a'), 'text', 'in', 'older than a year', now() - interval '400 days');
select test.eq('calls and texts: on the lead, on the number, not another person, not older than the window',
  (select string_agg(a.body, ',' order by a.body) from app.person_phone(jsonb_build_object('leads', jsonb_build_array(test.id('lead:p805')), 'emails', '[]'::jsonb, 'phones', jsonb_build_array('+14165550805'))) a),
  'on the lead,on the number');
insert into chat_conversations (id, lead_id, visitor_id) values (test.id('chat:p805'), test.id('lead:p805'), test.id('vis:p805chat'));
insert into visitor_sessions (id, visitor_id, known_email) values
  (test.id('ses:p805mail'), test.id('vis:p805mail'), 'P805@example.test'),
  (test.id('ses:p805chat'), test.id('vis:p805chat'), null),
  (test.id('ses:p805other'), test.id('vis:p805other'), 'other@example.test');
select test.eq('visits: by the email (any case) and by the chat of the lead, not another visitor',
  (select count(*) || ':' || bool_and(s.id in (test.id('ses:p805mail'), test.id('ses:p805chat')))::text
     from app.person_sessions(jsonb_build_object('leads', jsonb_build_array(test.id('lead:p805')), 'emails', jsonb_build_array('p805@example.test'), 'phones', '[]'::jsonb)) s),
  '2:true');

-- REQ-1053 (6603): the Messages list reads each conversation once and the top bar badge is kept 30 seconds a person.
-- Fixtures start with "m1053"; every address is example.test.
select test.mk_user('m1053cs', 'va', 'cs');
select test.mk_renter('m1053a'); select test.mk_renter('m1053b');
insert into messages (direction, channel, body, renter_id, status, occurred_at) values
  ('inbound', 'email', 'a asks', test.id('renter:m1053a'), 'received', app.msg_epoch() + interval '1 second'),
  ('outbound', 'email', 'we answer', test.id('renter:m1053a'), 'sent', app.msg_epoch() + interval '2 seconds'),
  ('inbound', 'portal', 'a asks again', test.id('renter:m1053a'), 'received', app.msg_epoch() + interval '3 seconds'),
  ('inbound', 'email', 'b asks', test.id('renter:m1053b'), 'received', app.msg_epoch() + interval '1 second'),
  ('inbound', 'email', 'b asks again', test.id('renter:m1053b'), 'received', app.msg_epoch() + interval '2 seconds');
select test.eq('list: unread counts only what came after our last reply; waiting from the first message after it',
  (select string_agg(r.last_body || '=' || r.unread || ':' || coalesce(extract(epoch from r.waiting_since - app.msg_epoch())::text, '-'), ', ' order by r.last_body)
     from app.msg_list_rows(test.id('m1053cs')) r where r.convo in ('r:' || test.id('renter:m1053a'), 'r:' || test.id('renter:m1053b'))),
  'a asks again=1:3.000000, b asks again=2:1.000000');
select test.eq('a Sales member does not list a renter who is not theirs',
  (select count(*) from app.msg_list_rows(test.mk_user('m1053sales', 'va', 'sales')) r where r.convo = 'r:' || test.id('renter:m1053a')), 0);
create temp table m1053 as select (public.server_msg(test.id('m1053cs'), 'unread') ->> 'n')::int as n;
insert into messages (direction, channel, body, owner_id, status, occurred_at)
  select 'inbound', 'email', 'owner asks', o.id, 'received', app.msg_epoch() + interval '1 second' from owners o limit 1;
select test.eq('badge: kept for 30 seconds (a new message shows at the next count)',
  (public.server_msg(test.id('m1053cs'), 'unread') ->> 'n')::int, (select n from m1053));
select public.server_msg(test.id('m1053cs'), 'read', jsonb_build_object('key', 'r:' || test.id('renter:m1053a')));
select test.eq('badge: reading a conversation counts again at once',
  (public.server_msg(test.id('m1053cs'), 'unread') ->> 'n')::int,
  (select count(*)::int from app.msg_list_rows(test.id('m1053cs')) r where r.unread > 0 and not r.muted));
select test.ok('badge: the read conversation no longer counts',
  (select r.unread = 0 from app.msg_list_rows(test.id('m1053cs')) r where r.convo = 'r:' || test.id('renter:m1053a')));
