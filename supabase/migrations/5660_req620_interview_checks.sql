-- REQ-620 (queue 119): interview call notes with the owner's six checks. The owner, Nov 8: "outline which position each
-- person is applying for and some notes about each person / a checklist i should go through ... the things im watching for
-- are if theyre aware of the pay, if theyre aware of hours, if they think they have the right experience, their english,
-- their attitude, their flexibility to take other roles".
--   1. The six checks (app.hiring_owner_checks): aware of the pay, aware of the hours, right experience, English, attitude,
--      flexible to take other roles. Each is answered Yes, No or Not sure on the interview rubric (Admin > Hiring, the
--      candidate, and the in-site call page) and saved on the call's rubric (interview_scores.checks) with the notes.
--      An answer that is not Yes, No or Not sure, or a check that is not one of the six, is refused.
--   2. Admin Today, Interviews today: each call shows the role (as before) and a short note on the applicant: the Admin's
--      note on the application, else the AI interview summary, and the screening score.
--   3. The checks are removed with the rest of the interview notes when an application's personal data is purged.
-- No applied migration is edited: app.hiring_score_save, app.hiring_application_read and app.interviews_today are wrapped.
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

-- ================================================================ 1. the six checks
alter table interview_scores add column checks jsonb not null default '{}'::jsonb check (jsonb_typeof(checks) = 'object');
comment on column interview_scores.checks is 'REQ-620: the owner''s six checks of the call, {key: yes | no | unsure} (app.hiring_owner_checks).';

create function app.hiring_owner_checks() returns jsonb
language sql immutable as $$
  select '[{"key":"pay","label":"Aware of the pay"},
           {"key":"hours","label":"Aware of the hours"},
           {"key":"experience","label":"Has the right experience"},
           {"key":"english","label":"English"},
           {"key":"attitude","label":"Attitude"},
           {"key":"flexible","label":"Flexible to take other roles"}]'::jsonb
$$;
revoke all on function app.hiring_owner_checks() from public, anon, authenticated;
grant execute on function app.hiring_owner_checks() to service_role;

-- p.checks {key: 'yes' | 'no' | 'unsure' | ''}: an empty answer is left out
alter function app.hiring_score_save(uuid, jsonb) rename to hiring_score_save_pre620;
create function app.hiring_score_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_in jsonb := coalesce(p -> 'checks', '{}'::jsonb);
  v_checks jsonb := '{}'::jsonb;
  k text;
  v text;
  r jsonb;
begin
  if jsonb_typeof(v_in) <> 'object' then raise exception 'The checks are a list of Yes, No or Not sure' using errcode = '22023'; end if;
  for k, v in select key, value #>> '{}' from jsonb_each(v_in) loop
    if not exists (select 1 from jsonb_array_elements(app.hiring_owner_checks()) c where c ->> 'key' = k) then
      raise exception 'Unknown check: %', k using errcode = '22023';
    end if;
    if nullif(v, '') is null then continue; end if;
    if v not in ('yes', 'no', 'unsure') then
      raise exception '%: choose Yes, No or Not sure', (select c ->> 'label' from jsonb_array_elements(app.hiring_owner_checks()) c where c ->> 'key' = k) using errcode = '22023';
    end if;
    v_checks := v_checks || jsonb_build_object(k, v);
  end loop;
  r := app.hiring_score_save_pre620(p_by, p);
  -- a caller that sends no checks (the connector, an older page) keeps the saved ones
  if not p ? 'checks' then
    return r || jsonb_build_object('checks', (select sc.checks from interview_scores sc where sc.application_id = (p ->> 'id')::uuid));
  end if;
  update interview_scores set checks = v_checks where application_id = (p ->> 'id')::uuid;
  return r || jsonb_build_object('checks', v_checks);
end $$;
select pg_temp.copy_grants('app.hiring_score_save(uuid, jsonb)'::regprocedure, 'app.hiring_score_save_pre620(uuid, jsonb)'::regprocedure);
revoke all on function app.hiring_score_save_pre620(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.hiring_score_save_pre620(uuid, jsonb) to service_role;

-- the candidate page and the call page read the six checks and the saved answers
alter function app.hiring_application_read(uuid, jsonb) rename to hiring_application_read_pre620;
create function app.hiring_application_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.hiring_application_read_pre620(p_by, p);
begin
  if jsonb_typeof(v) = 'object' then
    v := v || jsonb_build_object('owner_checks', app.hiring_owner_checks());
    if jsonb_typeof(v -> 'score') = 'object' then
      v := jsonb_set(v, '{score,checks}', coalesce((select sc.checks from interview_scores sc where sc.application_id = nullif(p ->> 'id', '')::uuid), '{}'::jsonb));
    end if;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.hiring_application_read(uuid, jsonb)'::regprocedure, 'app.hiring_application_read_pre620(uuid, jsonb)'::regprocedure);
revoke all on function app.hiring_application_read_pre620(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.hiring_application_read_pre620(uuid, jsonb) to service_role;

-- ================================================================ 2. Interviews today: a short note on each applicant
alter function app.interviews_today(uuid) rename to interviews_today_pre620;
create function app.interviews_today(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.interviews_today_pre620(p_by);
begin
  return coalesce((select jsonb_agg(x || jsonb_build_object(
             'score', a.score,
             'note', left(coalesce(nullif(btrim(coalesce(a.note, '')), ''), nullif(btrim(coalesce(ai.result ->> 'summary', '')), '')), 240))
           order by o)
    from jsonb_array_elements(v) with ordinality t(x, o)
    left join job_applications a on a.id = (x ->> 'id')::uuid
    left join ai_interviews ai on ai.application_id = a.id and ai.purged_at is null), '[]'::jsonb);
end $$;
select pg_temp.copy_grants('app.interviews_today(uuid)'::regprocedure, 'app.interviews_today_pre620(uuid)'::regprocedure);
revoke all on function app.interviews_today_pre620(uuid) from public, anon, authenticated;
grant execute on function app.interviews_today_pre620(uuid) to service_role;

-- ================================================================ 3. purged with the notes
create function app.interview_checks_purge() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update interview_scores set checks = '{}'::jsonb where application_id = new.id and checks <> '{}'::jsonb;
  return null;
end $$;
revoke all on function app.interview_checks_purge() from public, anon, authenticated;
grant execute on function app.interview_checks_purge() to service_role;
create trigger job_applications_purge_checks after update of purged_at on job_applications
  for each row when (new.purged_at is not null and old.purged_at is null) execute function app.interview_checks_purge();
