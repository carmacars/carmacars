-- 99: REQ-541 (migration 5470): a resignation emails the Admin at once; the outbox claim keeps why an Admin email goes on
-- its own, so the daily digest goes out at 7:00 after an urgent email went the same day and the cap of 3 urgent emails an
-- hour holds; the deploy's self-check (app.admin_alert_check) fails on each broken Admin alert path, and the lines held
-- before the fix (5471) are a warning and go at the next run. Fixtures "aon_".
select test.suite('99 req541 admin alerts on: resignation at once, digest after urgent, deploy self-check');
update app_events set processed_at = now(), process_note = 'test: left by an earlier file' where processed_at is null;
select test.mk_user('aon_admin', 'admin');
select test.mk_user('aon_field', 'field', null, 'driver');
update staff_profiles set started_on = app.today() - 200 where user_id = test.id('aon_field');

-- ================================================================ 1. a resignation emails the Admin at once
select app.door(test.id('aon_field'), 'aal1', 'ops_do', 'staff_resign', jsonb_build_object('last_day', app.today() + 7, 'reason', 'Aon test'));
select app.process_events();
select test.eq('the resignation goes to the Admin at once, not into the digest',
  (select o.status || ':' || coalesce(o.status_reason, '') from notification_outbox o where o.code = 'staff_resignation_received' and o.recipient_user_id = test.id('aon_admin')),
  'queued:urgent');
select app.staff_resign_withdraw(test.id('aon_field'), jsonb_build_object('user_id', test.id('aon_field')));
select app.process_events();
select test.eq('so does its withdrawal',
  (select o.status || ':' || coalesce(o.status_reason, '') from notification_outbox o where o.code = 'staff_resignation_withdrawn' and o.recipient_user_id = test.id('aon_admin')),
  'queued:urgent');

-- ================================================================ 2. the claim keeps 'urgent'
-- the claim takes urgent rows first (app.outbox_urgent), with the production batch of 20 (send-outbox BATCH) and the other
-- due rows earlier files left in the queue
-- Dec 4 CI (db 2/6): with more than 20 due rows of other files ahead of it the batch never reached this row. Those rows
-- wait a day while this file claims, and get their send_after back after.
create temp table aon_parked as select o.id, o.send_after from notification_outbox o
 where o.status = 'queued' and o.send_after <= now() and not (o.code = 'staff_resignation_received' and o.recipient_user_id = test.id('aon_admin'));
update notification_outbox o set send_after = now() + interval '1 day' from aon_parked p where p.id = o.id;
create temp table aon_claimed as select * from app.outbox_claim(20);
update notification_outbox o set send_after = p.send_after from aon_parked p where p.id = o.id;
select test.ok('the claim took the urgent row', exists (select 1 from notification_outbox o where o.code = 'staff_resignation_received'
  and o.recipient_user_id = test.id('aon_admin') and o.status = 'sending'));
select test.eq('and kept why it goes on its own', (select o.status_reason from notification_outbox o where o.code = 'staff_resignation_received' and o.recipient_user_id = test.id('aon_admin')), 'urgent');
-- the rows this file's claim took and are not its own go back as they were
update notification_outbox o set status = 'queued', locked_at = null, attempts = greatest(o.attempts - 1, 0)
 where o.status = 'sending' and o.id in (select c.id from aon_claimed c) and not (o.code = 'staff_resignation_received' and o.recipient_user_id = test.id('aon_admin'));

-- ================================================================ 3. the daily digest goes after an urgent email the same day
create temp table aon_t as select ((app.today() + 1)::timestamp + time '07:05') at time zone 'America/Toronto' as at7,
                                  ((app.today() + 1)::timestamp + time '00:30') at time zone 'America/Toronto' as at0;
