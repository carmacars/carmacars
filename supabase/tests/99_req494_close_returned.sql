-- 99: REQ-494 (5831): the nightly job closes ended bookings from message, text and call transcript evidence, records the source and
-- leaves on-rent bookings active. Fixtures start with "cr".
select test.suite('99 req494 close returned');
select test.mk_user('cr_admin', 'admin');
select test.mk_owner('cr_o');
select test.mk_vehicle('R494A', 'cr_o'); select test.mk_vehicle('R494B', 'cr_o'); select test.mk_vehicle('R494C', 'cr_o');
select test.mk_vehicle('R494D', 'cr_o'); select test.mk_vehicle('R494E', 'cr_o'); select test.mk_vehicle('R494F', 'cr_o');
select test.mk_vehicle('R494G', 'cr_o'); select test.mk_vehicle('R494H', 'cr_o'); select test.mk_vehicle('R494I', 'cr_o');
select test.mk_renter('cr_r');
create function test.cr_t(p interval) returns text language sql stable as $$
  select to_char((now() + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
-- six bookings on rent: A a return message, B only a plan to return, C a long rental paid weekly with a return message, D provisional dates
-- with a return message, E not ended yet with a return message, F a return said in a call
select test.mk_booking('CR-A', 'R494A', 'cr_r', test.cr_t(- interval '4 days'), test.cr_t(- interval '2 days'), 'on_rent');
select test.mk_booking('CR-B', 'R494B', 'cr_r', test.cr_t(- interval '4 days'), test.cr_t(- interval '2 days'), 'on_rent');
select test.mk_booking('CR-C', 'R494C', 'cr_r', test.cr_t(- interval '4 days'), test.cr_t(- interval '2 days'), 'on_rent');
select test.mk_booking('CR-D', 'R494D', 'cr_r', test.cr_t(- interval '4 days'), test.cr_t(- interval '2 days'), 'on_rent');
select test.mk_booking('CR-E', 'R494E', 'cr_r', test.cr_t(- interval '1 day'), test.cr_t(interval '60 days'), 'on_rent');
select test.mk_booking('CR-F', 'R494F', 'cr_r', test.cr_t(- interval '4 days'), test.cr_t(- interval '2 days'), 'on_rent');
-- three more, each with a mid-trip message: G only mid-trip words, H mid-trip words then two returns near the end,
-- I a plan in the future tense near the end and a bare "parked"
select test.mk_booking('CR-G', 'R494G', 'cr_r', test.cr_t(- interval '5 days'), test.cr_t(- interval '2 days'), 'on_rent');
select test.mk_booking('CR-H', 'R494H', 'cr_r', test.cr_t(- interval '5 days'), test.cr_t(- interval '2 days'), 'on_rent');
select test.mk_booking('CR-I', 'R494I', 'cr_r', test.cr_t(- interval '5 days'), test.cr_t(- interval '2 days'), 'on_rent');
insert into rolling_rentals (booking_id) values (test.id('booking:CR-C'));
update bookings set dates_provisional = true where id = test.id('booking:CR-D');
create function test.cr_msg(p_booking text, p_body text, p_at interval) returns void language sql as $$
  insert into messages (direction, channel, body, renter_id, booking_id, status, occurred_at)
  values ('inbound', 'sms', p_body, test.id('renter:cr_r'), test.id('booking:' || p_booking), 'received', now() + p_at) $$;
select test.cr_msg('CR-A', 'Hi, I returned the car and left the keys in the lockbox, thanks!', - interval '2 days 1 hour');
select test.cr_msg('CR-B', 'I will return the car tomorrow morning', - interval '1 day');
select test.cr_msg('CR-C', 'I returned the car', - interval '1 day');
select test.cr_msg('CR-D', 'I returned the car', - interval '1 day');
select test.cr_msg('CR-E', 'I returned the car', - interval '1 hour');
select test.cr_msg('CR-G', 'Parked the car at the mall, all good', - interval '4 days');
select test.cr_msg('CR-G', 'I left the keys in the car by mistake, can you help?', - interval '3 days 20 hours');
select test.cr_msg('CR-G', 'Keys are in the car now, found the spare.', - interval '3 days');
select test.cr_msg('CR-H', 'I left the keys in the car while shopping, all fine', - interval '3 days');
select test.cr_msg('CR-H', 'I returned the car to the lot', - interval '2 days 2 hours');
select test.cr_msg('CR-H', 'Keys are back in the lockbox now', - interval '1 day 22 hours');
select test.cr_msg('CR-I', 'I''ll drop the car off in an hour', - interval '2 days 1 hour');
select test.cr_msg('CR-I', 'Going to park the car at your lot tonight', - interval '2 days 30 minutes');
select test.cr_msg('CR-I', 'Parked downtown, running a bit late', - interval '2 days 10 minutes');
select test.cr_msg('CR-I', 'I will return it, the car is parked outside', - interval '1 day 23 hours');
insert into phone_threads (id, number, match_kind, renter_id) values (test.id('cr_thread'), '+14165550177', 'renter', test.id('renter:cr_r'));
insert into phone_activity (thread_id, kind, direction, started_at, booking_id, renter_id, transcript)
values (test.id('cr_thread'), 'call', 'in', now() - interval '1 day 20 hours', test.id('booking:CR-F'), test.id('renter:cr_r'),
  '[{"who":"staff","text":"Has the car been returned?"},{"who":"renter","text":"Yes, I dropped off the car and parked it on the street this morning."}]'::jsonb);

-- ---------------------------------------------------------------- the evidence
select test.eq('evidence: a message that says the car was returned is found, with its source',
  (select ev_source from app.return_evidence(test.id('booking:CR-A'))), 'message');
select test.ok('evidence: its quote and time are the message''s',
  (select ev_quote like 'Hi, I returned the car%' and ev_at < now() - interval '2 days' from app.return_evidence(test.id('booking:CR-A'))));
select test.eq('evidence: a plan to return is not evidence', (select count(*) from app.return_evidence(test.id('booking:CR-B'))), 0::bigint);
select test.eq('evidence: a call transcript is read, and the staff question in it is not',
  (select ev_source || ': ' || left(ev_quote, 12) from app.return_evidence(test.id('booking:CR-F'))), 'call_transcript: Yes, I dropp');
select test.eq('evidence: a mid-trip "parked the car" or "keys in the car" is not the return',
  (select count(*) from app.return_evidence(test.id('booking:CR-G'))), 0::bigint);
select test.eq('evidence: mid-trip words are skipped and the latest statement near the end is taken',
  (select ev_quote from app.return_evidence(test.id('booking:CR-H'))), 'Keys are back in the lockbox now');
select test.eq('evidence: a plan ("I''ll drop", "going to park", "will return") and a bare "parked" are not evidence',
  (select count(*) from app.return_evidence(test.id('booking:CR-I'))), 0::bigint);
select test.ok('skips: weekly payers, provisional dates and a booking not on rent stay active',
  app.close_returned_skips(test.id('booking:CR-C')) and app.close_returned_skips(test.id('booking:CR-D')) and not app.close_returned_skips(test.id('booking:CR-A')));

-- ---------------------------------------------------------------- the job
update program_settings set close_returned_actor = test.id('cr_admin') where id = (app.settings()).id;
create temp table cr_job as select app.job_close_returned(now() + interval '40 days') as r;
-- the job runs at a later time so every fixture is "past its end"; the fixtures' messages stay before it
select test.ok('the job reports what it did', (select r ->> 'result' = 'succeeded' from cr_job));
select test.ok('A with a message: closed as returned, or blocked with the reason and a To do (never left silent)',
  (select status in ('closed', 'blocked') and source = 'message' from return_closures where booking_id = test.id('booking:CR-A')));
select test.ok('A: when it closed, the booking is returned, its history names the source, and on time or late is recorded',
  (select case when rc.status = 'closed' then b.status::text = 'returned' and rc.on_time is not null
                    and exists (select 1 from booking_events e where e.booking_id = b.id and e.kind = 'closed_from_evidence' and e.note like '%message%')
               else exists (select 1 from tasks t where t.task_type = 'close_returned_blocked' and t.related_id is not null and t.booking_id = b.id) end
     from return_closures rc join bookings b on b.id = rc.booking_id where rc.booking_id = test.id('booking:CR-A')));
select test.ok('A: when it closed, the minutes late kept are the ones the return recorded, at the message time',
  (select rc.status <> 'closed' or (rc.minutes_late = b.minutes_late and b.checked_in_at = rc.evidence_at)
     from return_closures rc join bookings b on b.id = rc.booking_id where rc.booking_id = test.id('booking:CR-A')));
select test.eq('G (only mid-trip words) and I (only plans) stay on rent',
  (select string_agg(status::text, ',' order by booking_number) from bookings where booking_number in ('CR-G', 'CR-I')), 'on_rent,on_rent');
select test.eq('B (only a plan) stays on rent', (select status::text from bookings where id = test.id('booking:CR-B')), 'on_rent');
select test.eq('C (long rental paid weekly) stays on rent', (select status::text from bookings where id = test.id('booking:CR-C')), 'on_rent');
select test.eq('D (provisional dates) stays on rent', (select status::text from bookings where id = test.id('booking:CR-D')), 'on_rent');
select test.eq('E (not ended yet) stays on rent', (select status::text from bookings where id = test.id('booking:CR-E')), 'on_rent');
select test.eq('B, C, D and E have no closure record', (select count(*) from return_closures where booking_id in (test.id('booking:CR-B'), test.id('booking:CR-C'), test.id('booking:CR-D'), test.id('booking:CR-E'))), 0::bigint);
select test.ok('F (a call) has its own closure record with the call as the source',
  (select source = 'call_transcript' from return_closures where booking_id = test.id('booking:CR-F')));
select test.eq('the job does not run twice in a day', app.job_close_returned(now() + interval '40 days') ->> 'result', 'already_run');
update program_settings set close_returned_enabled = false where id = (app.settings()).id;
select test.eq('the switch: off, the job does nothing', app.job_close_returned(now() + interval '41 days') ->> 'result', 'off');
update program_settings set close_returned_enabled = true where id = (app.settings()).id;
select test.ok('no browser role runs the job',
  not has_function_privilege('anon', 'app.job_close_returned(timestamptz)', 'execute') and not has_function_privilege('authenticated', 'app.job_close_returned(timestamptz)', 'execute'));
