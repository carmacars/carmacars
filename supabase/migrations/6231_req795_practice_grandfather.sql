-- 6231 (REQ-795, hotfix Dec 6): a practice run added after someone finished never holds them. 6030 exempted the staff who were done
-- at its deploy once (staff_profiles.practice_exempt); a run added later (the extra runs of REQ-794) had no such rule, so it would
-- hold finished staff the way the train 3 academy sections did (6230). Now, when a run is added, every person who is done today
-- (sections passed, every other run of their paths done or skipped) gets that run skipped (academy_practice_skipped). People
-- partway through and new hires still do it. app.academy_practice_left and app.academy_practice leave skipped runs out.
set local check_function_bodies = off;

create table if not exists academy_practice_skipped (
  user_id  uuid not null references users (id) on delete cascade,
  run_code text not null references academy_practice_runs (code) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, run_code)
);
create index if not exists academy_practice_skipped_run on academy_practice_skipped (run_code);
comment on table academy_practice_skipped is 'REQ-795 (6231): runs a person need not do because they had finished the rest before the run was added.';
alter table academy_practice_skipped enable row level security;
revoke all on academy_practice_skipped from public, anon, authenticated;
grant all on academy_practice_skipped to service_role;
create policy admin_all on academy_practice_skipped for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_academy_practice_skipped after insert or update or delete on academy_practice_skipped for each row execute function app.audit_row();

create or replace function app.academy_practice_left(p_user uuid) returns int
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when coalesce((select sp.practice_exempt from staff_profiles sp where sp.user_id = p_user), false) then 0 else (
    select count(*)::int from academy_practice_runs r
     where r.paths && app.practice_paths(p_user)
       and not exists (select 1 from academy_practice_done d where d.user_id = p_user and d.run_code = r.code)
       and not exists (select 1 from academy_practice_skipped k where k.user_id = p_user and k.run_code = r.code)) end
$$;

create or replace function app.academy_practice(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with p as (select app.practice_paths(p_user) as paths, coalesce(app.user_is_admin(p_user), false) as admin,
                    coalesce((select sp.practice_exempt from staff_profiles sp where sp.user_id = p_user), false) as exempt)
  select jsonb_build_object('left', app.academy_practice_left(p_user), 'exempt', (select exempt from p), 'all', (select admin from p),
    'runs', coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'title', r.title, 'paths', to_jsonb(r.paths),
              'required', r.paths && (select paths from p) and not (select exempt from p) and k.user_id is null,
              'done', d.user_id is not null, 'done_at', d.done_at, 'mode', d.mode, 'mistakes', d.mistakes, 'seconds', d.seconds, 'times', d.times) order by r.sort), '[]'::jsonb))
    from academy_practice_runs r left join academy_practice_done d on d.user_id = p_user and d.run_code = r.code
    left join academy_practice_skipped k on k.user_id = p_user and k.run_code = r.code
   where (select admin from p) or r.paths && (select paths from p)
$$;

-- a run is added: everyone who is done without it does not need it
create function app.practice_run_added() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  insert into academy_practice_skipped (user_id, run_code)
  select sp.user_id, new.code from staff_profiles sp
   where new.paths && app.practice_paths(sp.user_id)
     and app.academy_done_pre6030(sp.user_id)
     and not exists (select 1 from academy_practice_runs r
                      where r.code <> new.code and r.paths && app.practice_paths(sp.user_id)
                        and not exists (select 1 from academy_practice_done d where d.user_id = sp.user_id and d.run_code = r.code)
                        and not exists (select 1 from academy_practice_skipped k where k.user_id = sp.user_id and k.run_code = r.code))
  on conflict do nothing;
  return null;
end $$;
revoke all on function app.practice_run_added() from public, anon, authenticated;
grant execute on function app.practice_run_added() to service_role;
create trigger practice_run_added after insert on academy_practice_runs for each row execute function app.practice_run_added();
do $$ declare g text; begin
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.academy_done_pre6030(uuid)', 'execute') then
      execute format('grant execute on function app.academy_practice_left(uuid) to %I', g);
      execute format('grant execute on function app.academy_practice(uuid) to %I', g);
    end if;
  end loop;
end $$;
