-- 99: REQ-814 (migration 6140 and 6141): codes and machine senders are never leads or unread inbox items. Fictional numbers only.
select test.suite('99 req814 automated senders');
select test.ok('code text is automated', app.sender_is_automated(null, 'Your Airwallex verification code is 482910'));
select test.ok('code-only is automated', app.sender_is_automated(null, '482910'));
select test.ok('no-reply email is automated', app.sender_is_automated('noreply@accounts.example.test', null));
select test.ok('a no-reply inside a longer address is automated, a name that only looks like it is not (REQ-1380)',
  app.sender_is_automated('testflight_no_reply@accounts.example.test', null) and app.sender_is_automated('billing.do-not-reply+7@accounts.example.test', null)
  and not app.sender_is_automated('nora.replyman@people.example', null) and not app.sender_is_automated('bruno.reply@people.example', null));
select test.ok('short code is automated', app.sender_is_automated('22395', null));
select test.ok('a person asking is not', not app.sender_is_automated('+14165550123', 'Is the Civic free on Friday? Booking is 10482'));
select test.ok('empty is not', not app.sender_is_automated(null, null));

-- a code text from an unknown number: flagged, not counted unread; a person's text counts
insert into phone_threads (number, last_direction, last_preview, unread) values ('+14165550391', 'in', 'hi', 0), ('+14165550392', 'in', 'hi', 0);
update phone_threads set last_preview = 'Your Airwallex verification code is 482910', unread = unread + 1 where number = '+14165550391';
update phone_threads set last_preview = 'Is the Civic free on Friday?', unread = unread + 1 where number = '+14165550392';
select test.ok('code thread flagged automated', (select automated from phone_threads where number = '+14165550391'));
select test.eq('code thread not unread', (select unread from phone_threads where number = '+14165550391'), 0);
select test.ok('person thread not automated', not (select automated from phone_threads where number = '+14165550392'));
select test.eq('person thread unread', (select unread from phone_threads where number = '+14165550392'), 1);

-- no lead for the code number's missed call or a no-reply email; a person still gets one
insert into leads (kind, phone, message, source) values ('contact', '+14165550391', 'Missed call', 'missed_call');
insert into leads (kind, email, message, source) values ('contact', 'no-reply@accounts.example.test', 'x', 'web');
insert into leads (kind, phone, message, source) values ('contact', '+14165550392', 'Missed call', 'missed_call');
select test.eq('no lead for the code number', (select count(*) from leads where phone = '+14165550391'), 0::bigint);
select test.eq('no lead for a no-reply email', (select count(*) from leads where email = 'no-reply@accounts.example.test'), 0::bigint);
select test.eq('a person still becomes a lead', (select count(*) from leads where phone = '+14165550392'), 1::bigint);

-- the Unanswered list (and so its urgent alert) leaves the code thread out and keeps the person's
insert into phone_activity (thread_id, kind, direction, body, started_at)
select t.id, 'text', 'in', t.last_preview, now() from phone_threads t where t.number in ('+14165550391', '+14165550392');
update phone_threads set last_at = now() where number in ('+14165550391', '+14165550392');
select test.ok('the person text is unanswered', exists (select 1 from app.unanswered_rows(now()) u join phone_threads t on t.id = u.thread_id where t.number = '+14165550392'));
select test.ok('the code text is not unanswered', not exists (select 1 from app.unanswered_rows(now()) u join phone_threads t on t.id = u.thread_id where t.number = '+14165550391'));

-- REQ-999 (6394): emails received are kept and tied by themselves; staff tie an unknown number or an email to a booking,
-- move one text, or mark it not a customer; the Unmatched list and a renter's comms follow. Fictional people only.
select test.mk_user('c999_admin', 'admin');
select test.mk_owner('c999_owner');
select test.mk_vehicle('c999_car', 'c999_owner');
select test.mk_renter('c999_rita');
select test.mk_booking('CC-99901', 'c999_car', 'c999_rita', '2026-12-01 10:00', '2026-12-03 10:00', 'confirmed', 20000);
select test.mk_booking('CC-99902', 'c999_car', 'c999_rita', '2026-12-10 10:00', '2026-12-12 10:00', 'confirmed', 20000);
update renters set email = 'rita.c999@example.test' where id = (select renter_id from bookings where booking_number = 'CC-99901');
select test.eq('an email naming a booking is tied to it', app.inbound_email_store('{"message_id":"<c999-1@x>","from":"payer.c999@example.test","subject":"Re: CC-99902 pickup","body":"card 4242 4242 4242 4242 is mine"}') ->> 'booking_number', 'CC-99902');
select test.ok('card numbers are taken out', (select body not like '%4242 4242 4242 4242%' from inbound_emails where message_id = '<c999-1@x>'));
select test.eq('the same message is kept once', app.inbound_email_store('{"message_id":"<c999-1@x>","from":"payer.c999@example.test","subject":"again"}') ->> 'stored', 'false');
select test.eq('a renter''s email is tied by the sender', app.inbound_email_store('{"message_id":"<c999-2@x>","from":"Rita.C999@example.test","subject":"hello"}') ->> 'matched', 'renter_email');
select app.inbound_email_store('{"message_id":"<c999-3@x>","from":"stranger.c999@example.test","subject":"I paid for my friend"}');
select app.inbound_email_store('{"message_id":"<c999-4@x>","from":"no-reply@bank.example.test","subject":"Deposit"}');
insert into phone_threads (number, last_direction, last_preview, last_at) values ('+14165550999', 'in', 'I sent the e-Transfer for my sister', now());
insert into phone_activity (thread_id, kind, direction, body, started_at) select id, 'text', 'in', last_preview, now() from phone_threads where number = '+14165550999';
select test.ok('the unknown number is unmatched', app.comms_unmatched(test.id('c999_admin'), '{}') -> 'threads' @> '[{"number":"+14165550999"}]');
select test.ok('the stranger''s email is unmatched', app.comms_unmatched(test.id('c999_admin'), '{}') -> 'emails' @> '[{"from":"stranger.c999@example.test"}]');
select test.ok('an automatic email is not', not (app.comms_unmatched(test.id('c999_admin'), '{}') -> 'emails' @> '[{"from":"no-reply@bank.example.test"}]'));
select test.throws('a renter cannot tie comms', format($q$select app.comms_link(%L, '{"kind":"email","id":"%s","booking":"CC-99901"}')$q$,
  (select user_id from renters where email = 'rita.c999@example.test'), (select id from inbound_emails where message_id = '<c999-3@x>')), '%');
select test.eq('the number is tied to a booking', app.door(test.id('c999_admin'), 'aal2', 'ops_do', 'comms_link', jsonb_build_object('kind', 'thread',
  'id', (select id from phone_threads where number = '+14165550999'), 'booking', 'CC-99901')) ->> 'booking_number', 'CC-99901');
select test.eq('its text follows', (select b.booking_number from phone_activity a join phone_threads t on t.id = a.thread_id join bookings b on b.id = a.booking_id where t.number = '+14165550999'), 'CC-99901');
select test.eq('one text moves to another booking', app.comms_link(test.id('c999_admin'), jsonb_build_object('kind', 'activity',
  'id', (select a.id from phone_activity a join phone_threads t on t.id = a.thread_id where t.number = '+14165550999'), 'booking', 'CC-99902')) ->> 'booking_number', 'CC-99902');
select test.eq('the stranger''s email is tied', app.comms_link(test.id('c999_admin'), jsonb_build_object('kind', 'email',
  'id', (select id from inbound_emails where message_id = '<c999-3@x>'), 'booking', 'CC-99902')) ->> 'booking_number', 'CC-99902');
select test.throws('not a customer needs a reason', format($q$select app.comms_link(%L, '{"kind":"email","id":"%s","dismiss":true}')$q$,
  test.id('c999_admin'), (select id from inbound_emails where message_id = '<c999-4@x>')), '%why%');
select test.ok('a tied number leaves the list', not (app.comms_unmatched(test.id('c999_admin'), '{}') -> 'threads' @> '[{"number":"+14165550999"}]'));
select app.inbound_email_store('{"message_id":"<c999-5@x>","from":"spam.c999@example.test","subject":"SEO offer"}');
select app.comms_link(test.id('c999_admin'), jsonb_build_object('kind', 'email', 'id', (select id from inbound_emails where message_id = '<c999-5@x>'), 'dismiss', true, 'reason', 'Marketing'));
select test.ok('not a customer leaves the list', not (app.comms_unmatched(test.id('c999_admin'), '{}') -> 'emails' @> '[{"from":"spam.c999@example.test"}]'));
-- REQ-1058 (6614): one mark covers the sender, later mail included
select app.inbound_email_store('{"message_id":"<c999-6@x>","from":"SPAM.c999@example.test","subject":"SEO offer, again"}');
select test.ok('a later email from a sender marked not a customer stays off the list', not (app.comms_unmatched(test.id('c999_admin'), '{}') -> 'emails' @> '[{"from":"SPAM.c999@example.test"}]'));
select test.ok('the booking''s comms show the emails received', app.comms_list('{"booking":"CC-99902","kinds":["email"]}') -> 'items' @> '[{"from":"stranger.c999@example.test"}]');

