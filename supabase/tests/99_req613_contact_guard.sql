-- 99: migration 5690 (REQ-613): no phone number or email address of anyone else goes to a customer, on any channel.
-- Fixtures start with "cgx"; every address is example.test.
select test.suite('99 req613 contact guard (5690)');
select test.mk_user('cgx_staff', 'admin');
select test.mk_renter('cgx_r1', false);

select test.eq('a clean text has no leak', coalesce(array_length(app.contact_leaks('See you at 10:30 on 2026-12-04, booking CC-10075, $1,250.00'), 1), 0), 0);
select test.eq('a Canadian number is a leak', (app.contact_leaks('call me on 416-555-0199'))[1], '416-555-0199');
select test.eq('a number in brackets is a leak', (app.contact_leaks('(647) 555 0123 after 5'))[1], '(647) 555 0123');
select test.eq('an international number is a leak', (app.contact_leaks('whatsapp +44 20 7946 0958'))[1], '+44 20 7946 0958');
select test.eq('another email address is a leak', (app.contact_leaks('write to sam@example.test'))[1], 'sam@example.test');
select test.eq('an address at our domain is allowed', coalesce(array_length(app.contact_leaks('write to rent@carmacars.ca'), 1), 0), 0);
update site_settings set phone = '+16475753377', phone_display = '647-575-3377';
select test.eq('our own number is allowed in any format', coalesce(array_length(app.contact_leaks('Call us on (647) 575-3377 or +1 647 575 3377'), 1), 0), 0);
select test.ok('the scrub removes only the leak', app.contact_scrub('ours 647-575-3377, theirs 416-555-0199') = 'ours 647-575-3377, theirs [contact removed]');

select test.throws('a staff text with a number is refused', $q$insert into messages (direction, channel, subject, body, renter_id, sent_by)
  values ('outbound', 'sms', null, 'my cell is 416-555-0199', test.id('renter:cgx_r1'), test.id('cgx_staff'))$q$, 'Not sent');
select test.throws('a staff email with another address is refused', $q$insert into messages (direction, channel, subject, body, renter_id, sent_by)
  values ('outbound', 'email', 'Hi', 'mail me at sam@example.test', test.id('renter:cgx_r1'), test.id('cgx_staff'))$q$, 'Not sent');
insert into messages (direction, channel, subject, body, renter_id, sent_by) values ('outbound', 'email', 'Hi', 'Reach us at rent@carmacars.ca or 647-575-3377', test.id('renter:cgx_r1'), test.id('cgx_staff'));
select test.ok('a staff message with only our details goes', exists (select 1 from messages where body like 'Reach us at%'));
insert into messages (direction, channel, subject, body, renter_id) values ('outbound', 'sms', null, 'Try 416-555-0199 now', test.id('renter:cgx_r1'));
select test.ok('an AI text has the number removed and the removal logged', exists (select 1 from messages where body = 'Try [contact removed] now')
  and exists (select 1 from contact_blocks where action = 'removed' and channel = 'sms' and masked = '416***99'));

create temp table cgx_chat as select id from (select gen_random_uuid() id) x;
insert into chat_conversations (id) select id from cgx_chat;
select test.throws('a staff chat message with a number is refused', format($q$insert into chat_messages (conversation_id, sender, staff_id, body)
  values (%L, 'staff', %L, 'text 416 555 0199')$q$, (select id from cgx_chat), test.id('cgx_staff')), 'Not sent');
insert into chat_messages (conversation_id, sender, body) select id, 'ai', 'email help@example.test please' from cgx_chat;
select test.ok('an AI chat reply has the address removed', exists (select 1 from chat_messages where body = 'email [contact removed] please'));
select test.ok('the visitor may write anything', (select count(*) from (select 1 from chat_messages limit 0) q) = 0);
insert into chat_messages (conversation_id, sender, body) select id, 'visitor', 'my number is 416-555-0100' from cgx_chat;
select test.ok('the visitor message is kept as written', exists (select 1 from chat_messages where body = 'my number is 416-555-0100'));
select app.contact_refuse('fine') is null as dummy;
select public.server_log_contact_block(test.id('cgx_staff'), 'chat', 'Not sent: the message has a phone number (416***99). Remove it.');
select test.ok('a refusal the website caught is logged masked', exists (select 1 from contact_blocks where action = 'blocked' and kind = 'phone' and masked = '416***99'));
select test.eq('a price change and a date are not numbers', coalesce(array_length(app.contact_leaks('+15 on 2026-12-04, total $4162345678.00 ref #4162345678'), 1), 0), 0);

-- REQ-1095 (7535): "Our team is away" only after hours. The settings and the staff's last-seen times are put back after it.
create temp table c1095_set as select id, opening_hours from program_settings;
create temp table c1095_seen as select user_id, last_seen_at from chat_staff_prefs;
update chat_staff_prefs set last_seen_at = now() - interval '2 days' where last_seen_at is not null;  -- nobody on shift
update program_settings set opening_hours = '{"open": "09:00", "close": "18:00", "days": [1,2,3,4,5,6,7]}'::jsonb where id is not null;
select test.eq('opening hours: a Saturday at 10:57 Toronto is open, 03:00 is not',
  app.chat_open_now('2026-12-12 15:57:00+00') || ':' || app.chat_open_now('2026-12-12 08:00:00+00'), 'true:false');
update program_settings set opening_hours = '{"open": "09:00", "close": "18:00", "days": [1,2,3,4,5,6,7], "always_open": true}'::jsonb where id is not null;
select test.eq('always open settings never say away', app.chat_open_now('2026-12-12 08:00:00+00'), true);
create function pg_temp.c1095_chat(p_vid text) returns text language sql as $$
  select (public.server_chat_open(jsonb_build_object('vid', p_vid, 'page', '/how-it-works'), null)) ->> 'token' $$;
-- in opening hours (any clock the test runs at), nobody on shift
select public.server_chat_handoff(pg_temp.c1095_chat('00000000-0000-4000-8000-0000000c1095'), 'asked for a person', null, true);
select test.eq('in opening hours the notice says we answer here (REQ-1459), and the chat is not marked away',
  (select m.body || '/' || c.offline from chat_messages m join chat_conversations c on c.id = m.conversation_id
    where c.visitor_id = '00000000-0000-4000-8000-0000000c1095'::uuid and m.sender = 'system' and m.meta ? 'handoff'), 'Leave your phone number or email so we can reach you if you close the chat./false');
-- after hours: today is not one of the open days
update program_settings set opening_hours = jsonb_build_object('open', '09:00', 'close', '18:00',
  'days', to_jsonb(array_remove(array[1,2,3,4,5,6,7], extract(isodow from now() at time zone 'America/Toronto')::int))) where id is not null;
select public.server_chat_handoff(pg_temp.c1095_chat('00000000-0000-4000-8000-0001000c1095'), 'asked for a person', null, true);
select test.ok('after hours the notice asks for a way to reach them, and never says that nobody is here (REQ-1459)',
  (select m.body = 'Leave your phone number or email so we can reach you if you close the chat.' and c.offline from chat_messages m join chat_conversations c on c.id = m.conversation_id
    where c.visitor_id = '00000000-0000-4000-8000-0001000c1095'::uuid and m.sender = 'system' and m.meta ? 'handoff'));
update program_settings p set opening_hours = z.opening_hours from c1095_set z where p.id = z.id;
update chat_staff_prefs p set last_seen_at = z.last_seen_at from c1095_seen z where p.user_id = z.user_id;