-- an urgent "needs you now" email that went at 00:30, as production records it after sending
insert into notification_outbox (code, category, priority, audience, recipient_user_id, to_address, to_name, payload, dedupe_key, status, status_reason, send_after, created_at, sent_at)
values ('staff_digest_hourly', 'transactional', 2, 'staff_admin', test.id('aon_admin'), 'aon_admin@example.test', 'Aon', '{}'::jsonb,
        'admin_now|aon|' || test.id('aon_admin'), 'sent', null, (select at0 from aon_t), (select at0 from aon_t), (select at0 from aon_t));
insert into staff_email_digest_items (user_id, audience, code, line, url, created_at)
values (test.id('aon_admin'), 'staff_admin', 'staff_review_received', 'Aon line', null, (select at0 from aon_t) - interval '1 hour');
select app.admin_email_digests((select at7 from aon_t));
select test.eq('at 7:00 the daily digest goes, though an urgent email went at 00:30',
  (select count(*) from notification_outbox where recipient_user_id = test.id('aon_admin') and dedupe_key like 'staff\_digest\_hourly|%'), 1::bigint);
select test.ok('with the waiting line', (select payload::text like '%Aon line%' from notification_outbox where recipient_user_id = test.id('aon_admin') and dedupe_key like 'staff\_digest\_hourly|%'));
select test.eq('once a day', app.admin_email_digests((select at7 from aon_t) + interval '2 hours'), 0);

-- ================================================================ 4. the deploy's self-check
create temp table aon_cron as select to_regclass('cron.job') is null as made;
do $$ begin
  if to_regclass('cron.job') is null then
    create schema if not exists cron;
    create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text, active boolean default true);
  end if;
end $$;
insert into cron.job (jobname, schedule, command, active) select 'carmacars-send-outbox', '* * * * *', 'select 1', true
 where not exists (select 1 from cron.job where jobname = 'carmacars-send-outbox');
-- a row sent a minute ago: the outbox is moving
insert into notification_outbox (code, category, priority, audience, recipient_user_id, to_address, to_name, payload, dedupe_key, status, send_after, created_at, sent_at)
values ('staff_digest_hourly', 'transactional', 3, 'staff_admin', test.id('aon_admin'), 'aon_admin@example.test', 'Aon', '{}'::jsonb,
        'aon_sent_now', 'sent', now() - interval '2 minutes', now() - interval '2 minutes', now() - interval '1 minute');
-- the digest lines other files left go first (a working path sends them)
select app.admin_email_digests(app.local_midnight(app.today()) + interval '1 day' + interval '7 hours 5 minutes');
update staff_email_digest_items set digested_at = now() where digested_at is null and created_at < now() - interval '31 hours';
select test.eq('a working path: ok', app.admin_alert_check(10) -> 'keys', '[]'::jsonb);
select test.ok('it says how many Admins get the emails', (app.admin_alert_check(10) ->> 'admins')::integer >= 1);

update cron.job set active = false where jobname = 'carmacars-send-outbox';
select test.ok('the sender job paused: not ok', app.admin_alert_check(10) -> 'keys' ? 'no_sender_job' and not (app.admin_alert_check(10) ->> 'ok')::boolean);
update cron.job set active = true where jobname = 'carmacars-send-outbox';

-- due email waiting and nothing sent (an hour later, the sent row is out of the window)
insert into notification_outbox (code, category, priority, audience, recipient_user_id, to_address, to_name, payload, dedupe_key, status, send_after)
values ('staff_digest_hourly', 'transactional', 3, 'staff_admin', test.id('aon_admin'), 'aon_admin@example.test', 'Aon', '{}'::jsonb,
        'aon_due', 'queued', now() - interval '20 minutes');
select test.ok('due email and nothing sent in 10 minutes: not ok', app.admin_alert_check(10, now() + interval '1 hour') -> 'keys' ? 'outbox_stalled');
select test.ok('due email while the outbox sends: ok on that point', not (app.admin_alert_check(10) -> 'keys' ? 'outbox_stalled'));
update notification_outbox set status = 'skipped', status_reason = 'test: done' where dedupe_key = 'aon_due';

