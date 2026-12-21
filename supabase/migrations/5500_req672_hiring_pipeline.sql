-- 5500_req672_hiring_pipeline.sql
-- The hiring pipeline (queue doc sections 25, 65, 171, 172; REQ-569, REQ-672, REQ-673; the owner Nov 30: "i can literally only
-- find 2 ai interviews that have been done. fix that shit asap"). What the data of Dec 4 showed (list_applicants, the newest
-- 200 applications, Oct 31 to Dec 4): 64 referred, 26 invited, 2 interviewed; the one finished interview of Dec 2 still on
-- "scoring".
--   1. The blanket referral is off (the owner's decision, Dec 4: "Only refer those who fail"): hiring_refer_va_to_sales (1060)
--      sent every customer service, fleet and finance applicant to Sales, and the hiring job took invited applicants who had not
--      started their AI interview out of it. Off, the screening refers only those who fail (REQ-343).
--   2. Scoring never stalls in silence: a quota answer retried every hour without end and 5 other failures stopped it for good
--      (0380: score_attempts < 5), with no alert. Now a failed scoring keeps trying every 6 hours past the 5th failure, an
--      interview still unscored 2 hours after it was sent in raises a high Admin To do (closed by itself once it is scored), and
--      every interview waiting now is scored again at once. The order of the models is on the site (chain.ts: the server's own
--      model only: one small step per answer, REQ-732).
--   3. Shorter, easier interviews (REQ-673): 6 questions instead of 9 to 12 (the old topics merged into them, so the score
--      keeps its scale), and at most 1 follow-up (was 4).
--   4. An applicant who fails a requirement may change those answers and send again (REQ-673): the same application is
--      screened afresh, up to 3 times, while nobody decided it and no AI interview started. The page names the failed answers.
--   5. The funnel (REQ-672) on Admin > Hiring > Pipeline: the last 30 days, applied, AI interview sent, started, finished,
--      scored, passed, hired; referred and declined; stuck in scoring; and the applicants the blanket referral took out who
--      passed the screening, with one button to send them a fresh AI interview (the owner presses it).
-- No applied migration is edited: public.server_ai_interview_scored, app.job_hiring, app.ai_interview_questions,
-- public.server_hiring_apply, app.hiring_funnel_state and app.door are wrapped.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the blanket referral off
alter table program_settings alter column hiring_refer_va_to_sales set default false;
update program_settings set hiring_refer_va_to_sales = false where hiring_refer_va_to_sales;
comment on column program_settings.hiring_refer_va_to_sales is 'Hiring (1060; off since 5500, the owner Dec 4: "Only refer those who fail"): when on, every customer service, fleet or finance applicant is referred to Sales (remote, or in person for an in-person role) with the referral email.';

-- ================================================================ 2. scoring never stalls in silence
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('ai_interview_stuck', 'admin', 'An AI interview is not scored', 'high', 'none', null,
   'A finished AI interview is still unscored 2 hours after it was sent in (5500): the server''s own model failed or is busy. The interview keeps trying every few hours; open the applicant in Hiring to decide by hand, or check Settings > Usage. Closed by itself once it is scored.')
on conflict (task_type) do nothing;

alter function public.server_ai_interview_scored(jsonb) rename to server_ai_interview_scored_pre5500;
create function public.server_ai_interview_scored(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := public.server_ai_interview_scored_pre5500(p);
  v_id uuid := (p ->> 'interview_id')::uuid;
begin
  if coalesce((v ->> 'scored')::boolean, false) then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Scored', wake_at = null
     where dedupe_key = 'ai_interview_stuck:' || v_id and status in ('open', 'in_progress', 'waiting');
  else
    -- past the 5th failure (0380 stops at 5): keep trying every 6 hours; the To do of app.hiring_ai_stuck says it waits
    update ai_interviews set score_attempts = 4, next_attempt_at = now() + interval '6 hours'
     where id = v_id and state = 'submitted' and score_attempts >= 5;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('public.server_ai_interview_scored(jsonb)'::regprocedure, 'public.server_ai_interview_scored_pre5500(jsonb)'::regprocedure);

-- an interview sent in 2 hours ago or more and still unscored: one Admin To do each
create function app.hiring_ai_stuck(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  n integer := 0;
begin
  for x in select i.id, i.submitted_at, i.score_attempts, i.last_error, a.id app_id, a.full_name
             from ai_interviews i join job_applications a on a.id = i.application_id
            where i.state = 'submitted' and i.purged_at is null and a.purged_at is null and i.submitted_at <= p_now - interval '2 hours'
              and not exists (select 1 from tasks t where t.dedupe_key = 'ai_interview_stuck:' || i.id)
            order by i.submitted_at limit 20 loop
    perform app.raise_task(p_type => 'ai_interview_stuck', p_queue => 'admin', p_priority => 'high',
      p_title => left(format('AI interview of %s is not scored', x.full_name), 200),
      p_detail => left(format('Sent in %s, %s scoring tries. Last error: %s. It keeps trying; you can decide from Hiring now.',
        to_char(x.submitted_at at time zone 'America/Toronto', 'Mon DD HH24:MI'), x.score_attempts, coalesce(x.last_error, 'none (the AI allowance was used)')), 600),
      p_related_table => 'job_applications', p_related_id => x.app_id, p_dedupe => 'ai_interview_stuck:' || x.id);
    n := n + 1;
  end loop;
  return n;
end $$;

alter function app.job_hiring(timestamptz) rename to job_hiring_pre5500;
create function app.job_hiring(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.job_hiring_pre5500(p_now);
  n integer := 0;
begin
  begin n := app.hiring_ai_stuck(p_now); exception when others then raise warning 'hiring ai stuck: %', sqlerrm; end;
  return coalesce(v, '{}'::jsonb) || jsonb_build_object('ai_stuck_alerts', n);
end $$;
select pg_temp.copy_grants('app.job_hiring(timestamptz)'::regprocedure, 'app.job_hiring_pre5500(timestamptz)'::regprocedure);

-- every interview waiting for its scores now is scored again at the next run (the site's new order of models)
update ai_interviews set score_attempts = 0, next_attempt_at = now(), updated_at = now() where state = 'submitted' and purged_at is null;

-- ================================================================ 3. shorter, easier interviews
-- 6 questions; each old topic is still asked inside one of them, so the score (0380: every topic of app.ai_interview_topics)
-- keeps its scale. Social media is no longer asked: its weight moves to the role's skills (the topics' wording stays as 2680 left it).
alter function app.ai_interview_topics() rename to ai_interview_topics_pre5500;
create function app.ai_interview_topics() returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select jsonb_agg(case t ->> 'key' when 'social' then t || '{"weight":0}'::jsonb
                                    when 'skills' then t || jsonb_build_object('weight', (t ->> 'weight')::int + (select coalesce(sum((x ->> 'weight')::int), 0) from jsonb_array_elements(app.ai_interview_topics_pre5500()) x where x ->> 'key' = 'social'))
                                    else t end order by o)
    from jsonb_array_elements(app.ai_interview_topics_pre5500()) with ordinality z(t, o)
$$;

alter table program_settings add column if not exists hiring_ai_short boolean not null default true;
comment on column program_settings.hiring_ai_short is 'Hiring (5500, REQ-673): the short AI interview, 6 questions (off: the 9 to 12 of 0380 and 2590).';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

alter function app.ai_interview_questions(uuid) rename to ai_interview_questions_pre5500;
create function app.ai_interview_questions(p_role uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r hiring_roles;
  q jsonb := app.ai_interview_questions_pre5500(p_role);
  pick jsonb;
  v jsonb;
begin
  select * into r from hiring_roles where id = p_role;
  if r.id is null or not coalesce((app.settings()).hiring_ai_short, true) then return q; end if;
  -- the earlier wording of each question by key (role and in-person variants kept), then the six
  pick := coalesce((select jsonb_object_agg(e ->> 'key', e) from jsonb_array_elements(q) e), '{}'::jsonb);
  v := jsonb_build_array(
    jsonb_build_object('key', 'experience', 'topics', '["experience","english","career"]'::jsonb,
      'text', 'Please introduce yourself and walk me through your most recent job: the company, what you did every day, and for how long. Are you looking for a long-term career with one company?'),
    case when r.va_function = 'sales' and pick ? 'objection' then pick -> 'objection' || jsonb_build_object('topics', '["skills","understanding"]'::jsonb)
         else coalesce(pick -> 'skills', jsonb_build_object('key', 'skills', 'text', 'What are you best at for this role? Give one real example.')) || jsonb_build_object('topics', '["skills"]'::jsonb) end,
    coalesce(pick -> 'scenario', jsonb_build_object('key', 'scenario', 'text', 'A customer asks for something you are not sure we allow. What do you do?')) || jsonb_build_object('topics', '["understanding","skills"]'::jsonb),
    jsonb_build_object('key', 'hours_pay', 'topics', '["hours_pay","other_jobs","education"]'::jsonb,
      'text', format('The schedule is: %s The pay is %s. Can you work this schedule every week, with no classes or other job in those hours, and does this pay work for you?',
                     coalesce(nullif(btrim(r.details ->> 'hours'), ''), 'as on the job page.'), r.pay_text)),
    jsonb_build_object('key', 'internet', 'topics', '["internet","reliability"]'::jsonb,
      'text', coalesce(pick -> 'internet' ->> 'text', 'Describe your internet connection and your backup.')
              || ' And tell me about the last time you were late for or missed a shift: what happened, and who did you tell?'),
    pick -> 'written' || jsonb_build_object('topics', '["written","english"]'::jsonb));
  -- without the harder questions there is no customer message to say: five questions then
  v := (select jsonb_agg(e) from jsonb_array_elements(v) e where jsonb_typeof(e) = 'object' and e ? 'key');
  return v;
end $$;
select pg_temp.copy_grants('app.ai_interview_questions(uuid)'::regprocedure, 'app.ai_interview_questions_pre5500(uuid)'::regprocedure);

alter table program_settings alter column hiring_ai_followups set default 1;
update program_settings set hiring_ai_followups = 1 where hiring_ai_followups > 1;

-- ================================================================ 4. change a failed answer and send again
alter table job_applications add column if not exists answer_fixes integer not null default 0;
comment on column job_applications.answer_fixes is 'Hiring (5500, REQ-673): how many times the applicant changed answers that failed the screening and sent the application again (up to 3).';

-- who may change failed answers (REQ-673): the screening failed it, nobody decided it, not hired, under 3 changes, applied in
-- the last 30 days, no AI interview started. One rule for the fresh screening and for the page's offer.
create function app.hiring_can_fix(a job_applications) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select a.id is not null and a.purged_at is null and a.status in ('declined', 'below_bar', 'referred') and a.decided_by is null and a.hired_user_id is null
     and a.answer_fixes < 3 and a.created_at > now() - interval '30 days'
     and not exists (select 1 from ai_interviews i where i.application_id = a.id and i.state in ('started', 'submitted', 'scored'))
$$;

-- the questions whose answer fails: a knock-out, or (below the pass mark) an answer that earned nothing
create function app.hiring_failed_keys(r hiring_roles, p_answers jsonb, p_below boolean) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(q ->> 'key' order by o), '[]'::jsonb)
    from jsonb_array_elements(coalesce(r.questions, '[]'::jsonb)) with ordinality t(q, o)
   where jsonb_array_length(app.hiring_score(jsonb_build_array(q), p_answers) -> 'knockouts') > 0
      or (p_below and app.hiring_question_max(q) > 0 and coalesce((app.hiring_score(jsonb_build_array(q), p_answers) ->> 'points')::int, 0) = 0)
$$;

alter function public.server_hiring_apply(jsonb, text) rename to server_hiring_apply_pre5500;
create function public.server_hiring_apply(p jsonb, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r hiring_roles;
  a job_applications;
  v_sc jsonb;
  v jsonb;
  v_email text := lower(nullif(btrim(coalesce(p ->> 'email', '')), ''));
begin
  select * into r from hiring_roles where slug = p ->> 'role' and active;
  -- the applicant's own earlier application that the screening failed, nobody decided, no interview started: screened afresh
  if r.id is not null and v_email is not null then
    select * into a from job_applications j
     where j.role_id = r.id and lower(j.email) = v_email and j.status <> 'withdrawn' and j.purged_at is null
     order by j.created_at desc limit 1 for update;
    if app.hiring_can_fix(a) and jsonb_typeof(p -> 'answers') = 'object' then
      if nullif(btrim(p_ip), '') is not null and not app.rate_limit('hire:ip:' || btrim(p_ip), (app.settings()).hiring_apply_hourly_limit, interval '1 hour') then
        return jsonb_build_object('ok', false, 'error', 'rate_limited');
      end if;
      v_sc := app.hiring_score(r.questions, p -> 'answers');
      if v_sc -> 'errors' <> '{}'::jsonb then return jsonb_build_object('ok', false, 'error', 'invalid', 'errors', v_sc -> 'errors'); end if;
      update job_applications set
             answers = (select coalesce(jsonb_object_agg(d ->> 'key', d -> 'answer'), '{}'::jsonb) from jsonb_array_elements(v_sc -> 'detail') d where d ->> 'answer' is not null),
             score = (v_sc ->> 'pct')::int, score_points = (v_sc ->> 'points')::int, score_max = (v_sc ->> 'max')::int, score_detail = v_sc -> 'detail',
             knockouts = array(select jsonb_array_elements_text(v_sc -> 'knockouts')), ko_reasons = array(select jsonb_array_elements_text(v_sc -> 'ko_reasons')),
             status = 'new', referred_role_id = null, screened_at = null, decided_at = null, answer_fixes = answer_fixes + 1,
             note = concat_ws(E'\n', note, format('Changed failed answers and sent again (%s).', to_char(now() at time zone 'America/Toronto', 'Mon DD HH24:MI'))), updated_at = now()
       where id = a.id returning * into a;
      v := jsonb_build_object('ok', true, 'fixed', true) || app.hiring_screen(a.id);
      -- as 0380's wrapper: an invitation with an AI interview opens it from the page
      if v ->> 'outcome' = 'invited' and exists (select 1 from ai_interviews i where i.application_id = a.id and i.state in ('sent', 'started')) then
        v := v || jsonb_build_object('ai_interview', true);
      end if;
    end if;
  end if;
  v := coalesce(v, public.server_hiring_apply_pre5500(p, p_ip));
  -- a failed outcome names the answers that failed, so the page can offer to change them
  if v ->> 'outcome' in ('declined', 'referred', 'received') and r.id is not null and v_email is not null then
    select * into a from job_applications j where j.role_id = r.id and lower(j.email) = v_email and j.status <> 'withdrawn' and j.purged_at is null order by j.created_at desc limit 1;
    if app.hiring_can_fix(a) then
      v := v || jsonb_build_object('failed', app.hiring_failed_keys(r, a.answers, coalesce(cardinality(a.knockouts), 0) = 0));
    end if;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('public.server_hiring_apply(jsonb, text)'::regprocedure, 'public.server_hiring_apply_pre5500(jsonb, text)'::regprocedure);

-- ================================================================ 5. the funnel, and the fresh invites for those the blanket referral took out
-- the applicants referred to Sales by the blanket rule: a customer service, fleet or finance role, at or above its pass mark,
-- no knock-out, not decided by a person, no Sales application since, no AI interview started, in the last 30 days
create function app.hiring_wrongly_referred(p_now timestamptz default now()) returns setof job_applications
language sql stable security definer set search_path = public, app, pg_temp as $$
  select j.* from job_applications j join hiring_roles r on r.id = j.role_id
   where j.status = 'referred' and r.va_function in ('cs', 'fleet', 'finance') and r.active and j.purged_at is null and j.hired_user_id is null
     and j.decided_by is null and coalesce(j.score, 0) >= r.pass_mark and coalesce(cardinality(j.knockouts), 0) = 0 and j.created_at > p_now - interval '30 days'
     and nullif(btrim(coalesce(j.email, '')), '') is not null
     and not exists (select 1 from job_applications s where s.referred_from = j.id and s.purged_at is null)
     and not exists (select 1 from ai_interviews i where i.application_id = j.id and i.state in ('started', 'submitted', 'scored'))
$$;

create function app.hiring_steps(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('days', 30,
    'applied', count(*),
    'ai_sent', count(i.id),
    'ai_started', count(i.id) filter (where i.state in ('started', 'submitted', 'scored')),
    'ai_finished', count(i.id) filter (where i.state in ('submitted', 'scored')),
    'ai_scored', count(i.id) filter (where i.state = 'scored'),
    'ai_passed', count(i.id) filter (where i.state = 'scored' and i.recommendation in ('hire', 'live_call')),
    'hired', count(*) filter (where j.hired_user_id is not null or j.status = 'hired'),
    'referred', count(*) filter (where j.status = 'referred'),
    'declined', count(*) filter (where j.status in ('declined', 'rejected')),
    'stuck', count(i.id) filter (where i.state = 'submitted' and i.submitted_at <= p_now - interval '2 hours'),
    'reinvite', (select least(count(*), 200) from app.hiring_wrongly_referred(p_now)))
    from job_applications j left join ai_interviews i on i.application_id = j.id
   where j.created_at > p_now - interval '30 days' and j.purged_at is null
$$;

alter function app.hiring_funnel_state(uuid) rename to hiring_funnel_state_pre5500;
create function app.hiring_funnel_state(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return app.hiring_funnel_state_pre5500(p_by) || jsonb_build_object('steps', app.hiring_steps());
end $$;

-- the owner's button: each of those applicants gets the invitation the screening gives a pass (an AI interview where it applies)
create function app.hiring_reinvite_referred(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a job_applications;
  n integer := 0;
  f integer := 0;
begin
  perform app.assert_admin(p_by);
  for a in select * from app.hiring_wrongly_referred() order by created_at limit 200 loop
    begin
      perform app.hiring_invite(p_by, jsonb_build_object('id', a.id));
      update job_applications set note = concat_ws(E'\n', note, 'Fresh invitation (5500): the blanket referral to Sales had taken this applicant out.') where id = a.id;
      n := n + 1;
    exception when others then f := f + 1; raise warning 'reinvite %: %', a.id, sqlerrm;
    end;
  end loop;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'hiring_reinvite_referred', 'job_applications', null, jsonb_build_object('invited', n, 'failed', f));
  return jsonb_build_object('invited', n, 'failed', f);
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5500;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_do' and p_name = 'hiring_reinvite_referred' then
    perform app.door_begin(p_user, p_aal);
    return app.hiring_reinvite_referred(p_user, coalesce(p, '{}'::jsonb));
  end if;
  return app.door_pre5500(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5500(uuid, text, text, text, jsonb)'::regprocedure);

revoke all on function app.hiring_can_fix(job_applications), app.ai_interview_topics_pre5500(), app.hiring_ai_stuck(timestamptz), app.hiring_failed_keys(hiring_roles, jsonb, boolean), app.hiring_wrongly_referred(timestamptz), app.hiring_steps(timestamptz),
  app.hiring_funnel_state(uuid), app.hiring_funnel_state_pre5500(uuid), app.hiring_reinvite_referred(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.hiring_can_fix(job_applications), app.ai_interview_topics_pre5500(), app.hiring_ai_stuck(timestamptz), app.hiring_failed_keys(hiring_roles, jsonb, boolean), app.hiring_wrongly_referred(timestamptz), app.hiring_steps(timestamptz),
  app.hiring_funnel_state(uuid), app.hiring_funnel_state_pre5500(uuid), app.hiring_reinvite_referred(uuid, jsonb) to service_role;
-- the wrapped functions are reached only through their wrappers
revoke all on function public.server_hiring_apply_pre5500(jsonb, text), public.server_ai_interview_scored_pre5500(jsonb), app.ai_interview_questions_pre5500(uuid),
  app.job_hiring_pre5500(timestamptz), app.door_pre5500(uuid, text, text, text, jsonb) from public, anon, authenticated;
