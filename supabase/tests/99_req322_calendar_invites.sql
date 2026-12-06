-- 99: REQ-322 (5472, Nov 29): shifts, townhalls, interviews and Admin calls on the calendar of everyone in them. A field
-- shift's invite to the person on it, a booked interview's invite to each Admin: one per event, an update only when the
-- time changes, one CANCEL when it is off, nothing before the template is loaded, never digested; the .ics on the email;
-- every staff member has a feed (Sales too), the Admin's feed has the Admin call; a broken invite email goes again.
-- Fixtures "c322".
select test.suite('99 REQ-322: shift and interview invites, one per event; a feed for everyone with the Admin call');
select test.mk_user('c322_admin', 'admin');
select test.mk_user('c322_field', 'field');
select test.mk_user('c322_sales', 'va', 'sales');
update app_events set processed_at = now(), process_note = 'test: left by an earlier file' where processed_at is null;
-- another file of the slice may have loaded the templates (as the deploy does): start from the state right after the migration
update notification_catalogue set template_html = 'templates/' || code || '.html', template_text = 'templates/' || code || '.txt'
 where code in ('staff_calendar_invite', 'staff_calendar_cancelled', 'admin_call_invite', 'staff_townhall_invite');
create function test.c322_last(p_user text, p_uid text) returns calendar_invites language sql stable as $$
  select * from calendar_invites where user_id = test.id(p_user) and uid = p_uid order by created_at desc, seq desc limit 1 $$;
create function test.c322_n(p_user text, p_uid text) returns bigint language sql stable as $$
  select count(*) from calendar_invites where user_id = test.id(p_user) and uid = p_uid $$;
create temp table c322_tpl as select code, template_html, template_text from notification_catalogue where code in ('staff_calendar_invite', 'staff_calendar_cancelled', 'admin_call_invite', 'staff_townhall_invite');

-- ================================================================ 0. no email before its template is loaded
insert into field_shift_slots (starts_at, ends_at, capacity, note) values (now() + interval '2 days', now() + interval '2 days 8 hours', 1, 'c322 slot');
insert into field_shift_plans (slot_id, staff_id, starts_at, ends_at, note)
select id, test.id('c322_field'), starts_at, ends_at, 'c322 plan' from field_shift_slots where note = 'c322 slot';
create temp table c322_plan as select id, 'shift-' || id || '@carmacars.ca' as uid from field_shift_plans where note = 'c322 plan';
select test.eq('the catalogue still holds the file names (as right after a migration)', (select template_html from c322_tpl where code = 'staff_calendar_invite'), 'templates/staff_calendar_invite.html');
select test.eq('so the sweep sends nothing', app.staff_calendar_sweep(now()), 0);
select test.eq('and the shift has no invite yet', test.c322_n('c322_field', (select uid from c322_plan)), 0::bigint);
-- the deploy loads the templates
update notification_catalogue set template_html = '<p>{{event_title}} {{event_when}}</p>', template_text = '{{event_title}} {{event_when}}' where code in ('staff_calendar_invite', 'staff_calendar_cancelled');

-- ================================================================ 1. a shift: one invite, an update on a new time, one cancel
select test.ok('the sweep sends the shift invite', app.staff_calendar_sweep(now()) >= 1);
select test.eq('the person on the shift has a REQUEST, SEQUENCE 0', (test.c322_last('c322_field', (select uid from c322_plan))).method || '/' || (test.c322_last('c322_field', (select uid from c322_plan))).seq, 'REQUEST/0');
select test.eq('the email to that person carries it', (select count(*) from app_events where code = 'staff_calendar_invite' and payload ->> 'recipient_user_id' = test.id('c322_field')::text
  and payload ->> '_ics_id' = (test.c322_last('c322_field', (select uid from c322_plan))).id::text), 1::bigint);
select app.staff_calendar_sweep(now());
select test.eq('a second sweep sends nothing (no spam)', test.c322_n('c322_field', (select uid from c322_plan)), 1::bigint);
update field_shift_plans set note = 'c322 plan, bring the vacuum' where id = (select id from c322_plan);
select test.eq('a new note sends nothing', test.c322_n('c322_field', (select uid from c322_plan)), 1::bigint);
select test.eq('no Admin gets an email per shift (the Admin has the feed)', test.c322_n('c322_admin', (select uid from c322_plan)), 0::bigint);

