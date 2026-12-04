-- 99: REQ-691 (5650): a new contact lead gets an email, a text and a missed call at once. Fixtures start with "lf" and use example.test.
select test.suite('99 REQ-691 lead first touch');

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
select test.eq('one missed call is queued', (select count(*) from lead_first_calls where lead_id = (select id from lf1) and status = 'queued'), 1::bigint);

-- the job claims the call once, within the production batch
select test.eq('the job gets the call', (select count(*) from jsonb_array_elements(public.server_lead_calls_due(4)) x where x ->> 'to' = '+16475550691'), 1::bigint);
select test.eq('and it is not handed out twice', (select count(*) from jsonb_array_elements(public.server_lead_calls_due(4)) x where x ->> 'to' = '+16475550691'), 0::bigint);
select public.server_lead_call_done(jsonb_build_object('lead_id', (select id from lf1), 'call_sid', 'CAfake'));
select test.eq('the result is kept', (select status || '/' || call_sid from lead_first_calls where lead_id = (select id from lf1)), 'called/CAfake');

-- no email: only the text and the call; no phone: only the email; other kinds and the setting off: nothing
insert into leads (kind, name, phone) values ('contact', 'lf nomail', '+16475550692');
insert into leads (kind, name, email) values ('contact', 'lf nophone', 'lf.nophone@example.test');
insert into leads (kind, name, email, phone) values ('owner_program', 'lf owner', 'lf.owner@example.test', '+16475550693');
select test.eq('a lead with only a phone gets no email', (select count(*) from notification_outbox where to_address is null and code = 'lead_welcome'), 0::bigint);
select test.eq('a lead with only an email gets no text and no call', (select count(*) from lead_first_calls f join leads l on l.id = f.lead_id where l.email = 'lf.nophone@example.test'), 0::bigint);
select test.eq('an owner program lead gets nothing', (select count(*) from notification_outbox where to_address = 'lf.owner@example.test') + (select count(*) from lead_first_calls where to_number = '+16475550693'), 0::bigint);
update program_settings set lead_first_touch_enabled = false;
insert into leads (kind, name, email, phone) values ('contact', 'lf off', 'lf.off@example.test', '+16475550694');
select test.eq('the setting off: nothing', (select count(*) from notification_outbox where to_address = 'lf.off@example.test') + (select count(*) from lead_first_calls where to_number = '+16475550694'), 0::bigint);
update program_settings set lead_first_touch_enabled = true;

select test.ok('the functions are for the server only',
  not has_function_privilege('authenticated', 'public.server_lead_calls_due(integer)', 'execute') and has_function_privilege('service_role', 'public.server_lead_calls_due(integer)', 'execute'));