-- REQ-1011 (6397): a silent call or a do_not_email booking emails and texts no renter or owner; staff still hear.
select test.mk_booking('CC-99903', 'c999_car', 'c999_rita', '2026-12-14 10:00', '2026-12-16 10:00', 'confirmed', 20000);
create temp table t1000 (k text, id bigint);
do $$
declare b uuid := (select id from bookings where booking_number = 'CC-99903');
begin
  insert into t1000 values ('loud', app.ntf_emit('renter_booking_confirmed', 'booking', b, 'r1000loud', '{}'::jsonb)),
                           ('owner_loud', app.ntf_emit('owner_new_booking', 'booking', b, 'r1000loud', '{}'::jsonb));
  perform set_config('app.silent', 'on', true);
  insert into t1000 values ('silent', app.ntf_emit('renter_booking_confirmed', 'booking', b, 'r1000silent', '{}'::jsonb)),
                           ('owner_silent', app.ntf_emit('owner_new_booking', 'booking', b, 'r1000silent', '{}'::jsonb));
  perform set_config('app.silent', '', true);
end $$;
select test.ok('an event raised in a silent call is marked', (select (payload ->> '_silent')::boolean from app_events where id = (select id from t1000 where k = 'silent')));
select app.process_events(500, now());
select test.ok('a normal confirm emails the renter', exists (select 1 from notification_outbox where event_id = (select id from t1000 where k = 'loud') and audience = 'renter'));
select test.eq('a silent confirm emails no renter', (select count(*) from notification_outbox where event_id = (select id from t1000 where k = 'silent') and audience not like 'staff\_%'), 0::bigint);
select test.eq('a silent new booking tells no owner', (select count(*) from notification_outbox where event_id = (select id from t1000 where k = 'owner_silent')), 0::bigint);
select test.eq('no in-app notice to the renter either', (select count(*) from notifications where event_id = (select id from t1000 where k = 'silent')), 0::bigint);
update bookings set do_not_email = true where booking_number = 'CC-99903';
select app.ntf_emit('renter_rental_started', 'booking', (select id from bookings where booking_number = 'CC-99903'), 'r1000dne', '{}'::jsonb);
select app.process_events(500, now());
select test.eq('a do_not_email booking emails no renter later either', (select count(*) from notification_outbox o join bookings b on b.id = o.booking_id
  where b.booking_number = 'CC-99903' and o.code = 'renter_rental_started' and o.audience not like 'staff\_%'), 0::bigint);
-- 7315: the renter email queued before the booking became do_not_email is held back when the sender claims (limit 0: only the check runs, nothing else is claimed)
select count(*) from app.outbox_claim(0, now());
select test.eq('an email queued before do_not_email is suppressed when sent, and no renter or owner email of the booking is left to send',
  (select o.status from notification_outbox o where o.event_id = (select id from t1000 where k = 'loud') and o.audience = 'renter')
  || '/' || (select count(*) from notification_outbox o join bookings b on b.id = o.booking_id where b.booking_number = 'CC-99903' and o.audience not like 'staff\_%' and o.status in ('queued', 'delayed')),
  'suppressed/0');
select test.ok('no automatic text for a do_not_email booking', app.phone_outbox_put('+14165550998', 'Your rental started', 'auto', (select id from bookings where booking_number = 'CC-99903')) is null);
select test.ok('a staff member''s own text still goes', (app.phone_outbox_put('+14165550998', 'Hi, this is CarmaCars', 'staff', (select id from bookings where booking_number = 'CC-99903'), null, null, null, null, now(), 'queued', test.id('c999_admin'))).id is not null);
select test.ok('a silent write still runs', (app.door(test.id('c999_admin'), 'aal2', 'ops_do', 'comms_link', jsonb_build_object('kind', 'email',
  'id', (select id from inbound_emails where message_id = '<c999-4@x>'), 'dismiss', true, 'reason', 'Bank notice', 'silent', true)) ->> 'ok')::boolean);

-- 7740: a reply a person types on a do_not_email booking stays in the account unless they choose to email that one reply; an agent never can
create function pg_temp.dne_sent(p_res jsonb) returns text language plpgsql as $f$
begin
  perform app.process_events(500, now()); perform count(*) from app.outbox_claim(0, now());
  return coalesce(p_res ->> 'emailed', '-') || '/' || (select count(*) from notification_outbox o join app_events e on e.id = o.event_id
    where e.entity_id = (p_res ->> 'id')::uuid and o.audience = 'renter' and o.status in ('queued', 'delayed'));
end $f$;
create function pg_temp.dne_msg(p jsonb) returns jsonb language sql as $f$
  select public.server_msg(test.id('c999_admin'), 'portal_reply', jsonb_build_object('key', 'r:' || test.id('renter:c999_rita'), 'booking', 'CC-99903', 'body', 'About your deposit') || p) $f$;
create function pg_temp.dne_form(p jsonb) returns jsonb language sql as $f$
  select app.booking_email_send(test.id('c999_admin'), jsonb_build_object('booking', 'CC-99903', 'subject', 'Your deposit', 'body', 'About your deposit') || p) $f$;
select test.eq('do not email: a reply typed in Messages stays in the account and says so', pg_temp.dne_sent(pg_temp.dne_msg('{}')), 'false/0');
select test.eq('do not email: so does the booking''s email form', pg_temp.dne_sent(pg_temp.dne_form('{}')), 'false/0');
select test.eq('email this reply anyway: Messages emails that reply', pg_temp.dne_sent(pg_temp.dne_msg('{"email_anyway": true}')), 'true/1');
select test.eq('email this reply anyway: the form emails that message', pg_temp.dne_sent(pg_temp.dne_form('{"email_anyway": true}')), 'true/1');
insert into message_channel_policy (code, channel) values ('renter_staff_message', 'text') on conflict (code) do update set channel = 'text';
update users set phone = '+14165550188', phone_verified_at = now() where id = test.id('c999_rita');
select test.eq('email this reply anyway: an email also when messages go by text, which stays held', pg_temp.dne_sent(pg_temp.dne_msg('{"email_anyway": true}')), 'true/1');
delete from message_channel_policy where code = 'renter_staff_message';
select test.eq('the choice does not cover the next reply', pg_temp.dne_sent(pg_temp.dne_msg('{}')), 'false/0');
select test.eq('an agent or the connector cannot choose it', pg_temp.dne_sent(app.api_msg_reply(test.id('c999_admin'), jsonb_build_object('convo', 'CC-99903', 'booking', 'CC-99903', 'by', 'portal', 'body', 'About your deposit', 'email_anyway', true))), 'false/0');
do $$ begin
  perform app.email_anyway_begin(test.id('c999_admin'), (select id from bookings where booking_number = 'CC-99903'), '{"email_anyway": true}');
  perform app.ntf_emit('renter_rental_started', 'booking', (select id from bookings where booking_number = 'CC-99903'), 'r1011auto', '{}'::jsonb);
  perform app.email_anyway_end(); perform app.process_events(500, now());
end $$;
select test.eq('an automatic email stays held even beside a chosen reply', (select count(*) from notification_outbox o join app_events e on e.id = o.event_id
  join bookings b on b.id = o.booking_id where b.booking_number = 'CC-99903' and e.code = 'renter_rental_started' and o.audience not like 'staff\_%'), 0::bigint);
select test.eq('who chose it is kept', (select count(*) from audit_log where action = 'email_anyway' and actor_user_id = test.id('c999_admin')
  and entity_id = (select id::text from bookings where booking_number = 'CC-99903')), 4::bigint);
update notification_outbox o set status = 'suppressed' from bookings b where b.id = o.booking_id and b.booking_number = 'CC-99903' and o.status in ('queued', 'delayed');
select test.eq('replies that never went out are found', (select replies from app.replies_not_emailed(now() - interval '60 days') where booking_number = 'CC-99903'), 7::bigint);
insert into notification_outbox select (jsonb_populate_record(o, jsonb_build_object('id', gen_random_uuid(), 'status', 'sent', 'sent_at', now(), 'created_at', clock_timestamp() + interval '1 second', 'dedupe_key', 'r1011sent'))).*
  from notification_outbox o join bookings b on b.id = o.booking_id where b.booking_number = 'CC-99903' and o.code = 'renter_staff_message' limit 1;
select test.eq('a later emailed reply takes the booking off that list', (select count(*) from app.replies_not_emailed(now() - interval '60 days') where booking_number = 'CC-99903'), 0::bigint);

-- REQ-1051 (6595): calls, texts and emails tie themselves to the booking they fall in, also for numbers heard before the
-- person was on the site; the Unmatched list leaves out what is not a customer. Fictional people and numbers only.
select test.mk_vehicle('cyy_car', 'c999_owner');
select test.mk_renter('cyy_sam');
update renters set mobile = '+14165550881' where id = test.id('renter:cyy_sam');
update users set phone = '+14165550882' where id = test.id('cyy_sam');
select test.mk_booking('CC-99921', 'cyy_car', 'cyy_sam', '2026-12-01 10:00', '2026-12-03 10:00', 'returned', 20000);
select test.mk_booking('CC-99922', 'cyy_car', 'cyy_sam', '2026-12-20 10:00', '2026-12-22 10:00', 'confirmed', 20000);
select test.mk_booking('CC-99923', 'cyy_car', 'c999_rita', '2026-12-05 10:00', '2026-12-07 10:00', 'returned', 20000);
update bookings set insurer_adjuster_phone = '416-555-0885', insurer_claim_number = '046-586209' where booking_number = 'CC-99923';
insert into phone_threads (number, name, match_kind, last_direction, last_preview, last_at) values
  ('+14165550881', null, 'unknown', 'in', 'is the car ready', now()), ('+14165550882', null, 'unknown', 'in', 'running late', now()),
  ('+14165550883', 'cyy sam', 'unknown', 'in', 'here', now()), ('+14165550885', null, 'unknown', 'in', 'claim update', now()),
  ('+18005550100', null, 'unknown', 'in', 'Call', now()), ('+14165550887', null, 'unknown', 'out', 'CarmaCars code: 123456. It expires in 5 minutes. Don''t share it.', now());
