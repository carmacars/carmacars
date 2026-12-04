-- 99: the booking follow-up (5506, REQ-366) and managers handling live interviews (5507, REQ-565). Fixtures "m5507"; example.test.
select test.suite('99 hiring booking follow-up and manager interviews');
select test.mk_user('m5507_admin', 'admin');
select test.mk_user('m5507_mgr', 'va', 'cs');
select test.mk_user('m5507_mgr2', 'va', 'cs');
select test.mk_user('m5507_hire', 'va', 'cs');
select test.mk_user('m5507_plain', 'va', 'cs');
update staff_profiles set is_manager = true where user_id in (test.id('m5507_mgr'), test.id('m5507_mgr2'));
update app_events set processed_at = now(), process_note = 'test: left by an earlier file' where processed_at is null;
update notification_catalogue set template_html = '<p>{{event_title}} {{event_when}}</p>', template_text = '{{event_title}} {{event_when}}' where code in ('staff_calendar_invite', 'staff_calendar_cancelled');

-- ================================================================ REQ-366: one follow-up
insert into job_applications (role_id, status, full_name, email, phone, invited_at) select id, 'invited', 'M5507 Passed', 'passed@m5507.example.test', '+639170005511', now() - interval '3 days' from hiring_roles where slug = 'va-fleet-operations';
insert into job_applications (role_id, status, full_name, email, phone, invited_at) select id, 'invited', 'M5507 Fresh', 'fresh@m5507.example.test', '+639170005512', now() - interval '5 hours' from hiring_roles where slug = 'va-fleet-operations';
insert into job_applications (role_id, status, full_name, email, phone, invited_at) select id, 'invited', 'M5507 Ai Owed', 'owed@m5507.example.test', '+639170005513', now() - interval '3 days' from hiring_roles where slug = 'va-fleet-operations';
insert into ai_interviews (application_id, role_id, questions, state, expires_at) select a.id, a.role_id, '[]'::jsonb, 'sent', now() + interval '5 days' from job_applications a where a.email = 'owed@m5507.example.test';
insert into ai_interviews (application_id, role_id, questions, state, expires_at, interview_score, recommendation, scored_at, live_call_at, result)
  select a.id, a.role_id, '[]'::jsonb, 'scored', now() + interval '5 days', 90, 'hire', now() - interval '2 days', now() - interval '2 days', '{}'::jsonb from job_applications a where a.email = 'passed@m5507.example.test';
select app.job_hiring(now());
select app.job_hiring(now());
select app.job_hiring(now() + interval '1 day');
select test.eq('a passed applicant who has not booked gets one follow-up, never two',
  (select count(*) from app_events where code = 'applicant_invited' and dedupe_key like '%:followup' and entity_id = (select id from job_applications where email = 'passed@m5507.example.test')), 1::bigint);
select test.eq('a fresh invitation (5 hours) and an applicant still owed the AI interview get none',
  (select count(*) from app_events where code = 'applicant_invited' and dedupe_key like '%:followup' and entity_id in (select id from job_applications where email in ('owed@m5507.example.test'))), 0::bigint);
select test.eq('the fresh one gets none yet', (select count(*) from app_events where dedupe_key like '%:followup' and entity_id = (select id from job_applications where email = 'fresh@m5507.example.test')), 0::bigint);

-- ================================================================ REQ-565: the manager's page and choice
insert into interview_days (day, start_time, end_time, mode, note) values (app.local_date(now()) + 1, '08:00', '20:00', 'video', 'm5507 day');
insert into interview_slots (day_id, starts_at, ends_at) select d.id, now() + interval '30 hours', now() + interval '30 hours 15 minutes' from interview_days d where d.note = 'm5507 day';
insert into job_applications (role_id, status, full_name, email, phone) select id, 'invited', 'M5507 Candidate', 'cand@m5507.example.test', '+639170005514' from hiring_roles where slug = 'va-fleet-operations';
select app.hiring_book((select token from job_applications where email = 'cand@m5507.example.test'), (select s.id from interview_slots s join interview_days d on d.id = s.day_id where d.note = 'm5507 day' limit 1));
create temp table m5507_c as select id from job_applications where email = 'cand@m5507.example.test';
grant all on m5507_c to public;
select test.eq('a manager reads the call: name, role, no email or phone',
  (select (r ->> 'name') || '/' || (r ? 'email')::text || '/' || (r ? 'phone')::text from (select app.door(test.id('m5507_mgr'), 'aal1', 'ops_read', 'manager_interview', jsonb_build_object('id', (select id from m5507_c))) r) x),
  'M5507 Candidate/false/false');
select test.throws('a staff member who is not a manager cannot read it', $$ select app.door(test.id('m5507_plain'), 'aal1', 'ops_read', 'manager_interview', jsonb_build_object('id', (select id from m5507_c))) $$, 'Managers only');
select test.throws('an Admin cannot choose to manage (only a manager)', $$ select app.door(test.id('m5507_admin'), 'aal2', 'ops_do', 'manager_interview_pick', jsonb_build_object('id', (select id from m5507_c), 'manage', true)) $$, 'Only a manager%');
select app.door(test.id('m5507_mgr'), 'aal1', 'ops_do', 'manager_interview_pick', jsonb_build_object('id', (select id from m5507_c), 'manage', true));
select test.eq('the pick is saved and noted on the application', (select (manager_pick = test.id('m5507_mgr'))::text || '/' || (note like '%chose to manage%')::text from job_applications where id = (select id from m5507_c)), 'true/true');
select test.throws('a second manager cannot take the same person', $$ select app.door(test.id('m5507_mgr2'), 'aal1', 'ops_do', 'manager_interview_pick', jsonb_build_object('id', (select id from m5507_c), 'manage', true)) $$, '% has already chosen to manage this person');
select test.throws('and cannot take back another manager''s choice', $$ select app.door(test.id('m5507_mgr2'), 'aal1', 'ops_do', 'manager_interview_pick', jsonb_build_object('id', (select id from m5507_c), 'manage', false)) $$, 'You have not chosen this person');
-- the calendar link: a manager gets the staff page, an Admin the Admin page
select test.eq('the manager''s invite opens the staff page',
  (select regexp_replace(e.url, '^https?://[^/]+', '') from app.staff_calendar_events(now()) e where e.user_id = test.id('m5507_mgr') and e.uid = 'interview-' || (select id from m5507_c) || '@carmacars.ca'),
  '/staff/interview/' || (select id from m5507_c));
select test.eq('the Admin''s invite still opens the Admin page',
  (select regexp_replace(e.url, '^https?://[^/]+', '') from app.staff_calendar_events(now()) e where e.user_id = test.id('m5507_admin') and e.uid = 'interview-' || (select id from m5507_c) || '@carmacars.ca'),
  '/admin/hiring/' || (select id from m5507_c));
update job_applications set status = 'hired', hired_user_id = test.id('m5507_hire') where id = (select id from m5507_c);
select test.eq('hired: the manager who chose is their manager', (select manager_id from staff_profiles where user_id = test.id('m5507_hire')), test.id('m5507_mgr'));
