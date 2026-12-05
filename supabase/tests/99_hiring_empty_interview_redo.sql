-- 99: an AI interview with no recorded answer is redone once, not decided (5503). Fixtures start with "e5503"; example.test.
select test.suite('99 hiring empty interview redo');
select test.mk_user('e5503_admin', 'admin');
update program_settings set hiring_ai_auto_decide = true, hiring_auto_hire_mark = 80, hiring_ai_followups = 0;
update app_events set processed_at = now() where processed_at is null;

create function test.e5503_app(p_k text, p_mode text) returns uuid language plpgsql as $$
declare v uuid := test.id('e5503_' || p_k); i uuid;
begin
  insert into job_applications (id, role_id, full_name, email, phone, status)
  select v, r.id, 'E5503 ' || initcap(p_k), 'e5503_' || p_k || '@example.test', '+15555550155', 'interviewed' from hiring_roles r where r.slug = 'sales-remote';
  insert into ai_interviews (application_id, role_id, questions, state, expires_at, interview_score, recommendation, scored_at, result)
  select v, a.role_id, '[]'::jsonb, 'scored', now() + interval '7 days', 20, 'decline', now(), '{}'::jsonb from job_applications a where a.id = v returning id into i;
  insert into ai_interview_answers (interview_id, seq, question_key, kind, prompt, mode, transcript)
  values (i, 1, 'q1', 'question', 'Q1?', p_mode, 'x'), (i, 2, 'q2', 'question', 'Q2?', p_mode, 'x');
  return v;
end $$;

select test.e5503_app('empty', 'none');
select test.e5503_app('real', 'voice');
select app.hiring_ai_auto_decide(now());
select test.eq('the empty interview is redone: invited again, a fresh interview, the old one kept as history, no decision',
  (select a.status || '/' || (select state from ai_interviews where application_id = a.id) || '/' || (select count(*) from ai_interview_history where application_id = a.id)
     || '/' || (select count(*) from hiring_ai_outcomes where application_id = a.id) from job_applications a where a.id = test.id('e5503_empty')),
  'invited/sent/1/0');
select test.eq('the answered one is decided as before', (select outcome from hiring_ai_outcomes where application_id = test.id('e5503_real')), 'decline');
update ai_interviews set state = 'scored', scored_at = now(), interview_score = 20, recommendation = 'decline' where application_id = test.id('e5503_empty');
update job_applications set status = 'interviewed' where id = test.id('e5503_empty');
update ai_interview_answers set mode = 'none' where interview_id = (select id from ai_interviews where application_id = test.id('e5503_empty'));
select app.hiring_ai_empty_redo(now());
select test.eq('a second empty interview is not redone again', (select count(*) from ai_interview_history where application_id = test.id('e5503_empty')), 1::bigint);
