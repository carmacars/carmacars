-- 99: the hiring pipeline (migration 5500; REQ-569, REQ-672, REQ-673): the blanket referral off, scoring that never stalls in
-- silence, the short interview, a failed answer changed and sent again, the funnel and the fresh invitations.
-- Fixtures start with "r672"; example.test addresses only.
select test.suite('99 req672 hiring pipeline');
update app_events set processed_at = now() where processed_at is null;
select test.mk_user('r672_admin', 'admin');

-- ================================================================ 1. settings
select test.eq('the blanket referral is off by default, the short interview on, one follow-up at most',
  (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'hiring_refer_va_to_sales') || '/'
  || (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'hiring_ai_short'), 'false/true');
update program_settings set hiring_refer_va_to_sales = false, hiring_ai_short = true, hiring_ai_followups = 1, hiring_ai_harder = true, hiring_ai_interviews = true, hiring_ai_all_roles = true;

-- ================================================================ 2. the short interview
select test.eq('six questions for every role', (select string_agg(distinct jsonb_array_length(app.ai_interview_questions(r.id))::text, ',') from hiring_roles r), '6');
select test.ok('Sales answers an objection; customer service its own skills question',
  app.ai_interview_questions((select id from hiring_roles where slug = 'sales-remote'))::text like '%Turo%'
  and app.ai_interview_questions((select id from hiring_roles where slug = 'va-customer-service'))::text not like '%Turo%');
select test.ok('every scored topic is still asked (social media is no longer scored)', (select bool_and(exists (select 1 from jsonb_array_elements(app.ai_interview_questions((select id from hiring_roles where slug = 'va-customer-service'))) q
    where q -> 'topics' ? (t ->> 'key'))) from jsonb_array_elements(app.ai_interview_topics()) t where (t ->> 'weight')::int > 0));
select test.eq('the weights still make 100', (select sum((t ->> 'weight')::int) from jsonb_array_elements(app.ai_interview_topics()) t), 100::bigint);
select test.ok('in person: getting around Toronto, not an internet connection', app.ai_interview_questions((select id from hiring_roles where slug = 'field-staff'))::text like '%get around Toronto%');
update program_settings set hiring_ai_short = false;
select test.ok('off: the long interview again', jsonb_array_length(app.ai_interview_questions((select id from hiring_roles where slug = 'va-customer-service'))) > 6);
update program_settings set hiring_ai_short = true;

-- ================================================================ 3. scoring never stalls in silence
create function test.r672_iv(p_k text, p_submitted interval) returns uuid language plpgsql as $$
declare v_app uuid := test.id('r672_' || p_k); v_iv uuid := test.id('r672_iv_' || p_k);
begin
  insert into job_applications (id, role_id, full_name, email, phone, status, score, work_mode)
  select v_app, r.id, 'R672 ' || initcap(p_k), 'r672_' || p_k || '@example.test', '+15555550172', 'interviewed', 90, r.work_mode from hiring_roles r where r.slug = 'va-customer-service';
  insert into ai_interviews (id, application_id, role_id, questions, state, expires_at, submitted_at)
  select v_iv, v_app, r.id, app.ai_interview_questions(r.id), 'submitted', now() + interval '7 days', now() - p_submitted from hiring_roles r where r.slug = 'va-customer-service';
  return v_iv;
end $$;
select test.r672_iv('stuck', interval '3 hours');
select test.r672_iv('fresh', interval '10 minutes');
select test.eq('an interview sent in 3 hours ago and unscored: one high Admin To do; one sent in 10 minutes ago: none', app.hiring_ai_stuck(), 1);
select test.eq('the To do names the applicant', (select priority || '/' || (title like '%R672 Stuck%')::text from tasks where dedupe_key = 'ai_interview_stuck:' || test.id('r672_iv_stuck')), 'high/true');
select test.eq('never twice', app.hiring_ai_stuck(), 0);
select test.ok('the hiring job runs it', app.job_hiring() ? 'ai_stuck_alerts');

update ai_interviews set score_attempts = 5 where id = test.id('r672_iv_stuck');
select public.server_ai_interview_scored(jsonb_build_object('interview_id', test.id('r672_iv_stuck'), 'ok', false, 'reason', 'timeout', 'error', 'all models failed', 'called', false));
select test.ok('past the 5th failure it keeps trying, every 6 hours', (select state = 'submitted' and score_attempts = 4 and next_attempt_at > now() + interval '5 hours'
  from ai_interviews where id = test.id('r672_iv_stuck')));
select test.ok('so the interviews job still sees it once due', (select score_attempts < 5 from ai_interviews where id = test.id('r672_iv_stuck')));
select public.server_ai_interview_scored(jsonb_build_object('interview_id', test.id('r672_iv_stuck'), 'ok', true, 'called', false, 'model', 'local:qwen2.5:3b',
  'result', jsonb_build_object('topics', '[]'::jsonb, 'answers', '[]'::jsonb, 'english', jsonb_build_object('level', 'basic', 'score', 2, 'notes', 'n'),
    'red_flags', '[]'::jsonb, 'knockouts', '[]'::jsonb, 'recommendation', 'decline', 'reason', 'r', 'summary', 's')));
