-- 99: REQ-564 (5651): every calendar invite event is kept for the company Google Calendar once it is connected. Fixtures start with "ac".
select test.suite('99 REQ-564 admin calendar');

select test.mk_user('ac_a', 'admin');
select test.mk_user('ac_b', 'admin');
update calendar_google_link set status = 'not_connected';
insert into calendar_invites (kind, user_id, uid, seq, method, starts_at, ends_at, rrule, summary, attendee_email)
select 'townhall', test.id('ac_a'), 'ac-town@carmacars.ca', 0, 'REQUEST', now() + interval '3 days', now() + interval '3 days 1 hour', 'FREQ=WEEKLY;BYDAY=TH', 'Town hall', 'ac_a@example.test';
insert into calendar_invites (kind, user_id, uid, seq, method, starts_at, ends_at, rrule, summary, attendee_email)
select 'townhall', test.id('ac_b'), 'ac-town@carmacars.ca', 0, 'REQUEST', now() + interval '3 days', now() + interval '3 days 1 hour', 'FREQ=WEEKLY;BYDAY=TH', 'Town hall', 'ac_b@example.test';

select test.eq('not connected: nothing is listed and no job is due', app.admin_calendar_refresh() || '/' || (select count(*) from admin_calendar_events where uid like 'ac-%'), '0/0');
select test.eq('not connected: the read says so and sends nothing', (public.server_admin_calendar_due() ->> 'connected') || '/' || jsonb_array_length(public.server_admin_calendar_due() -> 'events'), 'false/0');

update calendar_google_link set status = 'connected', calendar_id = 'primary';
select test.ok('connected: the event is listed and due', app.admin_calendar_refresh() >= 1);
select test.eq('one row for the UID, not one a person', (select count(*) || '/' || max(state) || '/' || bool_or(cancelled)::text from admin_calendar_events where uid = 'ac-town@carmacars.ca'), '1/due/false');
select test.eq('the job reads it with its rule and hash', (select e ->> 'rrule' || '/' || (e ->> 'hash' is not null) from jsonb_array_elements(public.server_admin_calendar_due() -> 'events') e where e ->> 'uid' = 'ac-town@carmacars.ca'), 'FREQ=WEEKLY;BYDAY=TH/true');

select public.server_admin_calendar_done(jsonb_build_object('uid', 'ac-town@carmacars.ca', 'ok', true, 'hash', (select content_hash from admin_calendar_events where uid = 'ac-town@carmacars.ca')));
select app.admin_calendar_refresh();
select test.eq('done stays done when nothing changed', (select state from admin_calendar_events where uid = 'ac-town@carmacars.ca'), 'done');

-- a new time: due again
insert into calendar_invites (kind, user_id, uid, seq, method, starts_at, ends_at, rrule, summary, attendee_email)
select 'townhall', test.id('ac_a'), 'ac-town@carmacars.ca', 1, 'REQUEST', now() + interval '4 days', now() + interval '4 days 1 hour', 'FREQ=WEEKLY;BYDAY=FR', 'Town hall', 'ac_a@example.test';
select app.admin_calendar_refresh();
select test.eq('a moved event is due again', (select state || '/' || rrule from admin_calendar_events where uid = 'ac-town@carmacars.ca'), 'due/FREQ=WEEKLY;BYDAY=FR');
select public.server_admin_calendar_done(jsonb_build_object('uid', 'ac-town@carmacars.ca', 'ok', false, 'error', 'Google refused'));
select test.eq('a failed copy is kept with its reason, and tried again later', (select state || '/' || attempts || '/' || error from admin_calendar_events where uid = 'ac-town@carmacars.ca'), 'failed/1/Google refused');
update admin_calendar_events set synced_at = now() - interval '31 minutes' where uid = 'ac-town@carmacars.ca';
select app.admin_calendar_refresh();
select test.eq('after 30 minutes it is due again', (select state from admin_calendar_events where uid = 'ac-town@carmacars.ca'), 'due');

-- one attendee cancels, the other is still going: still on the calendar. Both cancel: cancelled.
insert into calendar_invites (kind, user_id, uid, seq, method, starts_at, ends_at, rrule, summary, attendee_email)
select 'townhall', test.id('ac_b'), 'ac-town@carmacars.ca', 1, 'CANCEL', now() + interval '3 days', now() + interval '3 days 1 hour', 'FREQ=WEEKLY;BYDAY=TH', 'Town hall', 'ac_b@example.test';
select app.admin_calendar_refresh();
select test.eq('one attendee left: not cancelled', (select cancelled::text from admin_calendar_events where uid = 'ac-town@carmacars.ca'), 'false');
insert into calendar_invites (kind, user_id, uid, seq, method, starts_at, ends_at, rrule, summary, attendee_email)
select 'townhall', test.id('ac_a'), 'ac-town@carmacars.ca', 2, 'CANCEL', now() + interval '4 days', now() + interval '4 days 1 hour', 'FREQ=WEEKLY;BYDAY=FR', 'Town hall', 'ac_a@example.test';
select app.admin_calendar_refresh();
select test.eq('every attendee cancelled: cancelled and due', (select cancelled || '/' || state from admin_calendar_events where uid = 'ac-town@carmacars.ca'), 'true/due');

-- a cancel of an event that never reached the calendar is not listed
insert into calendar_invites (kind, user_id, uid, seq, method, starts_at, ends_at, summary, attendee_email)
select 'townhall', test.id('ac_a'), 'ac-never@carmacars.ca', 0, 'CANCEL', now() + interval '5 days', now() + interval '5 days 1 hour', 'Never', 'ac_a@example.test';
select app.admin_calendar_refresh();
select test.eq('an unknown cancel is not listed', (select count(*) from admin_calendar_events where uid = 'ac-never@carmacars.ca'), 0::bigint);

select test.ok('the jobs tick runs the meet job while an event waits', (app.server_jobs_due() ->> 'meet')::boolean);
select test.ok('the functions are for the server only', not has_function_privilege('authenticated', 'public.server_admin_calendar_due()', 'execute') and has_function_privilege('service_role', 'public.server_admin_calendar_due()', 'execute'));
update calendar_google_link set status = 'not_connected';