insert into phone_activity (thread_id, kind, direction, body, started_at)
select t.id, x.kind, x.dir, x.body, (x.d + time '10:00') at time zone 'America/Toronto'
  from (values ('+14165550881', 'text', 'in', 'is the car ready', date '2026-12-01'), ('+14165550882', 'text', 'in', 'running late', date '2026-12-21'),
               ('+14165550883', 'text', 'in', 'here', date '2026-12-02'), ('+14165550885', 'call', 'in', null, date '2026-12-06'),
               ('+18005550100', 'call', 'in', null, date '2026-12-06'),
               ('+14165550887', 'text', 'out', 'CarmaCars code: 123456. It expires in 5 minutes. Don''t share it.', date '2026-12-06')) x(n, kind, dir, body, d)
  join phone_threads t on t.number = x.n;
select app.inbound_email_store('{"message_id":"<cyy-1@x>","from":"later.cyy@example.test","subject":"my trip","received_at":"2026-12-02T15:00:00Z"}');
select app.inbound_email_store('{"message_id":"<cyy-3@x>","from":"adjuster@insurer.example.test","subject":"RE: Rental Replacement - Claim # 046586209","received_at":"2026-12-06T15:00:00Z"}');
select app.inbound_email_store('{"message_id":"<cyy-4@x>","from":"adjuster@insurer.example.test","subject":"Invoice 10465862091","received_at":"2026-12-06T16:00:00Z"}');
select app.inbound_email_store('{"message_id":"<cyy-2@x>","from":"applicant-1@indeedemail.com","subject":"My application","received_at":"2026-12-02T16:00:00Z"}');
-- REQ-1529 (8005): an alert about a waiting email opens that email; its words only for who may see it in the list
select test.mk_user('c999_cs', 'va', 'cs');
select test.eq('REQ-1529: customer service opens a waiting email, not hiring mail; an Admin opens both; the page shows the email alone',
  (select string_agg(app.may_open_inbound(test.id(u), (select id from inbound_emails where from_address = f limit 1))::text, ' ' order by o) from (values (1, 'c999_cs', 'later.cyy@example.test'), (2, 'c999_cs', 'applicant-1@indeedemail.com'), (3, 'c999_admin', 'applicant-1@indeedemail.com')) x(o, u, f))
  || ' ' || (app.comms_unmatched(test.id('c999_admin'), jsonb_build_object('email', (select id from inbound_emails where from_address = 'later.cyy@example.test' limit 1))) #>> '{one,from}'), 'true false true later.cyy@example.test');
select test.ok('an email that is not hiring mail shows on the list', app.comms_unmatched(test.id('c999_admin'), '{"days":90}') -> 'emails' @> '[{"from":"later.cyy@example.test"}]');
select test.ok('hiring mail never shows on the list', not (app.comms_unmatched(test.id('c999_admin'), '{"days":90}') -> 'emails' @> '[{"from":"applicant-1@indeedemail.com"}]'));
select test.ok('the stranger number shows on the list first', app.comms_unmatched(test.id('c999_admin'), '{"days":90}') -> 'threads' @> '[{"number":"+14165550883"}]');
select test.eq('one conversation reads in full', jsonb_array_length(app.comms_unmatched(test.id('c999_admin'), jsonb_build_object('id', (select id from phone_threads where number = '+14165550883'))) -> 'items'), 1);
update renters set email = 'later.cyy@example.test' where id = test.id('renter:cyy_sam');
select app.job_comms_relink((date '2026-12-23' + time '10:00') at time zone 'America/Toronto');
select test.eq('a number heard before the renter existed is now theirs', (select match_kind from phone_threads where number = '+14165550881'), 'renter');
select test.eq('the sign-in phone finds the renter', (select renter_id from phone_threads where number = '+14165550882'), test.id('renter:cyy_sam'));
select test.ok('the Quo contact name ties the one renter of that name', (select renter_id = test.id('renter:cyy_sam') and manual from phone_threads where number = '+14165550883'));
select test.eq('a text goes on the booking it falls in', (select b.booking_number from phone_activity a join phone_threads t on t.id = a.thread_id join bookings b on b.id = a.booking_id where t.number = '+14165550883'), 'CC-99921');
select test.eq('a later text goes on the later booking', (select b.booking_number from phone_activity a join phone_threads t on t.id = a.thread_id join bookings b on b.id = a.booking_id where t.number = '+14165550882'), 'CC-99922');
select test.eq('the adjuster''s call goes on the insurer rental', (select b.booking_number from phone_activity a join phone_threads t on t.id = a.thread_id join bookings b on b.id = a.booking_id where t.number = '+14165550885'), 'CC-99923');
select test.eq('an email from a later renter goes on its booking', (select b.booking_number from inbound_emails e join bookings b on b.id = e.booking_id where e.message_id = '<cyy-1@x>'), 'CC-99921');
select test.eq('an insurer''s email with the claim number goes on the insurer rental; digits inside a longer number do not',
  (select string_agg(coalesce(b.booking_number, '-'), ' ' order by e.message_id) from inbound_emails e left join bookings b on b.id = e.booking_id where e.message_id in ('<cyy-3@x>', '<cyy-4@x>')), 'CC-99923 -');
select test.eq('a staff link is never changed', (select b.booking_number from phone_activity a join phone_threads t on t.id = a.thread_id join bookings b on b.id = a.booking_id where t.number = '+14165550999'), 'CC-99902');
select test.ok('toll-free, code-only and tied numbers leave the list', not (app.comms_unmatched(test.id('c999_admin'), '{"days":90}') -> 'threads'
  @> any (array['[{"number":"+18005550100"}]', '[{"number":"+14165550887"}]', '[{"number":"+14165550885"}]', '[{"number":"+14165550883"}]']::jsonb[])));
select test.mk_booking('CC-99924', 'c999_car', 'cyy_sam', '2026-12-04 10:00', '2026-12-06 10:00', 'returned', 20000);
select test.eq('a moment inside a rental stays on it, not the next booking', (select booking_number from bookings where id = app.comms_booking_at(test.id('renter:cyy_sam'), (date '2026-12-03' + time '09:00') at time zone 'America/Toronto')), 'CC-99921');
select test.eq('an email staff tied is never moved', (select b.booking_number from inbound_emails e join bookings b on b.id = e.booking_id where e.message_id = '<c999-3@x>'), 'CC-99902');
-- REQ-1037 (6398): a receipt and the deposit line say how the money came in, never the card on file for an e-Transfer.
create temp table t1034 (k text, id uuid);
with p as (insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, currency, status, processed_at)
  select b.id, b.renter_id, 'booking_total', 'charge', 'e_transfer', 40000, 'CAD', 'succeeded', (date '2026-12-11' + time '10:00') at time zone 'America/Toronto'
    from bookings b where b.booking_number = 'CC-99903' returning id) insert into t1034 select 'etr', id from p;
with p as (insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, currency, status, card_brand, card_last4, processed_at)
  select b.id, b.renter_id, 'extension', 'charge', 'card', 11300, 'CAD', 'succeeded', 'visa', '3753', (date '2026-12-11' + time '11:00') at time zone 'America/Toronto'
    from bookings b where b.booking_number = 'CC-99903' returning id) insert into t1034 select 'card', id from p;
create temp table r1034 as
  select t.k, app.notification_payload('renter_payment_receipt', jsonb_populate_record(null::app_events, jsonb_build_object('code', 'renter_payment_receipt',
           'entity', 'payment', 'entity_id', t.id, 'payload', jsonb_build_object('booking_id', (select id from bookings where booking_number = 'CC-99903')))), '{}'::jsonb) x
    from t1034 t;
select test.eq('an e-Transfer receipt says Interac e-Transfer', (select x ->> 'paid_with' from r1034 where k = 'etr'), 'Interac e-Transfer');
select test.ok('an e-Transfer receipt names no card', not ((select x from r1034 where k = 'etr') ? 'card_last4'));
select test.eq('a card receipt names the card used', (select x ->> 'paid_with' from r1034 where k = 'card'), 'Visa ending 3753');
update bookings set deposit_pay_method = 'e_transfer' where booking_number = 'CC-99903';
select test.eq('a deposit still to come by e-Transfer is not a card hold', app.deposit_line((select id from bookings where booking_number = 'CC-99903'), '$400.00'), '$400.00 by e-Transfer before pickup');
insert into deposits (booking_id, amount_cents, method, paid_method, status, taken_at)
  select id, 40000, 'offline', 'e_transfer', 'held', (date '2026-12-11' + time '10:00') at time zone 'America/Toronto' from bookings where booking_number = 'CC-99903';
