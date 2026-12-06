-- 99: REQ-691 (5650): a new contact lead gets an email, a text and a missed call at once. Fixtures start with "lf" and use example.test.
select test.suite('99 REQ-691 lead first touch');
update program_settings set lead_first_touch_enabled = true;

insert into leads (kind, name, email, phone, message) values ('contact', 'lf sam jones', 'lf.sam@example.test', '+16475550691', 'Do you have an SUV?');
create temp table lf1 as select id from leads where email = 'lf.sam@example.test';

select test.eq('the email is queued once, to the lead, in the human template',
  (select count(*) from notification_outbox where entity = 'lead' and entity_id = (select id from lf1) and code = 'lead_welcome' and to_address = 'lf.sam@example.test' and status = 'queued'), 1::bigint);
select test.eq('it greets by first name', (select payload ->> 'first_name' from notification_outbox where dedupe_key = 'lead-welcome:' || (select id from lf1)), 'Lf');
select test.eq('the text is queued once on the lead''s number',
  (select count(*) from phone_outbox where dedupe_key = 'lead-text:' || (select id from lf1) and to_number = '+16475550691' and status = 'queued'), 1::bigint);
select test.ok('the text names CarmaCars, says STOP and holds no number or address',
  (select body ~ 'CarmaCars' and body ~ 'STOP' and body !~ '[0-9]{3}[ -.]?[0-9]{3}' and body !~ '@' from phone_outbox where dedupe_key = 'lead-text:' || (select id from lf1)));
select test.eq('the thread is the lead''s', (select t.lead_id from phone_outbox o join phone_threads t on t.id = o.thread_id where o.dedupe_key = 'lead-text:' || (select id from lf1)), (select id from lf1));
select test.ok('the text and the call are due now, in any hour', (select send_after <= now() from phone_outbox where dedupe_key = 'lead-text:' || (select id from lf1)) and (select due_at <= now() from lead_first_calls where lead_id = (select id from lf1)));
select test.eq('one missed call is queued', (select count(*) from lead_first_calls where lead_id = (select id from lf1) and status = 'queued'), 1::bigint);

-- the job claims the call once, within the production batch
-- calls other files left queued would take the batch of 4 first: set them aside (the production batch is kept)
update lead_first_calls set status = 'skipped' where status = 'queued' and lead_id is distinct from (select id from lf1);
select test.eq('the job gets the call', (select count(*) from jsonb_array_elements(public.server_lead_calls_due(4)) x where x ->> 'to' = '+16475550691'), 1::bigint);
select test.eq('and it is not handed out twice', (select count(*) from jsonb_array_elements(public.server_lead_calls_due(4)) x where x ->> 'to' = '+16475550691'), 0::bigint);
select public.server_lead_call_done(jsonb_build_object('id', (select id from lead_first_calls where lead_id = (select id from lf1)), 'call_sid', 'CAfake'));
select test.eq('the result is kept', (select status || '/' || call_sid from lead_first_calls where lead_id = (select id from lf1)), 'called/CAfake');

-- no email: only the text and the call; no phone: only the email; other kinds and the setting off: nothing
insert into leads (kind, name, phone) values ('contact', 'lf nomail', '+16475550692');
insert into leads (kind, name, email) values ('contact', 'lf nophone', 'lf.nophone@example.test');
insert into leads (kind, name, email, phone) values ('owner_program', 'lf owner', 'lf.owner@example.test', '+16475550693');
insert into leads (kind, name, email, phone) values ('insurer', 'lf insurer', 'lf.insurer@example.test', '+16475550695');
select test.eq('a lead with only a phone gets no email', (select count(*) from notification_outbox where to_address is null and code = 'lead_welcome'), 0::bigint);
select test.eq('a lead with only an email gets no text and no call', (select count(*) from lead_first_calls f join leads l on l.id = f.lead_id where l.email = 'lf.nophone@example.test'), 0::bigint);
select test.eq('an owner program lead gets the email, the text and the call',
  (select count(*) from notification_outbox where to_address = 'lf.owner@example.test') || '/' || (select count(*) from phone_outbox where to_number = '+16475550693') || '/' || (select count(*) from lead_first_calls where to_number = '+16475550693'), '1/1/1');
select test.eq('an insurer lead never hears from CarmaCars',
  (select count(*) from notification_outbox where to_address = 'lf.insurer@example.test') + (select count(*) from phone_outbox where to_number = '+16475550695') + (select count(*) from lead_first_calls where to_number = '+16475550695'), 0::bigint);
