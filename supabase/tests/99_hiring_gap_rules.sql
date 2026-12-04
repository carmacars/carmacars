-- 99: hiring gap rules (5504): the evening reminder is on (REQ-369), every role's call is confirmed within 12 hours (REQ-396),
-- no function alert for a Sales hire (REQ-505), managers get the interview invite (REQ-565), Sales books the Wednesday call when it
-- is not hired by itself (REQ-674). Fixtures "g5504"; every address is example.test.
select test.suite('99 hiring gap rules');
select test.mk_user('g5504_admin', 'admin');
select test.mk_user('g5504_mgr', 'va', 'cs');
update staff_profiles set is_manager = true where user_id = test.id('g5504_mgr');
update app_events set processed_at = now(), process_note = 'test: left by an earlier file' where processed_at is null;
update notification_catalogue set template_html = '<p>{{event_title}} {{event_when}}</p>', template_text = '{{event_title}} {{event_when}}' where code in ('staff_calendar_invite', 'staff_calendar_cancelled');

-- ================================================================ REQ-369
select test.eq('the evening reminder defaults to on', (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'hiring_evening_reminder'), 'true');
select test.eq('and is on', (select hiring_evening_reminder from program_settings limit 1), true);

-- ================================================================ REQ-396 and REQ-565: an in-person role's booked call
insert into interview_days (day, start_time, end_time, mode, note) values (app.local_date(now()) + 1, '08:00', '20:00', 'phone', 'g5504 day');
insert into interview_slots (day_id, starts_at, ends_at) select d.id, now() + interval '20 hours', now() + interval '20 hours 15 minutes' from interview_days d where d.note = 'g5504 day';
insert into job_applications (role_id, status, full_name, email, phone) select id, 'invited', 'G5504 Field Person', 'field@g5504.example.test', '+14165550177' from hiring_roles where slug = 'field-staff';
select app.hiring_book((select token from job_applications where email = 'field@g5504.example.test'), (select s.id from interview_slots s join interview_days d on d.id = s.day_id where d.note = 'g5504 day' limit 1));
select app.job_hiring(now());
select test.ok('an in-person role is asked to confirm its call too',
  (select confirm_sent_at is not null from job_applications where email = 'field@g5504.example.test')
  and exists (select 1 from app_events where code = 'applicant_confirm' and entity_id = (select id from job_applications where email = 'field@g5504.example.test')));
select test.eq('and its state is Waiting', (select a.status || '/' || coalesce(app.hiring_confirm_state(a), 'none') from job_applications a where email = 'field@g5504.example.test'), 'booked/waiting');
update job_applications set confirm_sent_at = now() - interval '13 hours' where email = 'field@g5504.example.test';
select app.job_hiring(now());
select test.ok('unconfirmed after 12 hours: cancelled, the slot free, one email',
  (select status = 'invited' and slot_id is null and unconfirmed_at is not null from job_applications where email = 'field@g5504.example.test')
  and (select count(*) from app_events where code = 'applicant_unconfirmed' and entity_id = (select id from job_applications where email = 'field@g5504.example.test')) = 1);

-- the manager has the interview invite (REQ-565)
select app.hiring_book((select token from job_applications where email = 'field@g5504.example.test'), (select s.id from interview_slots s join interview_days d on d.id = s.day_id where d.note = 'g5504 day' limit 1));
select app.staff_calendar_sweep(now());
select test.ok('every active manager has the interview on their calendar', exists (select 1 from calendar_invites x
  where x.user_id = test.id('g5504_mgr') and x.kind = 'interview_staff' and x.uid = 'interview-' || (select id from job_applications where email = 'field@g5504.example.test') || '@carmacars.ca'));
select test.ok('and so does the Admin', exists (select 1 from calendar_invites x
  where x.user_id = test.id('g5504_admin') and x.kind = 'interview_staff' and x.uid = 'interview-' || (select id from job_applications where email = 'field@g5504.example.test') || '@carmacars.ca'));

-- ================================================================ REQ-505: a Sales hire gets no "set function and first day" alert
insert into job_applications (role_id, status, full_name, email, phone) select id, 'interviewed', 'G5504 Sales Hire', 'sales@g5504.example.test', '+639170005504' from hiring_roles where slug = 'sales-remote';
update job_applications set status = 'hired' where email = 'sales@g5504.example.test';
select app.process_events(1000);
select test.eq('no alert for a Sales hire', (select count(*) from app_events where code like 'staff_alert_%' and payload ->> 'rule' = 'applicant_hired' and payload ->> 'alert_title' like 'Offer accepted: G5504 Sales%'), 0::bigint);
insert into job_applications (role_id, status, full_name, email, phone) select id, 'interviewed', 'G5504 Cs Hire', 'cs@g5504.example.test', '+639170005505' from hiring_roles where slug = 'va-customer-service';
update job_applications set status = 'hired' where email = 'cs@g5504.example.test';
select app.process_events(1000);
select test.eq('another role still has its alert, which opens the applicant', (select count(*) from app_events where code like 'staff_alert_%' and payload ->> 'rule' = 'applicant_hired' and payload ->> 'alert_title' like 'Offer accepted: G5504 Cs%'
  and payload ->> 'path_admin' = '/admin/hiring/' || (select id from job_applications where email = 'cs@g5504.example.test')), 1::bigint);

-- ================================================================ REQ-674: Sales books the Wednesday call when it is not hired by itself
update program_settings set hiring_auto_hire_sales = false, hiring_ai_auto_decide = true, hiring_auto_hire_mark = 80;
insert into job_applications (role_id, status, full_name, email, phone) select id, 'interviewed', 'G5504 Sales Pass', 'pass@g5504.example.test', '+639170005506' from hiring_roles where slug = 'sales-remote';
insert into ai_interviews (application_id, role_id, questions, state, expires_at, interview_score, recommendation, scored_at, result)
  select a.id, a.role_id, '[]'::jsonb, 'scored', now() + interval '7 days', 90, 'hire', now(), '{}'::jsonb from job_applications a where a.email = 'pass@g5504.example.test';
select app.hiring_ai_auto_decide(now());
select test.eq('a Sales pass books the call (invited), it is not hired by itself',
  (select o.outcome from hiring_ai_outcomes o join job_applications a on a.id = o.application_id where a.email = 'pass@g5504.example.test'), 'live_call');
select app.townhall_field_slots(now());
select test.ok('the Wednesday day lists the Sales roles too', exists (select 1 from interview_days d where d.note like 'Field calls in the hour before the weekly townhall%' and d.day >= current_date
  and d.role_ids @> array[(select id from hiring_roles where slug = 'sales-remote')]));
select test.eq('and it is the townhall day (Wednesday)', (select min(extract(dow from d.day))::int from interview_days d where d.note like 'Field calls in the hour before the weekly townhall%' and d.day >= current_date), 3);