select test.eq('a deposit paid by e-Transfer says so, with no card', app.deposit_line((select id from bookings where booking_number = 'CC-99903'), '$400.00'), '$400.00 paid by e-Transfer');
-- REQ-1043 (6575): a partner car we buy keeps the owner revenue rule; an Airwallex payment with no card links; void, move a deposit, move a credit.
select test.mk_owner('c999_ref', 'C999REF');
select test.mk_owner('c999_prt');
select test.mk_vehicle('c999_pcar', 'c999_prt');
insert into partners (owner_id, business_name, payout_basis) values (test.id('owner:c999_prt'), 'C999 Partner Rentals', 'purchase');
update owners set kind = 'partner' where id = test.id('owner:c999_prt');
update vehicles set supply_type = 'partner', partner_id = (select id from partners where owner_id = test.id('owner:c999_prt')) where id = test.id('vehicle:c999_pcar');
select test.mk_renter('c999_mo');
select test.mk_booking('CC-99911', 'c999_pcar', 'c999_mo', '2026-11-02 10:00', '2026-11-06 10:00', 'on_rent', 40000, 'standard', 'C999REF');
select app.compute_booking_split(test.id('booking:CC-99911'));
select test.ok('a partner car we buy: CarmaCars keeps all and the owner revenue rule holds',
  (select bool_and(owner_revenue_cents = rental_charge_cents + mileage_overage_cents + shareholder_extra_cents and kickback_cents = 0 and partner_markup_cents = 0
                   and company_share_cents = owner_revenue_cents and owner_payout_cents = 0) from booking_splits where booking_id = test.id('booking:CC-99911')));
select test.mk_booking('CC-99912', 'c999_car', 'c999_mo', '2026-12-20 10:00', '2026-12-22 10:00', 'confirmed', 20000);
select test.eq('an Airwallex payment with no card links as the deposit', app.link_stripe_payment(test.id('c999_admin'), jsonb_build_object('booking', 'CC-99912', 'as', 'deposit',
  'verified', jsonb_build_object('intent_id', 'int_c999nocard1', 'status', 'succeeded', 'currency', 'cad', 'amount_cents', 100000))) ->> 'captured', 'true');
select test.ok('it is kept as a card deposit with no card digits', (select d.status = 'captured' and p.method = 'card' and p.card_last4 is null
  from deposits d join payments p on p.id = d.hold_payment_id where d.booking_id = test.id('booking:CC-99912')));
select test.throws('a Stripe payment with no card still needs one', $s$select app.link_stripe_payment(test.id('c999_admin'), jsonb_build_object('booking', 'CC-99912', 'as', 'rental',
  'verified', jsonb_build_object('intent_id', 'pi_c999nocard2', 'status', 'succeeded', 'currency', 'cad', 'amount_cents', 100)))$s$, 'no card');
select test.mk_booking('CC-99913', 'c999_car', 'c999_mo', '2026-12-24 10:00', '2026-12-26 10:00', 'confirmed', 20000);
select test.mk_booking('CC-99914', 'c999_car', 'c999_mo', '2026-12-27 10:00', '2026-12-29 10:00', 'confirmed', 20000);
select app.record_booking_payment(test.id('c999_admin'), jsonb_build_object('booking', 'CC-99913', 'covers', 'deposit', 'method', 'e_transfer', 'amount_cents', 100000,
  'reference', 'C999DEP1', 'received_on', '2026-12-01'));
select test.throws('a deposit moves only between one renter''s bookings', $s$select app.door(test.id('c999_admin'), 'aal2', 'admin_do', 'deposit_move',
  '{"booking":"CC-99913","to":"CC-99903","reason":"Wrong booking"}')$s$, 'renter');
select test.eq('move_deposit moves the deposit with its reference', app.door(test.id('c999_admin'), 'aal2', 'admin_do', 'deposit_move',
  '{"booking":"CC-99913","to":"CC-99914","reason":"Paid for the next rental"}') ->> 'amount_cents', '100000');
select test.ok('the first booking''s deposit is no longer taken', not exists (select 1 from manual_payments m where m.booking_id = test.id('booking:CC-99913') and m.voided_at is null));
select test.ok('the second booking has it, by e-Transfer, same reference and date', (select d.status = 'captured' and d.paid_method = 'e_transfer' and m.reference = 'C999DEP1'
  and m.received_on = date '2026-12-01' from deposits d join manual_payments m on m.payment_id = d.hold_payment_id where d.booking_id = test.id('booking:CC-99914')));
select test.ok('a move tells no renter', not exists (select 1 from app_events e where e.entity_id in (select m.payment_id from manual_payments m where m.booking_id = test.id('booking:CC-99914'))
  and not coalesce((e.payload ->> '_silent')::boolean, false)));
select test.mk_booking('CC-99915', 'c999_car', 'c999_mo', '2026-12-30 10:00', '2027-01-01 10:00', 'confirmed', 20000);
select app.record_booking_payment(test.id('c999_admin'), jsonb_build_object('booking', 'CC-99913', 'covers', 'both', 'method', 'e_transfer',
  'amount_cents', (select total_due_at_booking_cents + 8062 from bookings where booking_number = 'CC-99913'), 'reference', 'C999PAY1', 'received_on', '2026-12-02'));
select test.eq('8062 paid over the total', app.booking_overpaid(test.id('booking:CC-99913')), 8062::bigint);
select test.throws('no more credit than was overpaid', $s$select app.credit_apply(test.id('c999_admin'), '{"booking":"CC-99913","to":"CC-99915","amount_cents":9000,"reason":"Credit"}')$s$, 'paid over');
create temp table c1043 as select app.door(test.id('c999_admin'), 'aal2', 'admin_do', 'credit_apply',
  '{"booking":"CC-99913","to":"CC-99915","amount_cents":8062,"reason":"Overpaid, goes to the next rental"}') r;
select test.eq('apply_credit leaves nothing overpaid', (select (r ->> 'overpaid_left_cents')::bigint from c1043), 0::bigint);
select test.eq('the other booking has the credit as an e-Transfer', (select sum(m.amount_cents) from manual_payments m where m.booking_id = test.id('booking:CC-99915')
  and m.voided_at is null and m.method = 'e_transfer' and m.reference like 'C999PAY1%'), 8062::bigint);
select test.eq('the first booking still has its total paid', (select sum(m.amount_cents) from manual_payments m where m.booking_id = test.id('booking:CC-99913')
  and m.voided_at is null and m.covers in ('rental', 'fees')), (select total_due_at_booking_cents from bookings where booking_number = 'CC-99913'));
select test.eq('void_payment voids a payment recorded by hand', app.door(test.id('c999_admin'), 'aal2', 'admin_do', 'payment_void_any', jsonb_build_object('booking', 'CC-99915',
  'payment_id', (select m.payment_id from manual_payments m where m.booking_id = test.id('booking:CC-99915') and m.voided_at is null limit 1), 'reason', 'Recorded twice')) ->> 'ok', 'true');
select test.eq('the connector names the three tools', (app.api_action('void_payment') ->> 'name') || (app.api_action('move_deposit') ->> 'name') || (app.api_action('apply_credit') ->> 'name'),
  'payment_void_anydeposit_movecredit_apply');
-- the renter's e-Transfer screenshot closes when the same e-Transfer is recorded (CC-10867, ET-1002)
select test.mk_booking('CC-99916', 'c999_car', 'c999_mo', '2027-01-02 10:00', '2027-01-04 10:00', 'pending_payment', 20000);
insert into documents (id, kind, storage_bucket, storage_path, booking_id) values (test.id('doc:c999_et'), 'id_front', 'documents', 'c999/et.jpg', test.id('booking:CC-99916'));
insert into etransfer_reports (booking_id, amount_cents, covers, proof_document_id, reported_by)
  values (test.id('booking:CC-99916'), 100000, 'deposit', test.id('doc:c999_et'), test.id('c999_admin'));
select app.record_booking_payment(test.id('c999_admin'), jsonb_build_object('booking', 'CC-99916', 'covers', 'deposit', 'method', 'e_transfer', 'amount_cents', 100000,
  'reference', 'C999ET16', 'received_on', '2026-12-11'));
select test.ok('recording the same e-Transfer confirms the renter''s screenshot report', (select status = 'confirmed' and reference = 'C999ET16' and cardinality(payment_ids) = 1
  from etransfer_reports where booking_id = test.id('booking:CC-99916')));
select test.eq('the deposit line says e-Transfer, not a card hold', public.server_deposit_line(test.id('booking:CC-99916')), '$1,000.00 paid by e-Transfer');
select test.ok('a card deposit not yet taken keeps the card wording', public.server_deposit_line(test.id('booking:CC-99915')) is null);
-- REQ-1057 (6620): payment closures. A split left with a markup off the partner rate (CC-10036 return)
select test.mk_booking('CC-99917', 'c999_pcar', 'c999_mo', '2026-10-02 10:00', '2026-10-06 10:00', 'on_rent', 40000);
select app.compute_booking_split(test.id('booking:CC-99917'));
update booking_splits set partner_rate_basis = false, partner_markup_cents = 5000, owner_revenue_cents = rental_charge_cents + mileage_overage_cents + shareholder_extra_cents
  - kickback_cents - 5000 - owner_expense_cents where booking_id = test.id('booking:CC-99917');
select app.compute_booking_split(test.id('booking:CC-99917'));
select test.ok('a split off the partner rate with an old markup recomputes with no markup (the return no longer fails)', (select partner_markup_cents = 0
  and owner_revenue_cents = rental_charge_cents + mileage_overage_cents + shareholder_extra_cents - kickback_cents - owner_expense_cents from booking_splits where booking_id = test.id('booking:CC-99917')));
-- a website card row with no money behind it (CC-10600: a row Stripe never had); voided, the deposit is open again, the intent can be linked again
select test.mk_booking('CC-99918', 'c999_car', 'c999_mo', '2027-01-05 10:00', '2027-01-07 10:00', 'confirmed', 20000);
insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, card_last4, processed_at, provider)
  select test.id('pay:c999_ghost'), b.id, b.renter_id, 'deposit', 'charge', 'card', 37516, 'succeeded', '4309', timestamptz '2026-11-20 12:00-05', 'stripe' from bookings b where b.booking_number = 'CC-99918';
