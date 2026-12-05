-- 99: REQ-620 (queue 119): the owner's six checks on the interview rubric (saved, read back, refused when wrong, purged)
-- and a short note on each applicant in Admin Today's interviews. Fixtures start with "q620"; every address is example.test.
select test.suite('99 req620 interview checks');

select test.mk_user('q620_admin', 'admin');
insert into interview_days (id, day, start_time, end_time, mode) values (test.id('q620_day'), app.today(), '00:00', '23:59', 'video');
insert into interview_slots (id, day_id, starts_at, ends_at) values (test.id('q620_slot'), test.id('q620_day'), now() + interval '1 hour', now() + interval '75 minutes');
insert into job_applications (id, role_id, full_name, email, phone, status, slot_id, booked_at, score, note)
  values (test.id('q620_app'), (select id from hiring_roles where slug = 'field-staff'), 'Q620 Candidate', 'q620_app@example.test', '+15555550620', 'booked',
          test.id('q620_slot'), now(), 72, 'Drove for a courier two years');

select test.eq('the six checks, in the owner''s order', (select string_agg(c ->> 'key', ',') from jsonb_array_elements(app.hiring_owner_checks()) c),
  'pay,hours,experience,english,attitude,flexible');

select app.door(test.id('q620_admin'), 'aal2', 'admin_do', 'hiring_score', jsonb_build_object('id', test.id('q620_app'), 'scores', '{"communication":4}'::jsonb,
  'notes', 'Knows the pay', 'decision', 'maybe', 'checks', '{"pay":"yes","hours":"no","english":"unsure","attitude":""}'::jsonb));
select test.eq('saved with the notes: answered checks kept, an empty one left out',
  (select checks::text || '/' || notes from interview_scores where application_id = test.id('q620_app')), '{"pay": "yes", "hours": "no", "english": "unsure"}/Knows the pay');
select test.eq('the candidate page reads the checks and the answers',
  (select jsonb_array_length(v -> 'owner_checks') || '/' || (v #>> '{score,checks,hours}') from (select app.door(test.id('q620_admin'), 'aal2', 'admin_read', 'hiring_application', jsonb_build_object('id', test.id('q620_app'))) v) x),
  '6/no');
select test.throws('an answer that is not Yes, No or Not sure is refused',
  format($$select app.door(%L, 'aal2', 'admin_do', 'hiring_score', jsonb_build_object('id', %L, 'checks', '{"pay":"maybe"}'::jsonb))$$, test.id('q620_admin'), test.id('q620_app')),
  'Aware of the pay: choose Yes, No or Not sure');
select test.throws('a check that is not one of the six is refused',
  format($$select app.door(%L, 'aal2', 'admin_do', 'hiring_score', jsonb_build_object('id', %L, 'checks', '{"height":"yes"}'::jsonb))$$, test.id('q620_admin'), test.id('q620_app')),
  'Unknown check: height');
select app.door(test.id('q620_admin'), 'aal2', 'admin_do', 'hiring_score', jsonb_build_object('id', test.id('q620_app'), 'notes', 'Second save', 'decision', 'maybe'));
select test.eq('a save without checks keeps the saved ones', (select checks ->> 'hours' from interview_scores where application_id = test.id('q620_app')), 'no');
select test.eq('a refused save changes nothing', (select checks ->> 'pay' from interview_scores where application_id = test.id('q620_app')), 'yes');

select test.eq('Admin Today: the call shows the role, the screening score and the note',
  (select (x ->> 'role') is not null || '/' || (x ->> 'score') || '/' || (x ->> 'note')
     from jsonb_array_elements(app.door(test.id('q620_admin'), 'aal2', 'admin_read', 'interviews_today', '{}')) x where x ->> 'id' = test.id('q620_app')::text),
  'true/72/Drove for a courier two years');

update job_applications set purged_at = now() where id = test.id('q620_app');
select test.eq('purged with the personal data', (select checks::text from interview_scores where application_id = test.id('q620_app')), '{}');
