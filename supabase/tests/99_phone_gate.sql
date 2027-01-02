-- 99: the phone number box (0280): the light defaults, the number given (transactional contact, CASL marketing consent
-- only when ticked), the capture and lead staff see, the code by text with its limits, the counts and the report, the
-- one-press switches, and what anonymous callers may not do. Fixtures start with "pg".
select test.suite('99 phone number box');
select test.mk_user('pg_admin', 'admin');
select test.mk_user('pg_cs', 'va', 'cs');
update site_settings set phone = coalesce(phone, '+14165550100');
delete from app.rate_limit_hits where key like 'phone-gate%';
create table test.pg (k text primary key, v jsonb);
create function test.pgv(p text) returns jsonb language sql stable as $$ select v from test.pg where k = p $$;
create function test.pg_do(p_key text, p_fn text, p jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  execute format('select public.%I($1)', p_fn) into v using p;
  insert into test.pg values (p_key, v) on conflict (k) do update set v = excluded.v; return v;
end $$;

-- ================================================================ 1. the defaults, light
select test.eq('defaults: photos on after 4, full availability on, request off, code off, skip off',
  (select r ->> 'gallery' || '/' || (r ->> 'free_photos') || '/' || (r ->> 'dates') || '/' || (r ->> 'request') || '/' || (r ->> 'verify') || '/' || (r ->> 'allow_unverified')
     from (select app.phone_gate_rules() r) x), 'true/4/true/false/false/false');
select test.eq('the cost caps: 3 codes a number, 10 a network address, 200 the site, a day',
  (select phone_gate_texts_per_number_day || '/' || phone_gate_texts_per_ip_day || '/' || phone_gate_texts_per_day from (select (app.settings()).*) s), '3/10/200');
select test.ok('site_facts carries the box (the pages need no other call), still with the earlier facts',
  (public.site_facts() -> 'phone_gate' ->> 'gallery') = 'true' and public.site_facts() ? 'non_refundable_min_days' and public.site_facts() ? 'max_rental_days');
set role anon;
select test.ok('anyone may read site_facts (no personal data in the box rules)', (public.site_facts() -> 'phone_gate') ? 'dates');
select test.throws('anonymous callers cannot save a number straight to the database',
  $$select public.server_phone_gate_save('{"visitor_id": "0f8fad5b-d9cb-469f-a165-70867728950e", "phone": "6475550111", "gate": "dates"}')$$, 'permission denied');
select test.throws('nor read the contacts', $$select count(*) from phone_gate_contacts$$, 'permission denied');
reset role;

-- ================================================================ 2. a number given (no code: the default)
select test.pg_do('a1', 'server_phone_gate_save', jsonb_build_object('visitor_id', test.id('pg-vis-a'), 'phone', '(647) 555-0181', 'gate', 'dates', 'page', '/cars/x', 'ip_key', 'k1'));
select test.eq('saved: E.164, Canada, not verified (the code is off)', (test.pgv('a1') ->> 'ok') || '/' || (test.pgv('a1') ->> 'phone') || '/' || (test.pgv('a1') ->> 'country') || '/' || (test.pgv('a1') ->> 'verified'),
  'true/+16475550181/CA/false');
select test.eq('the transactional contact: consent source phone gate, no marketing without the tick',
  (select consent_source || '/' || transactional || '/' || marketing_opt_in || '/' || coalesce(marketing_text, 'none') || '/' || gate from phone_gate_contacts where visitor_id = test.id('pg-vis-a')),
  'phone_gate/true/false/none/dates');
select test.eq('the capture staff see (Live visitors, Renter leads): the phone number box, done at once (no follow-up To do)',
  (select form || '/' || phone || '/' || (done_at is not null) || '/' || state || '/' || app.capture_form_label(form) from contact_captures where visitor_id = test.id('pg-vis-a')),
  'phone_gate/+16475550181/true/phone_only/phone number box');
select test.eq('its lead: an unfinished form lead with the number, no marketing consent',
  (select l.source || '/' || l.phone || '/' || l.consent_marketing || '/' || (l.payload ->> 'form') from leads l join contact_captures c on c.lead_id = l.id where c.visitor_id = test.id('pg-vis-a')),
  'unfinished_form/+16475550181/false/phone_gate');
select test.eq('Live visitors show it for the visitor', app.capture_for_visitor(test.id('pg-vis-a')) ->> 'phone' || '/' || (app.capture_for_visitor(test.id('pg-vis-a')) ->> 'form'), '+16475550181/phone number box');
select test.ok('the network address is never kept', not exists (select 1 from information_schema.columns where table_name = 'phone_gate_contacts' and column_name ~ 'ip'));

-- the same device ticks "Also text me deals" the next time: consent with the words and the time; unticking never withdraws
select test.pg_do('a2', 'server_phone_gate_save', jsonb_build_object('visitor_id', test.id('pg-vis-a'), 'phone', '6475550181', 'gate', 'gallery', 'marketing', true,
  'marketing_text', 'Also text me deals from CarmaCars. Reply STOP to any text to stop them.'));
select test.eq('ticked: marketing consent with the words and the time, on the contact and the lead',
  (select g.marketing_opt_in || '/' || (g.marketing_at is not null) || '/' || left(g.marketing_text, 18) || '/' || l.consent_marketing || '/' || (l.consent_at is not null)
     from phone_gate_contacts g join leads l on l.id = g.lead_id where g.visitor_id = test.id('pg-vis-a')), 'true/true/Also text me deals/true/true');
select test.pg_do('a3', 'server_phone_gate_save', jsonb_build_object('visitor_id', test.id('pg-vis-a'), 'phone', '6475550181', 'gate', 'dates', 'marketing', false));
select test.eq('one row per device and number; an unticked box later keeps the consent',
  (select count(*) || '/' || bool_and(marketing_opt_in) from phone_gate_contacts where visitor_id = test.id('pg-vis-a')), '1/true');
select test.eq('one capture and one lead for the device', (select count(*) || '/' || count(distinct lead_id) from contact_captures where visitor_id = test.id('pg-vis-a') and form = 'phone_gate'), '1/1');
select test.throws('marketing consent needs the words shown', $$select public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-q'), 'phone', '6475550182', 'gate', 'dates', 'marketing', true))$$, 'words');

select test.eq('a US number is a valid number', test.pg_do('us', 'server_phone_gate_save', jsonb_build_object('visitor_id', test.id('pg-vis-u'), 'phone', '212 555 0199', 'gate', 'gallery')) ->> 'country', 'US');
select test.eq('not a number', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-x'), 'phone', '647 555', 'gate', 'dates')) ->> 'reason', 'invalid');
select test.eq('outside Canada and the US', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-x'), 'phone', '+44 20 7946 0958', 'gate', 'dates')) ->> 'reason', 'country');
select test.eq('a Caribbean +1 number is refused too', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-x'), 'phone', '876 555 1234', 'gate', 'dates')) ->> 'reason', 'country');
select test.eq('no visitor id: refused', public.server_phone_gate_save(jsonb_build_object('phone', '6475550183', 'gate', 'dates')) ->> 'reason', 'visitor');
do $$ begin for i in 1..20 loop perform public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-r'), 'phone', '6475550184', 'gate', 'dates')); end loop; end $$;
select test.eq('saves are rate limited per device (20 an hour)', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-r'), 'phone', '6475550184', 'gate', 'dates')) ->> 'reason', 'rate_limited');

-- ================================================================ 3. the code by text (the setting on)
update program_settings set phone_gate_verify = true;
select test.eq('code on: a number without its code is refused', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates')) ->> 'reason', 'code_needed');
select test.eq('code on: "Use without verifying" only when an Admin allows it',
  public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'unverified', true)) ->> 'reason', 'code_needed');
select test.pg_do('c1', 'server_phone_gate_code', jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'ip_key', 'k2', 'code_hash', encode(sha256(convert_to('pg-code-1', 'UTF8')), 'hex')));
select test.eq('a code: allowed, from the CarmaCars number, logged (never the code)', (test.pgv('c1') ->> 'ok') || '/' || (test.pgv('c1') ->> 'from' is not null)
  || '/' || (select status || '/' || purpose from app.auth_sms_log where id = (test.pgv('c1') ->> 'log_id')::uuid), 'true/true/sending/phone_gate');
select test.ok('only the hash of the code is kept', (select code_hash = encode(sha256(convert_to('pg-code-1', 'UTF8')), 'hex') from app.phone_gate_codes where phone = '+16475550185' order by id desc limit 1));
select test.eq('a wrong code', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('wrong', 'UTF8')), 'hex'))) ->> 'reason', 'code');
select test.eq('the right code: verified', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('pg-code-1', 'UTF8')), 'hex'))) ->> 'verified', 'true');
select test.ok('the contact is verified', (select verified_at is not null from phone_gate_contacts where visitor_id = test.id('pg-vis-c')));
select test.eq('a code works once', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('pg-code-1', 'UTF8')), 'hex'))) ->> 'reason', 'code');
select test.eq('another device cannot use this device''s code', (select public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('pg-code-2', 'UTF8')), 'hex'))) ->> 'ok')
  || '/' || (public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-d'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('pg-code-2', 'UTF8')), 'hex'))) ->> 'reason'), 'true/code');
-- five wrong tries end the code
do $$ begin for i in 1..5 loop perform public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('bad' || i, 'UTF8')), 'hex'))); end loop; end $$;
select test.eq('after 5 wrong tries even the right code fails', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('pg-code-2', 'UTF8')), 'hex'))) ->> 'reason', 'code');
select test.eq('the number''s limit: 3 codes a day, the 4th refused',
  (public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('pg-code-3', 'UTF8')), 'hex'))) ->> 'ok') || '/'
  || (public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550185', 'gate', 'dates', 'code_hash', encode(sha256(convert_to('pg-code-4', 'UTF8')), 'hex'))) ->> 'reason'), 'true/rate_limited');
select test.eq('the refused code is logged', (select count(*) from app.auth_sms_log where phone = '+16475550185' and status = 'refused' and reason = 'rate_limited' and purpose = 'phone_gate'), 1::bigint);
update program_settings set phone_gate_texts_per_ip_day = 2;
select test.eq('the network address limit (a day)', (public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-e'), 'phone', '6475550186', 'ip_key', 'k3', 'code_hash', encode(sha256(convert_to('e1', 'UTF8')), 'hex'))) ->> 'ok') || '/'
  || (public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-e'), 'phone', '6475550187', 'ip_key', 'k3', 'code_hash', encode(sha256(convert_to('e2', 'UTF8')), 'hex'))) ->> 'ok') || '/'
  || (public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-e'), 'phone', '6475550188', 'ip_key', 'k3', 'code_hash', encode(sha256(convert_to('e3', 'UTF8')), 'hex'))) ->> 'reason'), 'true/true/rate_limited');
update program_settings set phone_gate_texts_per_day = (select hits from app.rate_limit_hits where key = 'phone-gate-site' order by window_start desc limit 1);
select test.eq('the site''s daily cap (the cost cap)', public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-f'), 'phone', '6475550189', 'code_hash', encode(sha256(convert_to('f1', 'UTF8')), 'hex'))) ->> 'reason', 'rate_limited');
update program_settings set phone_gate_texts_per_day = 200, phone_gate_texts_per_ip_day = 10;
select test.eq('a US number before US texting is on: no code goes, the number is enough',
  (public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-g'), 'phone', '212 555 0142', 'code_hash', encode(sha256(convert_to('g1', 'UTF8')), 'hex'))) ->> 'reason') || '/'
  || (public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-g'), 'phone', '212 555 0142', 'gate', 'gallery')) ->> 'ok'), 'no_us_texts/true');
update program_settings set phone_gate_allow_unverified = true;
select test.eq('"Use without verifying" allowed: saved unverified', public.server_phone_gate_save(jsonb_build_object('visitor_id', test.id('pg-vis-h'), 'phone', '6475550190', 'gate', 'dates', 'unverified', true)) ->> 'verified', 'false');
update program_settings set phone_gate_verify = false, phone_gate_allow_unverified = false;
select test.eq('code off: asking for a code is refused (nothing texted)', public.server_phone_gate_code(jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550191', 'code_hash', encode(sha256(convert_to('x', 'UTF8')), 'hex'))) ->> 'reason', 'off');

-- ================================================================ 4. counting, the report, the switches
select public.server_phone_gate_event(jsonb_build_object('visitor_id', test.id('pg-vis-s'), 'gate', 'gallery', 'event', 'shown'));
select public.server_phone_gate_event(jsonb_build_object('visitor_id', test.id('pg-vis-s'), 'gate', 'gallery', 'event', 'closed'));
select public.server_phone_gate_event(jsonb_build_object('visitor_id', test.id('pg-vis-t'), 'gate', 'dates', 'event', 'shown'));
select test.eq('not a box or an event: ignored', public.server_phone_gate_event('{"gate": "x", "event": "shown"}') ->> 'ok', 'false');
select test.ok('counted per day: shown, closed, given (no personal data in the table)',
  (select shown = 1 and closed = 1 and given >= 2 from phone_gate_daily where day = app.today() and gate = 'gallery')
  and not exists (select 1 from information_schema.columns where table_name = 'phone_gate_daily' and column_name in ('visitor_id', 'phone')));
select test.eq('requests: from a visitor who saw the box, and from one who did not',
  (public.server_phone_gate_request(jsonb_build_object('visitor_id', test.id('pg-vis-s'))) ->> 'gated') || '/'
  || (public.server_phone_gate_request(jsonb_build_object('visitor_id', test.id('pg-vis-new'))) ->> 'gated'), 'true/false');
select test.eq('the day''s requests and those from visitors who saw a box', (select requests || '/' || requests_gated from phone_gate_daily where day = app.today() and gate = 'all'), '2/1');
create temp table pg_rep as select app.door(test.id('pg_admin'), 'aal2', 'admin_read', 'phone_gate_report', '{"days": 30}') as j;
select test.eq('the report: 30 days, today''s counts, first shown today, the rules',
  (select jsonb_array_length(j -> 'days') || '/' || (j -> 'days' -> 0 ->> 'shown') || '/' || (j -> 'days' -> 0 ->> 'requests_gated') || '/' || (j ->> 'first_shown' = app.today()::text) || '/' || (j -> 'rules' ->> 'dates') from pg_rep),
  '30/2/1/true/true');
select test.ok('the report counts the marketing ticks', (select (j ->> 'marketing_opt_ins')::int >= 1 from pg_rep));
select test.throws('the report is for Admins', $$select app.door(test.id('pg_cs'), 'aal2', 'admin_read', 'phone_gate_report', '{}')$$, 'for Admins');
select test.eq('one press turns a box off (a settings row from today)', app.door(test.id('pg_admin'), 'aal2', 'admin_do', 'phone_gate_switch', '{"gate": "gallery", "on": false}') ->> 'gallery', 'false');
select test.eq('and the pages see it', public.site_facts() -> 'phone_gate' ->> 'gallery', 'false');
select test.eq('and back on', app.door(test.id('pg_admin'), 'aal2', 'admin_do', 'phone_gate_switch', '{"gate": "gallery", "on": true}') ->> 'gallery', 'true');
select test.throws('switches are for Admins', $$select app.door(test.id('pg_cs'), 'aal2', 'admin_do', 'phone_gate_switch', '{"gate": "dates", "on": false}')$$, 'for Admins');
select test.throws('a box that does not exist', $$select app.door(test.id('pg_admin'), 'aal2', 'admin_do', 'phone_gate_switch', '{"gate": "nope", "on": false}')$$, 'which box');
select test.ok('earlier doors still answer (the chain)', (app.door(test.id('pg_admin'), 'aal2', 'admin_read', 'quo_contacts_status', '{}') ? 'enabled'));

-- ================================================================ 6. REQ-1104 (6699): one confirmation text and email a day to whoever leaves a contact
update program_settings set contact_confirm_enabled = true;
delete from contact_confirmations;
select test.pg_do('c1', 'server_phone_gate_save', jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '(647) 555-0192', 'gate', 'dates', 'page', '/cars/x', 'ip_key', 'k9'));
select test.eq('a number left in the box: one text, about the car, with STOP, no number or address in it',
  (select count(*) || '/' || bool_and(body like '%looking at one of our cars%' and length(body) <= 160 and body like '%Reply STOP%' and body !~ '[0-9]{3}[ -.]?[0-9]{4}' and body !~ '@') from phone_outbox where to_number = '+16475550192' and sms_kind = 'contact_confirm'),
  '1/true');
select test.pg_do('c2', 'server_phone_gate_save', jsonb_build_object('visitor_id', test.id('pg-vis-c'), 'phone', '6475550192', 'gate', 'gallery', 'page', '/cars', 'ip_key', 'k9'));
select test.eq('the same number again the same day, another box: still one text', (select count(*)::text from phone_outbox where to_number = '+16475550192' and sms_kind = 'contact_confirm'), '1');
select test.eq('and one line in the day registry', (select count(*)::text from contact_confirmations where channel = 'text' and contact = '+16475550192'), '1');
insert into contact_captures (visitor_id, form, email, name, page) values (test.id('pg-vis-d'), 'contact', 'pg_conf@example.test', 'Sam Doe', '/contact');
select test.eq('an email typed in a form: one email, first name, what they did, a stop link',
  (select count(*) || '/' || max(payload ->> 'first_name') || '/' || max(payload ->> 'what') || '/' || bool_and(unsubscribe_token is not null and payload ->> 'stop_url' like '%token=%') from notification_outbox where code = 'contact_confirm' and to_address = 'pg_conf@example.test'),
  '1/Sam/your message/true');
insert into contact_captures (visitor_id, form, email) values (test.id('pg-vis-d'), 'chat', 'pg_conf@example.test');
select test.eq('the same address in the chat: still one email', (select count(*)::text from notification_outbox where code = 'contact_confirm' and to_address = 'pg_conf@example.test'), '1');
insert into contact_captures (visitor_id, form, email) values (test.id('pg-vis-e'), 'contact', 'pg_cs@example.test'), (test.id('pg-vis-e'), 'chat', 'verify-pg@carmacars.ca'), (test.id('pg-vis-e'), 'signup', 'pg_signup@example.test'), (test.id('pg-vis-e'), 'owner_application', 'pg_ownapp@example.test');
select test.eq('nothing to staff, a test account, the sign-up form or the owner application', (select count(*)::text from notification_outbox where code = 'contact_confirm' and to_address in ('pg_cs@example.test', 'verify-pg@carmacars.ca', 'pg_signup@example.test', 'pg_ownapp@example.test')), '0');
insert into email_suppressions (email, scope, reason) values ('pg_unsub@example.test', 'marketing', 'unsubscribe');
insert into contact_captures (visitor_id, form, email) values (test.id('pg-vis-f'), 'contact', 'pg_unsub@example.test');
select test.eq('nothing to an address that unsubscribed', (select count(*)::text from notification_outbox where code = 'contact_confirm' and to_address = 'pg_unsub@example.test'), '0');
select app.phone_thread_for('+16475550193');
update phone_threads set opted_out_at = now() where number = '+16475550193';
select test.eq('nothing to a number that texted STOP', app.contact_confirm('Al', null, '+16475550193', 'test', 'x')::text, '{}');
select test.eq('nothing to a number outside Canada and the US', app.contact_confirm('Al', null, '+442071234567', 'test', 'x')::text, '{}');
insert into leads (kind, name, email, source, status) values ('buyer', 'Bo Lee', 'pg_buyer@example.test', 'web', 'new');
select test.eq('a car search form sent on the site: its own words', (select payload ->> 'what' from notification_outbox where code = 'contact_confirm' and to_address = 'pg_buyer@example.test'), 'your car search request');
update program_settings set contact_confirm_enabled = false;
insert into contact_captures (visitor_id, form, email) values (test.id('pg-vis-g'), 'contact', 'pg_off@example.test');
select test.eq('Program settings switch it off', (select count(*)::text from notification_outbox where code = 'contact_confirm' and to_address = 'pg_off@example.test'), '0');

-- ================================================================ 7. REQ-1145 (6780): every text, email and Meta message gets the instant reply once a day, and the watch
update program_settings set contact_confirm_enabled = true, auto_reply_messenger = true;
select test.pg_do('a1', 'server_inbound_ack', '{"channel": "sms", "sender": "(647) 555-0194", "body": "Do you have a minivan for Dec 23?"}');
select test.eq('a text: the instant "we got it" text, the answer may follow',
  (test.pgv('a1') ->> 'sent') || '/' || (test.pgv('a1') ->> 'answer') || '/' || (select count(*) || '/' || bool_and(body like '%Thanks for your message%' and body !~ '@') from phone_outbox where to_number = '+16475550194' and sms_kind = 'contact_confirm'),
  'true/true/1/true');
select test.eq('a second text the same day: no second "we got it"', app.inbound_ack('{"channel": "sms", "sender": "+16475550194", "body": "Hello?"}') ->> 'sent', 'false');
select app.phone_thread_for('+16475550195');
insert into phone_activity (thread_id, kind, direction, body, started_at) select id, 'text', 'out', 'Hey! Thanks for messaging', now() - interval '12 minutes' from phone_threads where number = '+16475550195';
select test.eq('Quo or a person texted them in the last day (REQ-1464): ours is not sent, the answer still may be',
  (select (r ->> 'sent') || '/' || (r ->> 'answer') from (select app.inbound_ack('{"channel": "sms", "sender": "+16475550195", "body": "What cars do you have?"}') r) x), 'false/true');
select test.eq('a code text gets nothing (REQ-814)', app.inbound_ack('{"channel": "sms", "sender": "+16475550196", "body": "482913"}')::text, '{"why": "staff, owner, opted out or a machine", "sent": false, "answer": false}');
select test.eq('an Interac notice to rent@ gets nothing', app.inbound_ack('{"channel": "email", "sender": "notify@payments.interac.ca", "body": "INTERAC e-Transfer"}') ->> 'why', 'a machine sender');
select test.pg_do('a2', 'server_inbound_ack', '{"channel": "email", "sender": "PG_Mail@Pg-Partner.test", "name": "Mary Hawk", "body": "A partnership"}');
select test.eq('an email to contact@: the confirmation email, "your email"',
  (test.pgv('a2') ->> 'sent') || '/' || (select max(payload ->> 'what') || '/' || max(payload ->> 'first_name') from notification_outbox where code = 'contact_confirm' and to_address = 'pg_mail@pg-partner.test'),
  'true/your email/Mary');
select test.eq('Messenger: the fixed line comes back once a day, with no phone number or address',
  (select (r ->> 'sent') || '/' || ((r ->> 'text') !~ '@' and (r ->> 'text') !~ '[0-9]{3}[ -.]?[0-9]{4}')::text from (select app.inbound_ack('{"channel": "messenger", "sender": "psid-pg-1", "body": "hi do you rent vans"}') r) x)
  || '/' || (app.inbound_ack('{"channel": "messenger", "sender": "psid-pg-1", "body": "hello?"}') ->> 'sent'), 'true/true/false');
select test.eq('WhatsApp stays off until its number id is set', app.inbound_ack('{"channel": "whatsapp", "sender": "16475550198", "body": "hi"}') ->> 'why', 'off');
-- the watch: a text nobody answered, a chat with no answer; read 20 minutes on so nothing waits on the clock
select app.phone_thread_for('+16475550197');
insert into phone_activity (thread_id, kind, direction, body, started_at) select id, 'text', 'in', 'I want a 7 seater on the 23rd', now() from phone_threads where number = '+16475550197';
insert into chat_conversations (id, visitor_id, email) values (test.id('pg-chat-w'), test.id('pg-vis-w'), 'pg_chatw@example.test');
insert into chat_messages (conversation_id, sender, body, at) values (test.id('pg-chat-w'), 'visitor', 'Luxury?', now());
select test.eq('unanswered after 10 minutes: the text and the chat are listed',
  (select string_agg(channel, ',' order by channel) from app.lead_unanswered(now() + interval '20 minutes') where contact in ('+16475550197', 'pg_chatw@example.test')), 'chat,text');
select test.eq('not before 10 minutes', (select count(*)::text from app.lead_unanswered(now() + interval '5 minutes') where contact in ('+16475550197', 'pg_chatw@example.test')), '0');
select app.job_lead_reply_watch(now() + interval '20 minutes');
select test.eq('the watch raises the urgent alert for each', (select count(distinct e.entity_id)::text from app_events e
   where e.payload ->> 'rule' = 'lead_unanswered' and e.code = 'staff_alert_urgent' and e.entity_id in (test.id('pg-chat-w'), (select id from phone_threads where number = '+16475550197'))), '2');
insert into chat_messages (conversation_id, sender, body, at) values (test.id('pg-chat-w'), 'ai', 'We have luxury cars.', now() + interval '1 minute');
insert into phone_activity (thread_id, kind, direction, body, started_at) select id, 'text', 'out', 'Hi, it''s CarmaCars', now() + interval '1 minute' from phone_threads where number = '+16475550197';
select test.eq('any reply (automatic or a person) takes them off the list', (select count(*)::text from app.lead_unanswered(now() + interval '20 minutes') where contact in ('+16475550197', 'pg_chatw@example.test')), '0');
select test.eq('a short back-and-forth: five automatic answers a day per sender', (select auto_reply_per_sender_day::text from program_settings limit 1), '5');
-- 7425 (LC-1841): while a chat waits for a person, the site's own answer is kept and the chat goes on waiting; a chat a member of staff took is theirs
update chat_conversations set token = repeat('7', 64), status = 'waiting', escalated = true, assigned_to = null where id = test.id('pg-chat-w');
select test.eq('a waiting chat may get a known answer', app.server_chat_visitor_message(repeat('7', 64), 'Can I use a debit card?') ->> 'facts_only', 'true');
select app.server_chat_ai_reply(repeat('7', 64), '{"body": "a model reply"}');
select app.server_chat_ai_reply(repeat('7', 64), '{"body": "By card or e-Transfer.", "facts_only": true}');
select test.eq('only the known answer is kept, and the chat still waits', (select string_agg(m.body, '|') || ' ' || min(c.status::text) from chat_messages m join chat_conversations c on c.id = m.conversation_id
   where c.id = test.id('pg-chat-w') and m.sender = 'ai' and m.body <> 'We have luxury cars.'), 'By card or e-Transfer. waiting');
-- 7605 (REQ-1316): "call me" in a chat that already waits: an urgent To do for Sales with the number, once
select app.server_chat_callback(repeat('7', 64), false);
select test.eq('a number alone is no callback', (select count(*)::text from tasks where dedupe_key = 'chat-callback:' || test.id('pg-chat-w')), '0');
select test.eq('asked with no number yet: noted, nothing to dial', app.server_chat_callback(repeat('7', 64)) ->> 'phone', 'false');
update chat_conversations set phone = '+16475550188' where id = test.id('pg-chat-w');
select app.server_chat_callback(repeat('7', 64), false), app.server_chat_callback(repeat('7', 64));
select test.eq('the number arrives: one urgent Sales To do with it, due in 10 minutes, and one alert',
  (select string_agg(concat_ws('/', t.queue, t.priority, t.detail like '%+16475550188%', t.due_at <= now() + interval '10 minutes',
     (select count(*) from app_events e where e.code = 'staff_chat_waiting' and e.entity_id = t.related_id and e.dedupe_key like '%:callback:%')), ',')
     from tasks t where t.dedupe_key = 'chat-callback:' || test.id('pg-chat-w')), 'sales/urgent/t/t/1');
select app.server_chat_callback(repeat('7', 64)), app.server_chat_callback(repeat('7', 64));
select test.eq('one number raises 3 a day at most', app.server_chat_callback(repeat('7', 64)) ->> 'raised', 'false');
select test.eq('only the server may raise it', has_function_privilege('anon', 'public.server_chat_callback(text, boolean, text)', 'execute')::text, 'false');
update chat_conversations set status = 'human', assigned_to = (select user_id from user_roles where role = 'admin' limit 1) where id = test.id('pg-chat-w');
select app.server_chat_ai_reply(repeat('7', 64), '{"body": "Not kept.", "facts_only": true}');
select test.ok('a chat a person took gets no automatic answer', not exists (select 1 from chat_messages where conversation_id = test.id('pg-chat-w') and body = 'Not kept.'));
insert into chat_messages (conversation_id, sender, body, at, meta) values (test.id('pg-chat-w'), 'visitor', 'Can I get the van tomorrow?', now() + interval '2 minutes', '{}'),
  (test.id('pg-chat-w'), 'ai', 'By card or e-Transfer.', now() + interval '3 minutes', '{"waiting": true}'), (test.id('pg-chat-w'), 'visitor', 'ok thanks', now() + interval '4 minutes', '{}'),
  (test.id('pg-chat-w'), 'ai', 'By card or e-Transfer.', now() + interval '5 minutes', '{"waiting": true}');
select test.ok('the automatic words do not take the chat off the person''s list', (select app.chat_needs_reply(c) from chat_conversations c where c.id = test.id('pg-chat-w')));
select test.eq('and "ok thanks" does not hide the question before it', (select body from app.lead_unanswered(now() + interval '20 minutes') where entity_id = test.id('pg-chat-w')), 'Can I get the van tomorrow?');
select test.eq('a closing word is not a lead waiting', (select string_agg(app.message_is_closing(b)::text, ',' order by n) from (values (1, 'Ok'), (2, 'Okay thanks!'), (3, 'ok is it free?'), (4, 'Luxury?')) v(n, b)), 'true,true,false,false');

-- REQ-1429 (7800): car cards in the live chat. What a visitor likes or turns down is kept and read back; Sales sees it.
select test.mk_user('ccd_admin', 'admin');
select test.mk_owner('ccd_owner');
select test.mk_vehicle('ccd_car', 'ccd_owner');
insert into vehicle_listings (vehicle_id, slug, status) values (test.id('vehicle:ccd_car'), 'ccd-test-car', 'published') on conflict do nothing;
update vehicle_listings set status = 'published' where vehicle_id = test.id('vehicle:ccd_car');
create temp table ccd as select public.server_chat_open('{"vid": "00000000-0000-4000-8000-000000001425", "page": "/cars"}'::jsonb, null) ->> 'token' as token;
create temp table ccd_slug as select slug from vehicle_listings where vehicle_id = test.id('vehicle:ccd_car');
select test.eq('a liked car is kept with the chat''s visitor',
  (select (public.server_chat_taste(token, (select slug from ccd_slug), true) -> 'liked' ->> 0) from ccd), (select slug from ccd_slug));
select test.eq('turned down takes its place',
  (select jsonb_array_length(r -> 'liked') || '/' || jsonb_array_length(r -> 'passed') from (select public.server_chat_taste(token, (select slug from ccd_slug), false) r from ccd) q), '0/1');
select test.eq('a car the site does not have is not kept',
  (select jsonb_array_length(public.server_chat_taste(token, 'ccd-no-such-car', true) -> 'liked')::text from ccd), '0');
select test.eq('the car type and dates asked for are kept',
  (select public.server_chat_picks(token, '{"class": "suv", "from": "2027-01-04", "to": "2027-01-06"}') -> 'wants' ->> 'class' from ccd), 'suv');
select public.server_chat_ai_reply((select token from ccd), '{"body": "Here is one.", "meta": {"ui": {"cars": [{"slug": "ccd-test-car"}]}, "cents": [100]}}');
select test.eq('the visitor''s read carries the cards and nothing else of the message''s data',
  (select (m -> 'ui' -> 'cars' -> 0 ->> 'slug') || '/' || (m ? 'meta') from jsonb_array_elements((select public.chat_poll(token) from ccd) -> 'messages') m where m ->> 'body' = 'Here is one.'), 'ccd-test-car/false');
select test.eq('staff read the picks beside the chat',
  app.chat_thread(test.id('ccd_admin'), jsonb_build_object('id', (select id from chat_conversations where token = (select token from ccd)))) -> 'picks' -> 'wants' ->> 'from', '2027-01-04');
select test.eq('taken back, it is gone', (select jsonb_array_length(public.server_chat_taste(token, (select slug from ccd_slug), null) -> 'passed')::text from ccd), '0');
select test.ok('a visitor cannot call these directly', not has_function_privilege('anon', 'public.server_chat_taste(text, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_renter_picks(uuid)', 'execute') and not has_table_privilege('anon', 'public.car_tastes', 'select'));

-- ================================================================ 8. REQ-1469 (7869, 7870): fewer repeats. The confirmation of something typed waits 15
-- minutes and is dropped when another message arrives first; one signature check a booking; "job not acknowledged" ends with the report.
delete from contact_confirmations;
update program_settings set contact_confirm_enabled = true;

select app.contact_confirm('Rp', 'rp_a@example.test', '+16475550161', 'test', 'your request');
select test.eq('typed on the site: email and text wait 15 minutes',
  (select count(*)::text from (select send_after from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test'
    union all select send_after from phone_outbox where sms_kind = 'contact_confirm' and to_number = '+16475550161') x where send_after > now() + interval '14 minutes'), '2');
select app.contact_confirm('Rp', 'rp_b@example.test', null, 'inbound:email', 'your message');
select test.ok('a message they sent us is answered at once',
  (select send_after <= now() from notification_outbox where code = 'contact_confirm' and to_address = 'rp_b@example.test'));

insert into notification_outbox (code, category, priority, audience, dedupe_key, to_address, status, send_after)
select (select code from notification_catalogue where code <> 'contact_confirm' order by code limit 1), category, priority, audience, 'rp-later', to_address, 'queued', now() + interval '3 days'
  from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test';
select test.eq('a message due days later drops nothing',
  (select status from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test'), 'queued');
insert into notification_outbox (code, category, priority, audience, dedupe_key, to_address, status, send_after)
select (select code from notification_catalogue where code <> 'contact_confirm' order by code limit 1), category, priority, audience, 'rp-now', to_address, 'queued', now()
  from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test';
select test.eq('another email reaches them first: the waiting email is dropped, the text still waits',
  (select status from notification_outbox where code = 'contact_confirm' and to_address = 'rp_a@example.test') || '/' ||
  (select status from phone_outbox where sms_kind = 'contact_confirm' and to_number = '+16475550161'), 'skipped/queued');
insert into phone_outbox (thread_id, to_number, body, kind)
select thread_id, to_number, 'Your car is ready.', 'staff' from phone_outbox where sms_kind = 'contact_confirm' and to_number = '+16475550161';
select test.eq('another text reaches them first: the waiting text is dropped',
  (select status from phone_outbox where sms_kind = 'contact_confirm' and to_number = '+16475550161'), 'skipped');
update program_settings set contact_confirm_enabled = false;

select test.mk_owner('rp_owner');
select test.mk_vehicle('RP1', 'rp_owner');
select test.mk_renter('rp_renter', false);
select test.mk_booking('RP1', 'RP1', 'rp_renter', '2027-02-01 10:00', '2027-02-04 10:00', 'confirmed');

select app.raise_task(p_type => 'signature_name_review', p_title => 'Check a typed signature', p_detail => 'rp name differs',
  p_booking => test.id('booking:RP1'), p_queue => 'cs', p_dedupe => 'rp-name');
select app.raise_task(p_type => 'signature_id_review', p_title => 'Check a signature against the ID', p_detail => 'rp drawing differs',
  p_booking => test.id('booking:RP1'), p_queue => 'cs', p_priority => 'high', p_dedupe => 'rp-id');
select test.eq('name and drawing: one To do that says both',
  (select count(*) || '/' || max(task_type) || '/' || max(priority) || '/' || bool_and(detail like '%rp name%' and detail like '%rp drawing%')
     from tasks where booking_id = test.id('booking:RP1') and task_type like 'signature%'), '1/signature_id_review/high/true');

insert into field_jobs (id, kind, vehicle_id, booking_id, scheduled_at)
values (test.id('rp:job'), 'handover', test.id('vehicle:RP1'), test.id('booking:RP1'), now() + interval '1 hour');
select app.raise_task(p_type => 'job_unacknowledged', p_title => 'Job not acknowledged', p_booking => test.id('booking:RP1'),
  p_queue => 'fleet', p_related_id => test.id('rp:job'), p_dedupe => 'rp-ack');
insert into condition_reports (id, vehicle_id, booking_id, kind, odometer_km, fuel_pct)
values (test.id('rp:cr'), test.id('vehicle:RP1'), test.id('booking:RP1'), 'pickup', 1000, 100);
select test.eq('a report still being filled closes nothing',
  (select status from tasks where booking_id = test.id('booking:RP1') and task_type = 'job_unacknowledged'), 'open');
update condition_reports set completed_at = now() where id = test.id('rp:cr');
select test.eq('the handover is recorded: the To do about it is done',
  (select status from tasks where booking_id = test.id('booking:RP1') and task_type = 'job_unacknowledged'), 'done');
select test.ok('and the watch does not raise it again', app.job_recorded('handover', test.id('booking:RP1')));

select test.eq('the three echoes of an alert are digest lines, not phone alerts',
  (select count(*)::text from staff_alert_rules where rule in ('sent:renter_return_due', 'sent:owner_debit_returned', 'sent:renter_recovery_pay') and tier = 'digest'), '3');
select test.ok('the return and the failed debit still alert by themselves',
  (select count(*) = 3 from staff_alert_rules where rule in ('booking_return_due', 'booking_return_soon', 'owner_debit_failed') and enabled and tier <> 'digest'));
select test.ok('a visitor nobody was told about yet', not app.visitor_alerted(test.id('rp:v')));
select app.staff_alert('visitor_signal', 'visitor', test.id('rp:v'), 'a', 'Came back for the same car: Rp', 'why', '{}');
select test.ok('once told, no second alert about them that day', app.visitor_alerted(test.id('rp:v')));
select test.eq('the message check sees the emails too, and none for a stranger', public.server_message_facts('{"to": "+14165550199"}') -> 'emails', '[]'::jsonb);

-- 7879: two checks from before the merge become one that keeps both texts, and nobody is notified
select test.mk_booking('RP2', 'RP1', 'rp_renter', '2027-03-01 10:00', '2027-03-04 10:00', 'confirmed');
alter table tasks disable trigger one_signature_check;
select app.raise_task(p_type => 'signature_name_review', p_title => 'Check a typed signature', p_detail => 'rp old name',
  p_booking => test.id('booking:RP2'), p_queue => 'cs', p_dedupe => 'rp2-name');
select app.raise_task(p_type => 'signature_id_review', p_title => 'Check a signature against the ID', p_detail => 'rp old drawing',
  p_booking => test.id('booking:RP2'), p_queue => 'cs', p_dedupe => 'rp2-id');
alter table tasks enable trigger one_signature_check;
create table test.rp_sent as select (select count(*) from notification_outbox) as mail, (select count(*) from notifications) as notes, (select count(*) from app_events) as events;
select app.merge_signature_checks();
select test.eq('the old pair: one stays open with both texts, one is closed',
  (select count(*) filter (where status = 'open') || '/' || count(*) filter (where status = 'done') || '/' ||
          bool_or(status = 'open' and task_type = 'signature_id_review' and detail like '%rp old name%' and detail like '%rp old drawing%')
     from tasks where booking_id = test.id('booking:RP2') and task_type like 'signature%'), '1/1/true');
select test.ok('and nobody is notified',
  (select mail = (select count(*) from notification_outbox) and notes = (select count(*) from notifications) and events = (select count(*) from app_events) from test.rp_sent));
select test.eq('a second run finds nothing', app.merge_signature_checks()::text, '0');