insert into payment_processor_details (payment_id, processor, processor_payment_id) values (test.id('pay:c999_ghost'), 'stripe', 'pi_c999ghost');
insert into deposits (booking_id, amount_cents, method, status, hold_payment_id, taken_at, captured_cents)
  values (test.id('booking:CC-99918'), 37516, 'charged', 'captured', test.id('pay:c999_ghost'), timestamptz '2026-11-20 12:00-05', 37516);
select test.throws('a website payment is not voided without no_money', $s$select app.door(test.id('c999_admin'), 'aal2', 'admin_do', 'payment_void_any',
  jsonb_build_object('booking', 'CC-99918', 'payment_id', test.id('pay:c999_ghost'), 'reason', 'Not at Stripe'))$s$, 'no_money');
select test.ok('the intent counts as recorded before the void', app.stripe_known('pi_c999ghost', null));
select test.eq('no_money voids it', app.door(test.id('c999_admin'), 'aal2', 'admin_do', 'payment_void_any', jsonb_build_object('booking', 'CC-99918',
  'payment_id', test.id('pay:c999_ghost'), 'no_money', true, 'reason', 'Stripe never had this payment')) ->> 'deposit_open_again', 'true');
select test.ok('the payment is cancelled and the deposit is pending again', (select p.status = 'cancelled' and d.status = 'pending' and d.hold_payment_id is null
  from payments p, deposits d where p.id = test.id('pay:c999_ghost') and d.booking_id = test.id('booking:CC-99918')));