select test.eq('scored: the To do closes by itself', (select status from tasks where dedupe_key = 'ai_interview_stuck:' || test.id('r672_iv_stuck')), 'done');
select test.eq('weak scores give a low interview score', (select (interview_score < 50)::text || '/' || state from ai_interviews where id = test.id('r672_iv_stuck')), 'true/scored');

-- ================================================================ 4. a failed answer changed and sent again
create temp table r672_f as select '{"english":"Fluent: I handle calls on my own every day","licence":"G2","years":"5 years or more","record":"None","days":["Saturday","Sunday","Monday"],"hours":"Full time (35 or more)","transport":"My own car",
    "late":"Message the office at once, keep the renter updated and follow the office''s instructions","dent":"Stay polite, photograph everything, note it in the app and let the office decide",
    "cash":"Count it in front of them, record it in the app right away and give them the receipt","start":"2026-11-02","pay":"20"}'::jsonb f;
create temp table r672_r1 as select public.server_hiring_apply(jsonb_build_object('role', 'field-staff', 'full_name', 'R672 Fixer', 'email', 'r672_fixer@example.test', 'phone', '4165550172',
  'answers', (select f from r672_f)), null) v;
select test.ok('a knock-out: not invited, and the page is told which answer failed', (select v ->> 'outcome' in ('declined', 'referred') and v -> 'failed' ? 'licence' from r672_r1));
create temp table r672_r2 as select public.server_hiring_apply(jsonb_build_object('role', 'field-staff', 'full_name', 'R672 Fixer', 'email', 'r672_fixer@example.test', 'phone', '4165550172',
  'answers', (select f || '{"licence":"Yes, a full G"}' from r672_f)), null) v;
select test.eq('changed and sent again: the same application, screened afresh and invited',
  (select (v ->> 'fixed') || '/' || (v ->> 'outcome') from r672_r2) || '/' || (select count(*) || '/' || max(answer_fixes) || '/' || max(status) from job_applications where email = 'r672_fixer@example.test'),
  'true/invited/1/1/invited');
create temp table r672_r3 as select public.server_hiring_apply(jsonb_build_object('role', 'field-staff', 'full_name', 'R672 Fixer', 'email', 'r672_fixer@example.test', 'phone', '4165550172',
  'answers', (select f from r672_f)), null) v;
select test.eq('once invited, sending again changes nothing (answered as the first time)', (select v ->> 'outcome' from r672_r3) || '/' || (select status from job_applications where email = 'r672_fixer@example.test'), 'invited/invited');
update job_applications set status = 'declined', decided_by = test.id('r672_admin'), answer_fixes = 0 where email = 'r672_fixer@example.test';
create temp table r672_r4 as select public.server_hiring_apply(jsonb_build_object('role', 'field-staff', 'full_name', 'R672 Fixer', 'email', 'r672_fixer@example.test', 'phone', '4165550172',
  'answers', (select f || '{"licence":"Yes, a full G"}' from r672_f)), null) v;
select test.eq('a person''s decision stands: no fresh screening', (select coalesce(v ->> 'fixed', 'no') from r672_r4) || '/' || (select status from job_applications where email = 'r672_fixer@example.test'), 'no/declined');

-- ================================================================ 5. the funnel and the fresh invitations
insert into job_applications (id, role_id, full_name, email, phone, status, score, work_mode, referred_role_id)
select test.id('r672_wrong'), r.id, 'R672 Wrong', 'r672_wrong@example.test', '+15555550173', 'referred', r.pass_mark + 5, r.work_mode, (select id from hiring_roles where slug = 'sales-remote')
  from hiring_roles r where r.slug = 'va-customer-service';
update hiring_roles set active = true where slug = 'va-customer-service';
select test.ok('the one the blanket rule took out is listed', exists (select 1 from app.hiring_wrongly_referred() w where w.id = test.id('r672_wrong')));
select test.ok('the funnel has every step, the stuck count and the fresh invitations', (select f -> 'steps' ?& array['applied', 'ai_sent', 'ai_started', 'ai_finished', 'ai_scored', 'ai_passed', 'hired', 'referred', 'declined', 'stuck', 'reinvite']
  and (f #>> '{steps,reinvite}')::int >= 1 from (select app.door(test.id('r672_admin'), 'aal2', 'admin_read', 'hiring_funnel', '{}'::jsonb) f) x));
select test.ok('the fresh invitations: one Admin press', (app.door(test.id('r672_admin'), 'aal2', 'admin_do', 'hiring_reinvite_referred', '{}'::jsonb) ->> 'invited')::int >= 1);
select test.eq('invited again, with a fresh AI interview', (select a.status || '/' || coalesce(i.state, 'none') from job_applications a left join ai_interviews i on i.application_id = a.id where a.id = test.id('r672_wrong')), 'invited/sent');
select test.ok('not listed again', not exists (select 1 from app.hiring_wrongly_referred() w where w.id = test.id('r672_wrong')));

-- ================================================================ 6. privileges
select test.ok('the new functions are the server''s only', not has_function_privilege('authenticated', 'app.hiring_reinvite_referred(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'app.hiring_ai_stuck(timestamptz)', 'execute') and not has_function_privilege('authenticated', 'app.hiring_wrongly_referred(timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.server_hiring_apply_pre5500(jsonb, text)', 'execute') and not has_function_privilege('authenticated', 'app.door_pre5500(uuid, text, text, text, jsonb)', 'execute'));