create temp table c322_ics as select app.calendar_invite_ics((test.c322_last('c322_field', (select uid from c322_plan))).id) as t;
select test.ok('METHOD:REQUEST, the stable UID, SEQUENCE 0', (select t from c322_ics) like '%METHOD:REQUEST%UID:' || (select uid from c322_plan) || E'\r\nSEQUENCE:0%');
select test.ok('Toronto time, at the shift''s start', (select t from c322_ics) like '%DTSTART;TZID=America/Toronto:' || app.ics_local((select starts_at from field_shift_plans where id = (select id from c322_plan))) || '%');
select test.ok('the person is the attendee', (select t from c322_ics) like '%ATTENDEE;%mailto:c322_field@example.test%');
select test.ok('no line is longer than 75 octets', not exists (select 1 from regexp_split_to_table((select t from c322_ics), E'\r\n') l where octet_length(l) > 75));

-- the trigger: a new time goes out at once, as an update of the same event
update field_shift_plans set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' where id = (select id from c322_plan);
select test.eq('a new time: SEQUENCE 1, same UID', (test.c322_last('c322_field', (select uid from c322_plan))).method || '/' || (test.c322_last('c322_field', (select uid from c322_plan))).seq, 'REQUEST/1');
select test.ok('the email says it is an update', (select (payload ->> 'is_update')::boolean and payload ->> 'invite_subject' like 'New time: Field shift, %' from app_events
  where code = 'staff_calendar_invite' and payload ->> '_ics_id' = (test.c322_last('c322_field', (select uid from c322_plan))).id::text));
update field_shift_plans set cancelled_at = now(), cancelled_by = test.id('c322_admin') where id = (select id from c322_plan);
select test.eq('cancelled: one CANCEL, SEQUENCE 2', (test.c322_last('c322_field', (select uid from c322_plan))).method || '/' || (test.c322_last('c322_field', (select uid from c322_plan))).seq, 'CANCEL/2');
select test.ok('its .ics is METHOD:CANCEL, STATUS:CANCELLED', app.calendar_invite_ics((test.c322_last('c322_field', (select uid from c322_plan))).id) like '%METHOD:CANCEL%STATUS:CANCELLED%');
select app.staff_calendar_sweep(now());
select test.eq('and only one', test.c322_n('c322_field', (select uid from c322_plan)), 3::bigint);

-- a shift more than 14 days ahead waits (a standing shift made weeks ahead does not flood the inbox)
insert into field_shift_slots (starts_at, ends_at, capacity, note) values (now() + interval '20 days', now() + interval '20 days 6 hours', 1, 'c322 far');
insert into field_shift_plans (slot_id, staff_id, starts_at, ends_at, note) select id, test.id('c322_field'), starts_at, ends_at, 'c322 far' from field_shift_slots where note = 'c322 far';
select test.eq('a shift 20 days ahead has no invite yet', (select count(*) from calendar_invites where uid = 'shift-' || (select id from field_shift_plans where note = 'c322 far') || '@carmacars.ca'), 0::bigint);
select app.staff_calendar_sweep(now() + interval '7 days');
select test.eq('it goes once it is 14 days away', (select count(*) from calendar_invites where uid = 'shift-' || (select id from field_shift_plans where note = 'c322 far') || '@carmacars.ca'), 1::bigint);

-- ================================================================ 2. an interview call: each Admin gets it
insert into interview_days (day, start_time, end_time, mode, note) values (app.local_date(now()) + 3, '08:00', '20:00', 'video', 'c322 day');
insert into interview_slots (day_id, starts_at, ends_at) select d.id, now() + interval '70 hours', now() + interval '70 hours 15 minutes' from interview_days d where d.note = 'c322 day';
insert into interview_slots (day_id, starts_at, ends_at) select d.id, now() + interval '72 hours', now() + interval '72 hours 15 minutes' from interview_days d where d.note = 'c322 day';
insert into job_applications (role_id, status, full_name, email, phone) select id, 'invited', 'Cara Calendar', 'cand@c322.example.test', '+14165550188' from hiring_roles where slug = 'va-fleet-operations';
select app.hiring_book((select token from job_applications where email = 'cand@c322.example.test'),
  (select s.id from interview_slots s join interview_days d on d.id = s.day_id where d.note = 'c322 day' order by s.starts_at limit 1));