select test.ok('a voided intent is no longer "already recorded"', not app.stripe_known('pi_c999ghost', null));
-- a card deposit charged outside the site (CC-10023), and an e-Transfer deposit after the return (CC-10132)
select test.eq('a card deposit is recorded by hand as a charged deposit', app.record_booking_payment(test.id('c999_admin'), '{"booking":"CC-99918","covers":"deposit",
  "method":"card","amount_cents":75000,"reference":"pi_c999dash","card_last4":"4242","received_on":"2026-10-27"}') ->> 'taken_cents', '75000');
select test.ok('it is captured, by card, with the Stripe id', (select d.status = 'captured' and d.method = 'charged' and x.processor = 'stripe' and x.processor_payment_id = 'pi_c999dash'
  from deposits d join payment_processor_details x on x.payment_id = d.hold_payment_id where d.booking_id = test.id('booking:CC-99918')));
select test.throws('the same card payment is not recorded twice', $s$select app.deposit_card_record(test.id('c999_admin'), '{"booking":"CC-99918","amount_cents":75000,"reference":"pi_c999dash"}')$s$, 'already');
select test.mk_booking('CC-99919', 'c999_car', 'c999_mo', '2026-10-12 10:00', '2026-10-16 10:00', 'returned', 40000);
select test.eq('an Admin records a deposit received after the return', app.record_booking_payment(test.id('c999_admin'), '{"booking":"CC-99919","covers":"deposit",
  "method":"e_transfer","amount_cents":30576,"reference":"C999RET19","received_on":"2026-10-20"}') ->> 'ok', 'true');
-- an extension agreed after the trip on a closed booking, dated, paid outside the site (CC-10874)
select test.mk_booking('CC-99920', 'c999_car', 'c999_mo', '2026-10-18 10:00', '2026-10-20 10:00', 'closed', 20000);
create temp table c1057 as select app.booking_fees_change_pre6170(test.id('c999_admin'), '{"booking":"CC-99920","bill":false,"reason":"Extension agreed by text",
  "lines":[{"op":"add","fee":"extension","amount_cents":7000,"on":"2026-10-21"}]}') r;
select test.eq('the extension is added and not billed', (select r ->> 'billed' from c1057), 'not billed: paid outside the site');
select test.ok('the line carries the day of the extension', (select (li.created_at at time zone 'America/Toronto')::date = date '2026-10-21' from booking_line_items li
  where li.id = (select (r -> 'added' -> 0 ->> 'line_item_id')::uuid from c1057)));
select test.throws('a charge is not dated in the future', $s$select app.booking_fees_change_pre6170(test.id('c999_admin'), '{"booking":"CC-99920","bill":false,
  "lines":[{"op":"add","fee":"other","amount_cents":100,"on":"2999-01-01","note":"Car wash after the trip"}]}')$s$, 'future');
-- an Airwallex payment in US dollars recorded as the deposit after the return, at the CAD amount an Admin decided (CC-10833)
select test.mk_booking('CC-99931', 'c999_car', 'c999_mo', '2026-10-22 10:00', '2026-10-24 10:00', 'returned', 20000);
select test.eq('the connector records it as the deposit', public.server_airwallex_record_deposit(test.id('c999_admin'), '{"booking":"CC-99931","amount_cents":100000,
  "reference":"int_c999usd1","card_last4":"1111","received_on":"2026-10-22","paid_currency":"USD","paid_amount_cents":100000,"note":"Paid in USD, recorded as CAD"}') ->> 'taken_cents', '100000');
select test.ok('verified, with the currency it was paid in', (select m.stripe_verified and x.processor = 'airwallex' and x.raw ->> 'paid_currency' = 'USD'
  from manual_payments m join payment_processor_details x on x.payment_id = m.payment_id where m.booking_id = test.id('booking:CC-99931')));


-- REQ-044 (6637): the auto-reply gate does not wait on an AI allowance (the answer is plain code)
select test.ok('REQ-044 the gate no longer asks the AI allowance', pg_get_functiondef('public.server_auto_reply_gate(jsonb)'::regprocedure) not like '%ai_allow(''faq_reply''%');
select test.ok('REQ-044 an email question is allowed through the gate', coalesce((public.server_auto_reply_gate('{"channel":"email","sender":"asker@pg-asker.test"}'::jsonb) ->> 'allowed')::boolean, false));

-- REQ-1102 (6695): the new-car email only for a ready car (on the site, terms signed, studio photos made), never a test account
select test.mk_owner('nce_o');
select test.mk_vehicle('nce_car', 'nce_o');
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:nce_car'), 'c300-nce', 'Mercedes C 300', 'published', now());
select test.ok('REQ-1102 a car on the site with signed terms but no studio photos is not ready', not app.marketing_car_ready(test.id('vehicle:nce_car')));
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, ai_generated, r48, is_cover, width, height, plate_status, r45)
values (test.id('vehicle:nce_car'), 'left', 'left', 'vehicles/nce/original/l.jpg', 'vehicles/nce/l-r48.jpg', 'approved', true, true, true, true, 1800, 1200, 'covered',
        jsonb_build_object('state', 'done', 'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec())));
select test.ok('REQ-1102 with its side render live it is ready, and the email has its picture',
  app.marketing_car_ready(test.id('vehicle:nce_car')) and app.marketing_car_photo(test.id('vehicle:nce_car')) like '%vehicles/nce/l-r48.jpg');
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, ai_generated, r48, width, height, plate_status, r45)
values (test.id('vehicle:nce_car'), 'rear', 'rear', 'vehicles/nce/original/r.jpg', null, 'processing', false, true, true, 1800, 1200, 'covered', '{"state":"queued"}'::jsonb);
select test.ok('REQ-1102 a studio view still waiting to be made holds it back', not app.marketing_car_ready(test.id('vehicle:nce_car')));
update vehicle_photos set r45 = '{"state":"flagged"}'::jsonb where vehicle_id = test.id('vehicle:nce_car') and shot_type = 'rear';
update vehicle_schedules set signed_at = null where vehicle_id = test.id('vehicle:nce_car');
select test.ok('REQ-1102 owner terms not signed: not ready', not app.marketing_car_ready(test.id('vehicle:nce_car')));
update vehicle_schedules set signed_at = now() where vehicle_id = test.id('vehicle:nce_car');
update vehicle_listings set status = 'draft' where vehicle_id = test.id('vehicle:nce_car');
select test.ok('REQ-1102 not on the site: not ready', not app.marketing_car_ready(test.id('vehicle:nce_car')));
select test.ok('REQ-1102 the weekly list and the send step use the same gate',
  pg_get_functiondef('app.marketing_new_cars_due(timestamptz)'::regprocedure) like '%marketing_car_ready(l.vehicle_id)%'
  and pg_get_functiondef('app.job_marketing(timestamptz)'::regprocedure) like '%not app.marketing_car_ready(x.vehicle_id)%'
  and pg_get_functiondef('app.marketing_new_cars_batch(timestamptz)'::regprocedure) like '%''image'', app.marketing_car_photo(c.vehicle_id)%');
select test.ok('REQ-1102 a test account address gets no marketing email', not app.marketing_can_email('verify-nce@carmacars.ca'));
-- 7791 (REQ-1405): Email campaigns timed out: each contact made the database read every booking
begin;
select coalesce(sum(seq_tup_read + coalesce(idx_tup_fetch, 0)), 0) as rq0 from pg_stat_xact_all_tables where relid = 'public.bookings'::regclass \gset
select count(app.marketing_can_email('rq1405-' || g || '@example.test')) as rqn from generate_series(1, 5) g \gset
select coalesce(sum(seq_tup_read + coalesce(idx_tup_fetch, 0)), 0) - :rq0 as rq1 from pg_stat_xact_all_tables where relid = 'public.bookings'::regclass \gset
rollback;
select test.eq('REQ-1405 a contact who never rented is checked without reading a booking', :'rq1', '0');
-- 7794 (REQ-1405): the report on the same page counts each email once, and no longer once for each code and figure
select test.ok('REQ-1405 the report reads the emails in one pass', (select prosrc from pg_proc where oid = 'app.marketing_email_report(timestamptz)'::regprocedure) not like '%from o where o.code = c.code%');
select test.eq('REQ-1405 and counts every one of the last 7 days', (select coalesce(sum((x ->> 'made_7d')::integer), 0) from jsonb_array_elements(app.marketing_email_report(now())) x)::bigint,
  (select count(*) from notification_outbox o join notification_catalogue c on c.code = o.code where c.has_email and (c.category = 'marketing' or c.in_marketing_report)
     and coalesce(o.channel, 'email') = 'email' and o.created_at > now() - interval '7 days'));

-- REQ-1051 (7317): mail from known systems and vendors is not a customer: flagged, off the Unmatched list; a person's mail stays
insert into inbound_emails (message_id, from_address, subject, body) values
  ('<v7307a@test>', 'support@info.airwallex.com', 'Your CAD available balance is low', 'x'),
  ('<v7307b@test>', 'asker@example.test', 'Quote request', 'Is the Civic free on Friday?');
select test.ok('REQ-1051 a vendor email is flagged automated', (select automated from inbound_emails where message_id = '<v7307a@test>'));
select test.ok('REQ-1051 a person''s email is not', not (select automated from inbound_emails where message_id = '<v7307b@test>'));
select test.ok('REQ-1051 the Unmatched list leaves the vendor out and keeps the person',
  not exists (select 1 from jsonb_array_elements(app.comms_unmatched(test.id('c999_admin'), '{}'::jsonb) -> 'emails') x where x ->> 'from' = 'support@info.airwallex.com')
  and exists (select 1 from jsonb_array_elements(app.comms_unmatched(test.id('c999_admin'), '{}'::jsonb) -> 'emails') x where x ->> 'from' = 'asker@example.test'));

-- REQ-1380 (7678): emails file themselves, on a certain match only. Fictional people, claims and shops.
select test.mk_renter('m1380_ann');
select test.mk_renter('m1380_bob');
update renters set email = 'ann.m1380@people1380.test', legal_name = 'Ann Mthirteen' where id = test.id('renter:m1380_ann');
update renters set email = 'bob.m1380@people1380.test', legal_name = 'Bob Mthirteen' where id = test.id('renter:m1380_bob');
select test.mk_booking('CC-99961', 'cyy_car', 'm1380_ann', '2027-02-01 10:00', '2027-02-03 10:00', 'confirmed', 20000);
select test.mk_booking('CC-99962', 'c999_car', 'm1380_bob', '2027-02-05 10:00', '2027-02-07 10:00', 'confirmed', 20000);
create function test.mail(p_id text, p_from text, p_subject text, p_body text default '', p_name text default null) returns inbound_emails language plpgsql as $$
declare e inbound_emails;
begin
  perform app.inbound_email_store(jsonb_build_object('message_id', '<m1380-' || p_id || '@x>', 'from', p_from, 'subject', p_subject, 'body', p_body, 'name', p_name));
  select * into e from inbound_emails where message_id = '<m1380-' || p_id || '@x>';
  return e;
end $$;
select test.ok('the wrong person: a renter who names someone else''s booking stays in their own conversation',
  (select (e).renter_id = test.id('renter:m1380_bob') and (e).booking_id is distinct from test.id('booking:CC-99961') and (e).filed_as = 'renter' from test.mail('1', 'bob.m1380@people1380.test', 'CC-99961', 'What is on CC-99961?') e));
select test.ok('a stranger who names a booking is on it, never in its renter''s conversation',
  (select (e).booking_id = test.id('booking:CC-99961') and (e).renter_id is null and (e).filed_as = 'booking' from test.mail('2', 'other.m1380@people1380.test', 'About CC-99961', 'hi', 'Olga Other') e));
select test.ok('the renter''s own name from another address is theirs',
  (select (e).renter_id = test.id('renter:m1380_ann') from test.mail('3', 'ann.work.m1380@people1380.test', 'CC-99961', 'my other email', 'Ann Mthirteen') e));
select test.ok('two bookings from a stranger match neither', (select (e).booking_id is null and (e).filed_as is null from test.mail('4', 'two.m1380@people1380.test', 'CC-99961 and CC-99962') e));
update bookings set insurer_claim_number = 'ZZ1380077' where booking_number = 'CC-99961';
update bookings set insurer_claim_number = 'ZZ1380088' where booking_number = 'CC-99962';
select test.ok('one claim number goes on its rental, not in the renter''s conversation; two match neither',
  (select (e).booking_id = test.id('booking:CC-99961') and (e).renter_id is null and (e).filed_as = 'insurer' from test.mail('5', 'adjuster.m1380@example.test', 'Claim ZZ-1380077') e)
  and (select (e).booking_id is null from test.mail('6', 'adjuster.m1380@example.test', 'Claims ZZ1380077, ZZ1380088') e));
select test.eq('a claim email makes no lead and gets no automatic answer', app.email_lead_capture('{"from":"adjuster.m1380@example.test","inbox":"rent","ref":"<m1380-5@x>","subject":"Claim ZZ-1380077","body":"x"}') ->> 'quiet', 'true');

-- one lead a person; the emails leave the list with it
select test.mail('7', 'lee.m1380@people1380.test', 'SUV for the weekend', 'Do you have one?', 'Lee Mthirteen');
create temp table l1380 as select app.email_lead_capture('{"from":"lee.m1380@people1380.test","name":"Lee Mthirteen","inbox":"rent","ref":"<m1380-7@x>","subject":"SUV for the weekend","body":"Do you have one?"}') r;
select test.mail('8', 'lee.m1380@people1380.test', 'Re: SUV for the weekend', 'Any news?', 'Lee Mthirteen');
select test.eq('a second email stays on the first lead', app.email_lead_capture('{"from":"lee.m1380@people1380.test","name":"Lee Mthirteen","inbox":"rent","ref":"<m1380-8@x>","subject":"Re: SUV for the weekend","body":"Any news?"}') ->> 'lead_id', (select r ->> 'lead_id' from l1380));
select test.eq('the same email twice changes nothing', app.email_lead_capture('{"from":"lee.m1380@people1380.test","inbox":"rent","ref":"<m1380-8@x>","subject":"Re: SUV for the weekend","body":"Any news?"}') ->> 'duplicate', 'true');
select test.eq('one lead', (select count(*) from leads where email = 'lee.m1380@people1380.test'), 1::bigint);
select test.ok('both emails are on it and off the Unmatched list', (select count(*) = 2 from inbound_emails where from_address = 'lee.m1380@people1380.test' and lead_id::text = (select r ->> 'lead_id' from l1380) and filed_as = 'lead')
  and not (app.comms_unmatched(test.id('c999_admin'), '{}') -> 'emails' @> '[{"from":"lee.m1380@people1380.test"}]'));

-- a known supplier's receipt waits to be sorted; it is never an expense, a payment, a lead or a customer
select test.mail('9', 'orders@order.homedepot.com', 'Your receipt', 'Sold to CarmaCars. Total $113.00');
select test.ok('a supplier receipt waits in Vendor invoices to sort',
  (select (e).filed_as = 'vendor' and (e).automated and v.status = 'review' and v.source = 'email' and v.company_expense_id is null and v.submitted_by is null
     from inbound_emails e join vendor_invoices v on v.id = e.vendor_invoice_id where e.message_id = '<m1380-9@x>'));
select app.email_vendor_invoice(jsonb_build_object('id', (select id from inbound_emails where message_id = '<m1380-9@x>'), 'amount_cents', 10000, 'hst_cents', 1300));
select test.ok('its amounts are kept for the person who files it', (select amount_cents = 10000 and hst_cents = 1300 and status = 'review' from vendor_invoices v join inbound_emails e on e.vendor_invoice_id = v.id where e.message_id = '<m1380-9@x>'));
insert into inbound_emails (id, message_id, from_address, subject, body, automated) values (test.id('m1380_old'), 'm1380-old', 'no-reply@tools1380.test', 'Your account',
  repeat('Welcome back. ', 60) || 'Reset your password: https://tools1380.test/reset?k=abc', true);
select test.ok('a sign-in link or code is held back there',
  (select t #>> '{items,0,body}' like 'Held back%' from app.api_msg_thread(test.id('c999_admin'), jsonb_build_object('convo', 'e:' || test.id('m1380_old'))) t));
select test.ok('a look-alike address is not the supplier', (select (e).filed_as is null and (e).vendor_invoice_id is null from test.mail('10', 'orders@homedepot.com.m1380.test', 'Your receipt', 'Sold to CarmaCars') e));
select test.ok('an Admin reads an automatic email on the site, and cannot answer it',
  (select t #>> '{items,0,body}' = 'Sold to CarmaCars. Total $113.00' and jsonb_array_length(t -> 'items') = 1 and t ->> 'no_reply' like '%automatic%'
     from app.api_msg_thread(test.id('c999_admin'), jsonb_build_object('convo', 'e:' || (select id from inbound_emails where message_id = '<m1380-9@x>'))) t));
select test.mail('11', 'no-reply@supabase.com', 'Your payment failed', 'Pay here now');
select test.mail('12', 'no-reply@supabase.com', 'Payment failed again');
select test.ok('a failed payment is one Finance To do a sender, and nothing is paid',
  (select count(*) = 2 from inbound_emails where message_id in ('<m1380-11@x>', '<m1380-12@x>') and filed_as = 'payment_problem')
  and (select count(*) = 1 and bool_and(queue = 'finance') from tasks where dedupe_key = 'email_payment_problem:no-reply@supabase.com' and status = 'open'));
-- Jan 1 2027: these two, word for word, were filed as plain notices
select test.mail('20', 'workspace-noreply@google.com', 'Payment failure: Google Workspace Business Starter for example.test', E'Update payment method to avoid suspension\n\nThe last payment for your subscription failed.');
select test.mail('21', 'cloudplatform-noreply@google.com', 'Your Project: Example is at risk of suspension', 'The billing account is past due.');
select test.mail('22', 'support@services.ovhcloud.com', 'Invoice available in the OVH Control Panel', E'Dear Customer,\n\nA renewal invoice with the reference ID X1, which totals an amount of CA$42.83, is pending payment in the OVH Control Panel. You have 7 days to settle the payment.');
select test.mail('23', 'contactus@torontohydro.com', 'Your bill is ready', E'Total amount due\n\n\n$39.55\n\nDue date\n\n2027/01/22');
select test.ok('a payment failure, a suspension warning and two waiting bills are four Finance To dos, two of them of one company',
  (select count(*) = 4 from inbound_emails where message_id in ('<m1380-20@x>', '<m1380-21@x>', '<m1380-22@x>', '<m1380-23@x>') and filed_as = 'payment_problem')
  and (select count(*) = 4 and bool_and(queue = 'finance') from tasks where status = 'open' and dedupe_key in ('email_payment_problem:workspace-noreply@google.com', 'email_payment_problem:cloudplatform-noreply@google.com',
       'email_bill_waits:support@services.ovhcloud.com', 'email_bill_waits:contactus@torontohydro.com')));
select test.ok('a paid or empty bill waits for nobody', not app.email_bill_waits('Your bill is ready', 'Total amount due $0.00 Due date 2027/01/22') and not app.email_bill_waits('Your invoice is available', 'We charged your card $20.00. Nothing to do.')
  and not app.email_bill_waits('Your bill is ready', 'Amount due $20.00 Due date Jan 22. It will be automatically withdrawn.') and not app.email_bill_waits('News', 'We pause a service when an invoice is pending payment.')
  and not app.email_payment_problem('How to prevent payment failure', 'Five tips') and not app.email_payment_problem('Avoid suspension of your licence', 'Renew it online')
  and (select (e).filed_as = 'system' from test.mail('24', 'no-reply@supabase.com', 'Your receipt', 'Total paid $20.00. We retry a failed payment after 3 days.') e)
  and not app.email_bill_waits('Invoice for CC-10001 is pending payment', '') and not app.email_payment_problem('Your receipt', 'Thanks for your payment of $20.00.'));
-- 7996: every service we pay is known by the address it bills from, its subdomains too, and a look-alike is not
select test.mail('30', 'invoicing@aws.com', 'Billing Statement Available', 'Your account will be charged the following: Total in CAD: $0.00');
select test.mail('31', 'payment@aws.com', 'Your account', 'Your payment was declined.');
select test.mail('32', 'billing@mail.anthropic.com', 'Your account', 'Your payment was declined.');
select test.ok('a bill of $0.00 from a service files itself, and nobody is asked', (select automated and filed_as = 'system' from inbound_emails where message_id = '<m1380-30@x>')
  and not exists (select 1 from tasks where dedupe_key like 'email_%:invoicing@aws.com'));
select test.ok('a declined payment from its new address, and from a subdomain, is a Finance To do',
  (select count(*) = 2 from inbound_emails where message_id in ('<m1380-31@x>', '<m1380-32@x>') and filed_as = 'payment_problem')
  and (select count(*) = 2 and bool_and(queue = 'finance') from tasks where status = 'open' and dedupe_key in ('email_payment_problem:payment@aws.com', 'email_payment_problem:billing@mail.anthropic.com')));
select test.ok('a look-alike, and a renter at a phone company''s mailbox, are people',
  (select (e).filed_as is null and not (e).automated from test.mail('33', 'billing@notaws.com', 'Your account', 'Hello') e) and (select (e).filed_as is null and not (e).automated from test.mail('34', 'renter.m1380@rogers.com', 'A car', 'Hello') e));
select test.ok('a sign-in code is not kept, in the subject either', (select (e).subject || (e).body not like '%482910%' and (e).filed_as = 'system' from test.mail('13', 'account@tools1380.test', '482910 is your verification code', 'Your verification code is 482910') e));
select test.ok('small print is no unpaid bill and wipes no receipt', not app.email_payment_problem('Your bill', 'If your payment is declined we will tell you. Past due amount: $0.00') and not app.email_payment_problem('Payment failed for CC-10001', '')
  and (select (e).filed_as = 'vendor' and (e).body like '%Sold to%' from test.mail('17', 'orders@order.homedepot.com', 'Your receipt', 'Sold to CarmaCars. Reset your password any time.') e));
select test.ok('Admin sees what filed itself, a staff member does not', app.comms_unmatched(test.id('c999_admin'), '{}') -> 'filed' @> '[{"filed_as":"vendor","from":"orders@order.homedepot.com"}]');

-- staff mark a sender as a supplier: this receipt and the next go to the same place; a personal mailbox counts for that address only
select test.mail('14', 'shop.m1380@gmail.com', 'Invoice 22', 'Amount due $50.00');
select test.throws('a renter cannot add a supplier', format($q$select app.comms_link(%L, '{"kind":"email","id":"%s","supplier":"Shop"}')$q$, test.id('m1380_ann'), (select id from inbound_emails where message_id = '<m1380-14@x>')), '%');
select test.ok('a supplier is remembered by the address of a personal mailbox', (select r ->> 'sender' = 'shop.m1380@gmail.com' and (r ->> 'receipts_to_sort')::int = 1
  from app.comms_link(test.id('c999_admin'), jsonb_build_object('kind', 'email', 'id', (select id from inbound_emails where message_id = '<m1380-14@x>'), 'supplier', 'Corner Shop')) r));
select test.ok('the next one files itself, another gmail address does not', (select (e).filed_as = 'vendor' from test.mail('15', 'shop.m1380@gmail.com', 'Invoice 23', 'Amount due $60.00') e)
  and (select (e).filed_as is null from test.mail('16', 'else.m1380@gmail.com', 'Invoice 9', 'Amount due $60.00') e));

-- what is left is one To do, and it closes by itself
select app.email_unmatched_sync();
select test.eq('one To do for what matches nobody', (select count(*) from tasks where dedupe_key = 'email_unmatched' and status = 'open'), 1::bigint);
update inbound_emails set filed_as = 'system', automated = true where id in (select id from app.inbound_unmatched(now() - interval '14 days'));
select app.email_unmatched_sync();
select test.eq('it closes when the list is empty', (select count(*) from tasks where dedupe_key = 'email_unmatched' and status = 'open'), 0::bigint);

-- REQ-1412 (7782): services, the company mailbox and more code wordings make no lead; a person still does
select test.ok('an OTP is a code text', app.sender_is_automated(null, '123456 is your OTP for Example Pay'));
select test.ok('use-to-verify is a code text', app.sender_is_automated(null, 'Use 482910 to verify your account'));
select test.ok('a French code is a code text', app.sender_is_automated(null, 'Votre code de vérification : 482910'));
select test.ok('a booking message is not', not app.sender_is_automated('+14165550123', 'Use 4829 to confirm CC-10482 please'));
select test.ok('a budget is not', not app.sender_is_automated('+14165550123', 'My budget is 1500 and I want to use it to book a car'));

insert into email_senders (pattern, name, kind) values ('services.example', 'A service', 'service');
select test.eq('a billing service makes no lead', app.email_lead_capture('{"from":"billing@services.example","inbox":"info","subject":"Receipt","body":"Your receipt","ref":"<r1412-1@x>"}') ->> 'quiet', 'true');
select test.eq('a person is a lead', app.email_lead_capture('{"from":"renter.r1412@people.example","inbox":"info","subject":"Rent a car","body":"I need a car Friday","ref":"<r1412-2@x>"}') ->> 'ok', 'true');
select test.eq('one lead for the person', (select count(*) from leads where email = 'renter.r1412@people.example'), 1::bigint);
select test.eq('none for the service', (select count(*) from leads where email = 'billing@services.example'), 0::bigint);

insert into leads (kind, phone, message, source) values ('contact', '+14165551412', 'Missed call on Dec 1. Voicemail: your verification code is 482910', 'missed_call');
insert into leads (kind, phone, message, source) values ('contact', '+14165551413', 'Missed call on Dec 1. Voicemail: I want to rent a car', 'missed_call');
select test.eq('no lead for a code voicemail', (select count(*) from leads where phone = '+14165551412'), 0::bigint);
select test.eq('a voicemail from a person is a lead', (select count(*) from leads where phone = '+14165551413'), 1::bigint);

insert into leads (kind, email, message, source) values ('contact', regexp_replace(lower((app.settings()).company_legal_name), '[^a-z0-9]', '', 'g') || '@people.example', 'x', 'email');
select test.eq('no lead for the company mailbox', (select count(*) from leads where email like '%@people.example' and message = 'x'), 0::bigint);
-- a set-aside lead comes back as it was with "Open again"
update leads set status = 'spam', handled_at = now(), payload = coalesce(payload, '{}') || '{"set_aside":{"was":"contacted"}}' where email = 'renter.r1412@people.example';
update leads set handled_at = null where email = 'renter.r1412@people.example';
select test.eq('set aside is undone', (select status from leads where email = 'renter.r1412@people.example'), 'contacted');

-- REQ-1445 (7818): correcting a renter's number moves the calls and texts of the wrong number to the renter who has it
select test.mk_renter('c1442_right');
select test.mk_renter('c1442_wrong');
update renters set mobile = '4165550777' where id = test.id('renter:c1442_right');
update renters set mobile = '4165550778' where id = test.id('renter:c1442_wrong');
update drivers set mobile = '4165550777' where renter_id = test.id('renter:c1442_wrong');
update renters set created_at = created_at - interval '1 day' where id = test.id('renter:c1442_right');
select test.mk_vehicle('c1442_car', 'c999_owner');
select test.mk_booking('CC-91442', 'c1442_car', 'c1442_right', '2027-02-01 10:00', '2027-02-20 10:00', 'confirmed', 20000);
select test.eq('the number is first filed under the wrong renter', (app.phone_thread_for('4165550777')).renter_id, test.id('renter:c1442_wrong'));
insert into phone_activity (thread_id, renter_id, kind, direction, body, started_at)
select t.id, t.renter_id, 'text', 'in', x.b, x.a from phone_threads t,
  (values ('c1442 tire', timestamptz '2027-02-10 10:00-05'), ('c1442 old', timestamptz '2026-01-10 10:00-05'), ('c1442 hand', timestamptz '2027-02-11 10:00-05')) x(b, a) where t.number = '+14165550777';
select test.eq('while the wrong renter has the number nothing moves', app.phone_calls_follow_number('4165550777', test.id('renter:c1442_wrong')), 0);
-- the wrong renter was renting too, and one text was moved to that rental by hand
select test.mk_vehicle('c1442_car2', 'c999_owner');
select test.mk_booking('CC-91443', 'c1442_car2', 'c1442_wrong', '2026-12-20 10:00', '2027-02-15 10:00', 'confirmed', 20000);
select app.comms_link(test.id('c999_admin'), jsonb_build_object('kind', 'activity', 'id', (select id from phone_activity where body = 'c1442 hand'), 'booking', 'CC-91443'));
select app.renter_contact_update(test.id('c999_admin'), jsonb_build_object('renter_id', test.id('renter:c1442_wrong'), 'changes', jsonb_build_object('phone', '4165550778')));
select test.eq('corrected: the conversation is the right renter''s', (select renter_id from phone_threads where number = '+14165550777'), test.id('renter:c1442_right'));
select test.eq('...and so is the text sent during their rental, on its booking',
  (select a.renter_id::text || ' ' || b.booking_number from phone_activity a join bookings b on b.id = a.booking_id where a.body = 'c1442 tire'), test.id('renter:c1442_right')::text || ' CC-91442');
select test.eq('a text from before any rental of theirs stays', (select renter_id from phone_activity where body = 'c1442 old'), test.id('renter:c1442_wrong'));
select test.eq('again: nothing moves twice', app.phone_calls_follow_number('4165550777', test.id('renter:c1442_wrong')), 0);
select test.eq('a text a person moved stays where they put it', (select renter_id from phone_activity where body = 'c1442 hand'), test.id('renter:c1442_wrong'));
-- a phone the renter really had keeps its history when they change it
update phone_threads set renter_id = null where number = '+14165550778';
select app.phone_thread_for('4165550778');
insert into phone_activity (thread_id, renter_id, kind, direction, body, started_at)
select id, test.id('renter:c1442_wrong'), 'text', 'in', 'c1442 own', timestamptz '2027-02-10 11:00-05' from phone_threads where number = '+14165550778';
update renters set mobile = '4165550778' where id = test.id('renter:c1442_right');
select app.renter_contact_update(test.id('c999_admin'), jsonb_build_object('renter_id', test.id('renter:c1442_wrong'), 'changes', jsonb_build_object('phone', '4165550779')));
select test.eq('a phone the renter had themselves keeps its history', (select renter_id from phone_activity where body = 'c1442 own'), test.id('renter:c1442_wrong'));

-- REQ-1509 (7913): only renters and owners reach Sales.

select test.ok('a rental ask', app.email_wants_us('Car Rental Inquiry - Dec 26', 'Hello, is a Civic available?'));
select test.ok('asks in words', app.email_wants_us('Dates', 'I need a car today, pickup downtown.'));
select test.ok('offers a car', app.email_wants_us('Interested in providing my vehicle', 'I would like to list my SUV with your program.'));
select test.ok('a supplier pitch is not', not app.email_wants_us('Body and paint estimates', 'We run a body shop. Send the year, make and model. https://x.example/car-rental'));
select test.ok('a telecom order is not', not app.email_wants_us('We received your order', 'Thank you for choosing our business internet.'));
select test.ok('a sign quote is not', not app.email_wants_us('Re: New Submission from Website', 'Thanks for reaching out, our manager will contact you.'));
select test.ok('a profile notice with a link is not', not app.email_wants_us('Re: correct the address', 'Done: https://example.test/profile/car-rental/x'));

select app.inbound_email_store('{"message_id":"<s1509@x>","from":"quotes.s1509@people.example","subject":"Your estimate","body":"Epoxy floor for the shop."}');
select test.eq('no lead from a supplier', app.email_lead_capture('{"from":"quotes.s1509@people.example","subject":"Your estimate","body":"Epoxy floor for the shop.","inbox":"rent","ref":"<s1509@x>"}') ->> 'skipped', 'a person sorts it');
select test.eq('so nothing in Sales', (select count(*) from leads where email = 'quotes.s1509@people.example'), 0::bigint);
select test.ok('and it waits on Unmatched', exists (select 1 from app.inbound_unmatched(now() - interval '1 day') where from_address = 'quotes.s1509@people.example'));

select app.inbound_email_store('{"message_id":"<r1509@x>","from":"nora.r1509@people.example","subject":"Weekly rental quote","body":"I want to rent an SUV next week."}');
select app.email_lead_capture('{"from":"nora.r1509@people.example","subject":"Weekly rental quote","body":"I want to rent an SUV next week.","inbox":"rent","ref":"<r1509@x>"}');
select test.eq('a rental ask is a lead', (select count(*) from leads where email = 'nora.r1509@people.example'), 1::bigint);

select app.inbound_email_store('{"message_id":"<d1509@x>","from":"dee.d1509@people.example","subject":"Urgent waiting for deposit","body":"Where is my deposit?"}');
select app.email_lead_capture('{"from":"dee.d1509@people.example","subject":"Urgent waiting for deposit","body":"Where is my deposit?","inbox":"rent","ref":"<d1509@x>"}');
select test.eq('a deposit email is its own high To do', (select count(*) from tasks t join inbound_emails e on t.dedupe_key = 'email_person:' || e.id where e.message_id = '<d1509@x>' and t.priority = 'high'), 1::bigint);

-- the monitor: a person's email filed as automatic
select app.inbound_email_store('{"message_id":"<h1509@x>","from":"hal.h1509@gmail.com","subject":"Final demand","body":"Return my deposit.","automated":true}');
select test.ok('the monitor finds it', app.email_hidden_people() >= 1);
select test.eq('and only once', app.email_hidden_people(), 0);
select test.ok('ordinary asks', app.email_wants_us(null, 'Is the Range Rover available Friday?') and app.email_wants_us(null, 'Do you have a Mustang this Saturday?')
  and app.email_wants_us('Hi', E'I would like to\nrent from you') and app.email_wants_us('Platform', 'I have a 2022 Porsche I would like to put on it.'));
select app.inbound_email_store('{"message_id":"<t1509-1@x>","from":"one.t1509@people.example","subject":"Deposit","body":"Refund please"}');
select app.inbound_email_store('{"message_id":"<t1509-2@x>","from":"two.t1509@people.example","subject":"Deposit","body":"Refund please"}');
select app.email_to_a_person(e.id) from inbound_emails e where e.message_id in ('<t1509-1@x>', '<t1509-2@x>');
select test.eq('two people with one subject get two open To dos', (select count(*) from tasks t join inbound_emails e on t.dedupe_key = 'email_person:' || e.id where e.message_id like '<t1509-%' and t.status = 'open'), 2::bigint);
select test.ok('the monitor leaves the email readable on Unmatched', exists (select 1 from app.inbound_unmatched(now() - interval '1 day') where from_address = 'hal.h1509@gmail.com'));

-- REQ-1509 (7971): a sender set aside stays set aside, and a pitch to rental businesses is not a rental ask.
select test.ok('a pitch to rental businesses is not an ask', not app.email_wants_us('Free demo assistant', 'I made a demo AI assistant for car rental businesses. It answers customers 24 hours.'));
select test.ok('a rental is still one', app.email_wants_us(null, 'I would like a rental next week.'));
select app.inbound_email_store('{"message_id":"<a1509@x>","from":"aside.a1509@people.example","subject":"Your order","body":"Your internet order is in."}');
insert into leads (kind, name, email, status, source) values ('contact', 'Aside Sender', 'aside.a1509@people.example', 'spam', 'email');
insert into lead_contacts (lead_id, by_user, channel, note) select l.id, test.id('c999_admin'), 'note', 'Not a customer' from leads l where l.email = 'aside.a1509@people.example';
select test.eq('a set aside sender makes no new lead', app.email_lead_capture('{"from":"aside.a1509@people.example","subject":"Your order","body":"Your internet order is in.","inbox":"rent","ref":"<a1509@x>"}') ->> 'skipped', 'a person sorts it');
