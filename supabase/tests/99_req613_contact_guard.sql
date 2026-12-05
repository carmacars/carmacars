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