create temp table c322_app as select id, 'interview-' || id || '@carmacars.ca' as uid from job_applications where email = 'cand@c322.example.test';
select test.eq('booked', (select status from job_applications where id = (select id from c322_app)), 'booked');
select test.eq('the Admin has the interview invite at once', (test.c322_last('c322_admin', (select uid from c322_app))).kind || '/' || (test.c322_last('c322_admin', (select uid from c322_app))).method, 'interview_staff/REQUEST');
-- test staff are fenced from interview invites (5474), so an Admin another file left as test staff gets none
select test.ok('every active Admin has it', not exists (select 1 from app.admin_call_invitees() i where not app.staff_is_test(i.user_id) and not exists (select 1 from calendar_invites x where x.user_id = i.user_id and x.uid = (select uid from c322_app))));
select test.eq('the applicant still has their own invite', (select count(*) from calendar_invites where application_id = (select id from c322_app) and kind = 'interview' and method = 'REQUEST'), 1::bigint);
select test.eq('no staff member who is not an Admin gets it', test.c322_n('c322_sales', (select uid from c322_app)), 0::bigint);
select test.ok('the subject names the call and its time', (select payload ->> 'invite_subject' like 'Interview call: Cara, %' from app_events where code = 'staff_calendar_invite'
  and payload ->> '_ics_id' = (test.c322_last('c322_admin', (select uid from c322_app))).id::text));
select test.ok('the applicant''s full name is not in the Admin''s invite', position('Cara Calendar' in app.calendar_invite_ics((test.c322_last('c322_admin', (select uid from c322_app))).id)) = 0);
-- moved to the other slot: an update
update job_applications set slot_id = (select s.id from interview_slots s join interview_days d on d.id = s.day_id where d.note = 'c322 day' order by s.starts_at desc limit 1) where id = (select id from c322_app);
select test.eq('a moved call: SEQUENCE 1', (test.c322_last('c322_admin', (select uid from c322_app))).seq, 1);
update job_applications set status = 'withdrawn' where id = (select id from c322_app);
select test.eq('withdrawn: the Admin''s CANCEL', (test.c322_last('c322_admin', (select uid from c322_app))).method || '/' || (test.c322_last('c322_admin', (select uid from c322_app))).seq, 'CANCEL/2');

-- ================================================================ 3. the email: on its own, the .ics attached
select app.process_events(100000);
create temp table c322_out as select o.* from notification_outbox o where o.recipient_user_id = test.id('c322_admin') and o.code in ('staff_calendar_invite', 'staff_calendar_cancelled');
select test.ok('the Admin''s invite emails are in the outbox', (select count(*) from c322_out) >= 3);
select test.eq('both emails were built with no variable missing',
  (select count(*) from unnest(array['staff_calendar_invite', 'staff_calendar_cancelled']) c
    where exists (select 1 from notification_outbox o where o.code = c and o.recipient_user_id = test.id('c322_admin') and o.missing_variables = '{}')), 2::bigint);