-- an Admin's digest line held past its digest
insert into staff_email_digest_items (user_id, audience, code, line, url, created_at)
values (test.id('aon_admin'), 'staff_admin', 'staff_review_received', 'Aon held line', null, now());
select test.ok('a digest line held 40 hours: not ok', app.admin_alert_check(10, now() + interval '40 hours') -> 'keys' ? 'digest_held');
update staff_email_digest_items set digested_at = now() where line = 'Aon held line';

-- 5471: a line held from before the digest fix is the old backlog: a warning, never a failure, and it goes at the next
-- digest run whatever the hour
-- a database with nothing held when 5471 ran (this one) has no cut: no backlog path, the 7:00 gate for every line
select test.ok('no lines held at migration time: no cut', app.admin_digest_backlog_cut() is null);
-- production had lines held since Nov 25: the cut is when 5471 ran (here: now, put back after)
create temp table aon_cutdef as select pg_get_functiondef('app.admin_digest_backlog_cut()'::regprocedure) as d;
do $d$ begin execute format($f$create or replace function app.admin_digest_backlog_cut() returns timestamptz language sql immutable
  set search_path = public, app, pg_temp as $q$ select %L::timestamptz $q$ $f$, now()); end $d$;
select test.mk_user('aon_admin3', 'admin');
insert into staff_email_digest_items (user_id, audience, code, line, url, created_at)
values (test.id('aon_admin3'), 'staff_admin', 'staff_review_received', 'Aon backlog line', null, app.admin_digest_backlog_cut() - interval '2 days');
select test.ok('the old backlog does not fail the check', not (app.admin_alert_check(10) -> 'keys' ? 'digest_held'));
select test.ok('it is named as a warning', (app.admin_alert_check(10) ->> 'digest_backlog')::integer >= 1
  and jsonb_array_length(app.admin_alert_check(10) -> 'warnings') >= 1);
select app.admin_email_digests(((app.today() + 2)::timestamp + time '03:00') at time zone 'America/Toronto');
select test.ok('the backlog goes at the next run, at 3:00 too', (select digested_at is not null from staff_email_digest_items where line = 'Aon backlog line'));
select test.ok('in a digest of its own key', exists (select 1 from notification_outbox where recipient_user_id = test.id('aon_admin3') and dedupe_key like 'staff\_digest\_hourly|%'));
select test.eq('then no warning', (app.admin_alert_check(10) ->> 'digest_backlog')::integer, 0);
do $d$ begin execute (select d from aon_cutdef); end $d$;
select test.ok('the cut is put back', app.admin_digest_backlog_cut() is null);
select test.eq('the cut is the server''s only', has_function_privilege('authenticated', 'app.admin_digest_backlog_cut()', 'execute'), false);

-- no Admin gets alert emails
create temp table aon_admins as select u.id, u.staff_email_digest from users u where exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'admin');
update users set staff_email_digest = 'off' where id in (select id from aon_admins);
select test.ok('every Admin''s alert emails off: not ok', app.admin_alert_check(10) -> 'keys' ? 'no_admin');
update users u set staff_email_digest = a.staff_email_digest from aon_admins a where a.id = u.id;

-- no scheduler at all
alter table cron.job rename to job_aon;
select test.ok('no pg_cron: not ok', app.admin_alert_check(10) -> 'keys' ? 'no_scheduler');
alter table cron.job_aon rename to job;
select test.ok('each problem is named in words', jsonb_array_length(app.admin_alert_check(10, now() + interval '1 hour') -> 'problems') = jsonb_array_length(app.admin_alert_check(10, now() + interval '1 hour') -> 'keys'));

-- put the scheduler back as this file found it
delete from cron.job where jobname = 'carmacars-send-outbox' and command = 'select 1';
do $$ begin if (select made from aon_cron) then drop schema cron cascade; end if; end $$;

select test.ok('the check is the server''s only', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname = 'admin_alert_check' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));
