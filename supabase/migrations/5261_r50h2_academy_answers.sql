-- 5261 (r50 hotfix 2, REQ-155): Admin sees per staff member and section "lessons x of y, z skipped" and the quiz result,
-- and on tap each wrong question with the answer given and the right one.
-- The owner (Nov 28 11:30): "I want to be able to see information about which specific question and which answer was
-- given when staff are getting stuff wrong in the academy. And I want to see information as to how many lessons they
-- actually did out of the lessons on each section, and how many they skipped ... But don't make it a clusterfuck with info."
--   1. academy_attempts.wrong: the wrong answers of a graded attempt, kept with the words of that day (the question, the
--      answer given, the right answer), so a later edit of the question does not change what the person was shown. Filled
--      on insert (a trigger, from answers and the questions); earlier attempts are filled once from today's questions.
--   2. Skipped: a lesson of the section not watched to the end although the person already took the section's quiz (a
--      lesson not watched in a section not taken yet, or optional and passed by default, is not skipped, just not done).
--   3. door admin_read academy_detail {user_id}: per path and section, lessons, watched, skipped, tries, best score,
--      passed, and the last 5 attempts with their wrong answers. Admin only.
-- No applied migration is edited: the door is wrapped (_pre5261). Tests: 99_r50h2_academy_answers.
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

alter table academy_attempts add column if not exists wrong jsonb;
comment on column academy_attempts.wrong is 'REQ-155 (5261): the wrong answers of a graded attempt as shown that day: [{q, prompt, given, right}] (given null: not answered). Null for a voided attempt.';

create or replace function app.academy_wrong_of(p_section uuid, p_answers jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('q', q.id, 'prompt', q.prompt,
           'given', case when (p_answers ->> q.id::text) ~ '^\d+$' then q.options ->> (p_answers ->> q.id::text)::int end,
           'right', q.options ->> q.answer) order by q.sort), '[]'::jsonb)
    from academy_questions q
   where q.section_id = p_section
     and not coalesce((p_answers ->> q.id::text) ~ '^\d+$' and (p_answers ->> q.id::text)::int = q.answer, false)
$$;

create or replace function app.academy_attempt_wrong() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.wrong is null and not coalesce(new.voided, false) and jsonb_typeof(new.answers) = 'object' then
    new.wrong := app.academy_wrong_of(new.section_id, new.answers);
  end if;
  return new;
end $$;
drop trigger if exists academy_attempts_wrong on academy_attempts;
create trigger academy_attempts_wrong before insert on academy_attempts for each row execute function app.academy_attempt_wrong();

update academy_attempts set wrong = app.academy_wrong_of(section_id, answers) where wrong is null and not voided and jsonb_typeof(answers) = 'object';

create or replace function app.academy_detail_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_user uuid := nullif(p ->> 'user_id', '')::uuid;
begin
  perform app.assert_admin(p_by);
  if v_user is null then raise exception 'Choose the staff member' using errcode = '22023'; end if;
  return jsonb_build_object('paths', coalesce((select jsonb_agg(jsonb_build_object('code', ap.code, 'title', ap.title, 'sections',
      (select coalesce(jsonb_agg(sx order by ps.sort), '[]'::jsonb) from academy_path_sections ps join academy_sections s on s.id = ps.section_id,
         lateral (select count(*) lessons, count(*) filter (where v.user_id is not null) viewed from academy_lessons l
                    left join academy_lesson_views v on v.lesson_id = l.id and v.user_id = v_user where l.section_id = s.id) lc,
         lateral (select count(*) filter (where not a.voided) tries, max(a.score_bps) filter (where not a.voided) best, bool_or(a.passed and not a.voided) passed
                    from academy_attempts a where a.user_id = v_user and a.section_id = s.id) ac,
         lateral (select jsonb_build_object('id', s.id, 'slug', s.slug, 'title', s.title, 'lessons', lc.lessons, 'viewed', lc.viewed,
                    'skipped', case when ac.tries > 0 then lc.lessons - lc.viewed else 0 end,
                    'tries', ac.tries, 'best_bps', ac.best, 'passed', app.academy_passed(v_user, s.id),
                    'attempts', coalesce((select jsonb_agg(jsonb_build_object('at', a.created_at, 'score_bps', a.score_bps, 'correct', a.correct, 'total', a.total, 'passed', a.passed,
                                   'voided', a.voided, 'wrong', coalesce(a.wrong, '[]'::jsonb)) order by a.created_at desc)
                                 from (select * from academy_attempts a where a.user_id = v_user and a.section_id = s.id order by a.created_at desc limit 5) a), '[]'::jsonb)) sx) sj
        where ps.path_code = ap.code)) order by ap.sort)
      from academy_paths ap where ap.code = any (app.academy_paths_of(v_user))), '[]'::jsonb));
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5261;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_read' and p_name = 'academy_detail' then
    perform app.door_begin(p_user, p_aal);
    return app.academy_detail_read(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5261(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5261(uuid, text, text, text, jsonb)'::regprocedure);

revoke all on function app.academy_wrong_of(uuid, jsonb), app.academy_attempt_wrong(), app.academy_detail_read(uuid, jsonb), app.door_pre5261(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.academy_wrong_of(uuid, jsonb), app.academy_attempt_wrong(), app.academy_detail_read(uuid, jsonb), app.door_pre5261(uuid, text, text, text, jsonb) to service_role;