select test.eq('none was put in a digest', (select count(*) from staff_email_digest_items i where i.outbox_id in (select id from c322_out)), 0::bigint);
select test.ok('never in the staff digest', app.staff_email_own('staff_calendar_invite') and app.staff_email_own('staff_calendar_cancelled'));
select test.ok('the invite carries text/calendar METHOD:REQUEST', exists (select 1 from c322_out o where o.code = 'staff_calendar_invite'
  and app.outbox_inline_files(o.id) #>> '{0,content_type}' = 'text/calendar; method=REQUEST; charset=UTF-8' and app.outbox_inline_files(o.id) #>> '{0,filename}' = 'carmacars-interview.ics'));
select test.ok('the cancel carries METHOD:CANCEL', exists (select 1 from c322_out o where o.code = 'staff_calendar_cancelled' and app.outbox_inline_files(o.id) #>> '{0,content}' like 'BEGIN:VCALENDAR%METHOD:CANCEL%'));
select test.ok('a shift invite file is named for the shift', exists (select 1 from notification_outbox o where o.recipient_user_id = test.id('c322_field') and o.code = 'staff_calendar_invite'
  and app.outbox_inline_files(o.id) #>> '{0,filename}' = 'carmacars-shift.ics'));
-- (read from the job's definition: running the townhall job here would build the Admin call deck other files check)
select test.ok('the townhall job runs the sweep', pg_get_functiondef('app.job_townhall_pre5474(timestamptz)'::regprocedure) like '%app.staff_calendar_sweep(p_now)%'
  and pg_get_functiondef('app.job_townhall_pre5670(timestamptz)'::regprocedure) like '%app.calendar_invites_resend_broken()%');

-- ================================================================ 4. the feed: everyone, and the Admin call
select test.eq('Sales has a feed now (mine)', array_to_string(app.shift_feed_scopes(test.id('c322_sales')), ','), 'mine');
select test.eq('the Admin keeps one (all)', array_to_string(app.shift_feed_scopes(test.id('c322_admin')), ','), 'all');
select test.eq('field staff keep theirs (mine)', array_to_string(app.shift_feed_scopes(test.id('c322_field')), ','), 'mine');
select app.shift_feed_set(test.id('c322_sales'), '{"scope":"mine","action":"create"}');
select app.shift_feed_set(test.id('c322_admin'), '{"scope":"all","action":"create"}');
create temp table c322_feed as select
  app.shift_feed_ics((select token from shift_feeds where user_id = test.id('c322_sales') and revoked_at is null)) as sales_ics,
  app.shift_feed_ics((select token from shift_feeds where user_id = test.id('c322_admin') and revoked_at is null)) as admin_ics;
select test.ok('the Sales feed has the townhall', (select sales_ics from c322_feed) like '%UID:townhall-%' and (select sales_ics from c322_feed) like '%X-WR-CALNAME:My CarmaCars calendar%');
select test.ok('but no Admin call and no interview', position('UID:admin-call-' in (select sales_ics from c322_feed)) = 0 and position('UID:interview-' in (select sales_ics from c322_feed)) = 0);
select test.eq('the Admin''s feed has the next 8 Admin calls', (select count(*) from regexp_matches((select admin_ics from c322_feed), 'UID:admin-call-[0-9]{8}@carmacars\.ca', 'g')), 8::bigint);
select test.ok('the first at the Admin call''s time', (select admin_ics from c322_feed) like '%UID:admin-call-' || to_char(app.admin_call_next(now()) at time zone 'America/Toronto', 'YYYYMMDD') || '@carmacars.ca%'
  and (select admin_ics from c322_feed) like '%DTSTART;TZID=America/Toronto:' || app.ics_local(app.admin_call_next(now())) || '%');
select test.ok('and its call page', (select admin_ics from c322_feed) like '%LOCATION:' || app.admin_call_page() || '%');
select test.ok('the Admin''s feed still has townhalls', (select admin_ics from c322_feed) like '%UID:townhall-%');
select test.ok('no feed line is longer than 75 octets', not exists (select 1 from regexp_split_to_table((select admin_ics from c322_feed), E'\r\n') l where octet_length(l) > 75));
select app.shift_feed_set(test.id('c322_sales'), '{"scope":"mine","action":"revoke"}');
select test.eq('a turned-off feed answers nothing', app.shift_feed_ics((select token from shift_feeds where user_id = test.id('c322_sales') order by created_at desc limit 1)), null::text);

-- ================================================================ 5. an invite that went out with a file name for a body goes again
insert into messages (direction, channel, template_code, subject, body, to_address, user_id)
values ('outbound', 'email', 'admin_call_invite', 'Weekly Admin call: your calendar invite', 'templates/admin_call_invite.txt', 'c322_admin@example.test', test.id('c322_admin'));
create temp table c322_ac as select coalesce(max(seq), -1) as seq from calendar_invites where user_id = test.id('c322_admin') and kind = 'admin_call';
select test.eq('not before its template is loaded (5474)', app.calendar_invites_resend_broken(), 0);
update notification_catalogue set template_html = '<p>{{first_name}}</p>', template_text = '{{first_name}}' where code in ('admin_call_invite', 'staff_townhall_invite');
select test.ok('the broken Admin call invite goes again', app.calendar_invites_resend_broken() >= 1);
select test.eq('once only: a newer invite exists now', app.calendar_invites_resend_broken(), 0);
select test.eq('as the next SEQUENCE of the Admin''s Admin call', (select max(seq) from calendar_invites where user_id = test.id('c322_admin') and kind = 'admin_call'), (select seq from c322_ac) + 1);

-- ================================================================ 6. 5474: test accounts fenced, 14 days ahead, 20 a person a run
insert into users (id, email, full_name) values (test.id('c322_vfield'), 'verify-c322field@carmacars.ca', 'Verify C322');
insert into user_roles (user_id, role) values (test.id('c322_vfield'), 'field');
insert into staff_profiles (user_id, staff_type, field_function) values (test.id('c322_vfield'), 'field', 'driver_detailer');
insert into field_shift_slots (starts_at, ends_at, capacity, note) values (now() + interval '3 days', now() + interval '3 days 4 hours', 1, 'c322 vslot');
insert into field_shift_plans (slot_id, staff_id, starts_at, ends_at, note) select id, test.id('c322_vfield'), starts_at, ends_at, 'c322 vplan' from field_shift_slots where note = 'c322 vslot';
select test.eq('a test staff member gets no shift invite', (select count(*) from calendar_invites where user_id = test.id('c322_vfield')), 0::bigint);
insert into interview_slots (day_id, starts_at, ends_at) select d.id, now() + interval '74 hours', now() + interval '74 hours 15 minutes' from interview_days d where d.note = 'c322 day';
insert into job_applications (role_id, status, full_name, email, phone) select id, 'invited', 'Tess Test', 'c322-applicant@resend.dev', '+14165550189' from hiring_roles where slug = 'va-fleet-operations';
select app.hiring_book((select token from job_applications where email = 'c322-applicant@resend.dev'),
  (select s.id from interview_slots s join interview_days d on d.id = s.day_id where d.note = 'c322 day' order by s.starts_at desc limit 1));
select test.eq('a test applicant''s call sends the Admins nothing', (select count(*) from calendar_invites where kind = 'interview_staff'
  and uid = 'interview-' || (select id from job_applications where email = 'c322-applicant@resend.dev') || '@carmacars.ca'), 0::bigint);
insert into interview_days (day, start_time, end_time, mode, note) values (app.local_date(now()) + 20, '08:00', '20:00', 'video', 'c322 far day');
insert into interview_slots (day_id, starts_at, ends_at) select d.id, now() + interval '20 days', now() + interval '20 days 15 minutes' from interview_days d where d.note = 'c322 far day';
insert into job_applications (role_id, status, full_name, email, phone) select id, 'invited', 'Fay Far', 'far@c322.example.test', '+14165550190' from hiring_roles where slug = 'va-fleet-operations';
select app.hiring_book((select token from job_applications where email = 'far@c322.example.test'), (select s.id from interview_slots s join interview_days d on d.id = s.day_id where d.note = 'c322 far day'));
select test.eq('an interview 20 days ahead waits for the Admins', (select count(*) from calendar_invites where kind = 'interview_staff' and uid = 'interview-' || (select id from job_applications where email = 'far@c322.example.test') || '@carmacars.ca'), 0::bigint);
insert into field_shift_slots (starts_at, ends_at, capacity, note) select now() + make_interval(days => 1, hours => 6 * g), now() + make_interval(days => 1, hours => 6 * g + 2), 1, 'c322 cap' from generate_series(1, 25) g;
insert into field_shift_plans (slot_id, staff_id, starts_at, ends_at, note) select id, test.id('c322_field'), starts_at, ends_at, 'c322 cap' from field_shift_slots where note = 'c322 cap';
select test.eq('25 new shifts at once: 20 invites in the first run', (select count(*) from calendar_invites c join field_shift_plans pl on c.uid = 'shift-' || pl.id || '@carmacars.ca' where pl.note = 'c322 cap'), 20::bigint);
select app.staff_calendar_sweep(now());
select test.eq('the other 5 on the next run', (select count(*) from calendar_invites c join field_shift_plans pl on c.uid = 'shift-' || pl.id || '@carmacars.ca' where pl.note = 'c322 cap'), 25::bigint);

-- ================================================================ cleanup
-- nothing this file made waits to be sent or sits in a calendar for the files after it (they claim the outbox too)
delete from notification_outbox where code in ('staff_calendar_invite', 'staff_calendar_cancelled')
   or recipient_user_id in (test.id('c322_admin'), test.id('c322_field'), test.id('c322_sales'));
delete from notifications where code in ('staff_calendar_invite', 'staff_calendar_cancelled');
delete from calendar_invites where kind in ('shift', 'interview_staff');
delete from field_shift_plans where note like 'c322%';
delete from field_shift_slots where note like 'c322%';
-- messages are append-only: a later good copy makes the broken one no longer the Admin's latest
insert into messages (direction, channel, template_code, subject, body, to_address, user_id)
values ('outbound', 'email', 'admin_call_invite', 'Weekly Admin call: updated calendar invite', 'Weekly Admin call (test copy)', 'c322_admin@example.test', test.id('c322_admin'));
update notification_catalogue c set template_html = t.template_html, template_text = t.template_text from c322_tpl t where t.code = c.code;
delete from calendar_invites where application_id in (select id from c322_app) or uid in (select uid from c322_app);
delete from job_applications where id in (select id from c322_app) or email in ('c322-applicant@resend.dev', 'far@c322.example.test');
delete from interview_slots where day_id in (select id from interview_days where note in ('c322 day', 'c322 far day'));
delete from interview_days where note in ('c322 day', 'c322 far day');