update program_settings set lead_first_touch_enabled = false;
insert into leads (kind, name, email, phone) values ('contact', 'lf off', 'lf.off@example.test', '+16475550694');
select test.eq('the setting off: nothing', (select count(*) from notification_outbox where to_address = 'lf.off@example.test') + (select count(*) from lead_first_calls where to_number = '+16475550694'), 0::bigint);
update program_settings set lead_first_touch_enabled = true;

-- a renter's booking request: the text and the call (the email is the existing renter_request_received)
select test.mk_owner('lf_o');
select test.mk_vehicle('lf_car', 'lf_o');
select test.mk_renter('lf_ren');
update renters set mobile = '+16475550696' where id = test.id('renter:lf_ren');
select test.mk_booking('LF-1', 'lf_car', 'lf_ren', '2027-03-01 10:00', '2027-03-03 10:00', 'requested');
insert into booking_events (booking_id, kind, to_status, actor_type) values (test.id('booking:LF-1'), 'requested', 'requested', 'renter');
select test.eq('a booking request gets the text once', (select count(*) from phone_outbox where dedupe_key = 'request-text:' || test.id('booking:LF-1') and to_number = '+16475550696'), 1::bigint);
select test.eq('and the missed call', (select count(*) from lead_first_calls where booking_id = test.id('booking:LF-1') and status = 'queued'), 1::bigint);
select test.mk_booking('LF-2', 'lf_car', 'lf_ren', '2027-04-01 10:00', '2027-04-03 10:00', 'requested');
insert into booking_events (booking_id, kind, to_status, actor_type) values (test.id('booking:LF-2'), 'requested', 'requested', 'staff');
select test.eq('a request typed by staff gets nothing', (select count(*) from phone_outbox where dedupe_key = 'request-text:' || test.id('booking:LF-2')), 0::bigint);

select test.ok('the functions are for the server only',
  not has_function_privilege('authenticated', 'public.server_lead_calls_due(integer)', 'execute') and has_function_privilege('service_role', 'public.server_lead_calls_due(integer)', 'execute'));

-- REQ-250 (5652): no automated text to an international number, one reminder of a kind a booking; a staff reply is left alone
insert into leads (kind, name, email, phone) values ('contact', 'lf abroad', 'lf.abroad@example.test', '+442071838750');
select test.eq('an international lead gets the email but no text and no call',
  (select count(*) from notification_outbox where to_address = 'lf.abroad@example.test') || '/' || (select count(*) from phone_outbox where to_number = '+442071838750') || '/' || (select count(*) from lead_first_calls where to_number = '+442071838750'), '1/0/0');
select test.mk_booking('LF-3', 'lf_car', 'lf_ren', '2027-05-01 10:00', '2027-05-03 10:00', 'confirmed');
insert into phone_outbox (thread_id, to_number, body, kind, sms_kind, booking_id, dedupe_key)
select (app.phone_thread_for(n)).id, n, 'CarmaCars: test', k, sk, test.id('booking:LF-3'), 'lf250:' || n || k || coalesce(sk, '')
  from (values ('+442071838750', 'booking', 'renter_booking_reminder'), ('+442071838750', 'staff', null::text)) v(n, k, sk);
select test.eq('an automated text to a UK number is dropped',
  app.text_drop_reason((select o from phone_outbox o where o.dedupe_key = 'lf250:+442071838750bookingrenter_booking_reminder')),
  'not sent: an international number (automated texts go to Canada and the US only)');
select test.ok('a staff reply to a UK number is not dropped by this rule',
  coalesce(app.text_drop_reason((select o from phone_outbox o where o.dedupe_key = 'lf250:+442071838750staff')), '') not like '%international%');
-- one reminder of a kind a booking
insert into phone_outbox (thread_id, to_number, body, kind, sms_kind, booking_id, status, dedupe_key)
select (app.phone_thread_for('+16475550697')).id, '+16475550697', 'CarmaCars: test', 'booking', 'renter_booking_reminder', test.id('booking:LF-3'), s, 'lf250:two:' || s
  from unnest(array['sent', 'queued']) s;
select test.eq('the second reminder of a kind is dropped',
  app.text_drop_reason((select o from phone_outbox o where o.dedupe_key = 'lf250:two:queued')), 'not sent: one reminder of this kind is enough (one was already sent)');
insert into phone_outbox (thread_id, to_number, body, kind, sms_kind, booking_id, status, dedupe_key)
select (app.phone_thread_for('+16475550697')).id, '+16475550697', 'CarmaCars: test', 'booking', 'renter_return_reminder', test.id('booking:LF-3'), 'queued', 'lf250:three';
select test.ok('a reminder of another kind is not dropped by it',
  coalesce(app.text_drop_reason((select o from phone_outbox o where o.dedupe_key = 'lf250:three')), '') not like '%one reminder%');
update program_settings set lead_first_touch_enabled = false;
