-- 7447 (REQ-1303, Abbas Dec 24: "when you're updating the Academy, you're not forcing people to redo it"): an Academy update never
-- makes staff take something again. A new text, lesson, quiz question or pass mark never did (a pass is a row of
-- academy_attempts). A new section or practice run still could:
--   - a migration had to call app.academy_grandfather itself (7393 forgot), and until it did, the triggers of the same insert had
--     already closed the portal and handed back the person's leads;
--   - two sections added together each looked at the other as not passed, so nobody was let off; the same for two practice runs;
--   - staff who had finished but were not approved yet, and Sales staff past their basics, were not let off.
-- Now the database does it by itself, in the insert, before anything else looks:
--   1. app.academy_keep_finished: who does not need the added sections (they stay open to them, as "New, optional").
--   2. a trigger on academy_path_sections calls it; academy_grandfather keeps working on the same rule.
--   3. the practice trigger (6231) works on the whole insert, and also when a run is given to one more path.
--   4. app.academy_path_progress says which sections are new and optional for the person.
-- New hires and people part way through take the new parts, as before. No row is changed by this migration.
set local check_function_bodies = off;

-- p_added: [{"path_code", "section_id"}]. A person does not need a section added to a path when they had passed every other
-- section of that path, or, for Sales (their portal opens on the basics), every other basic one and the new one is basic.
create function app.academy_keep_finished(p_added jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  with added as (select x.path_code, x.section_id from jsonb_to_recordset(p_added) x(path_code text, section_id uuid)),
  old as (select ps.path_code, ps.section_id, row_number() over (partition by ps.path_code order by ps.sort) <= p.core_count as core
            from academy_path_sections ps join academy_paths p on p.code = ps.path_code
           where not exists (select 1 from added a where a.path_code = ps.path_code and a.section_id = ps.section_id)),
  who as (select sp.user_id, app.academy_hours_role(sp.user_id) as hours, app.academy_paths_of(sp.user_id)
                   || case when 'sales' = any (coalesce(sp.functions, '{}')) or sp.sales_opt_in_at is not null then array[app.fx_sales_path(sp.user_id)] else '{}' end as paths
            from staff_profiles sp)
  insert into academy_grandfathered (user_id, section_id)
  select distinct w.user_id, a.section_id
    from who w join added a on a.path_code = any (w.paths)
   where not exists (select 1 from old o where o.path_code = a.path_code and not app.academy_passed(w.user_id, o.section_id))
         -- the first sections of a new path: only for someone who had finished everything else
         and (exists (select 1 from old o where o.path_code = a.path_code)
              or (exists (select 1 from old o where o.path_code = any (w.paths))   -- nothing to have finished is not finished
                  and not exists (select 1 from old o where o.path_code = any (w.paths) and not app.academy_passed(w.user_id, o.section_id))))
      or (not w.hours and app.academy_is_core(a.path_code, a.section_id)
          and exists (select 1 from old o where o.path_code = a.path_code)
          and not exists (select 1 from old o where o.path_code = a.path_code and o.core and not app.academy_passed(w.user_id, o.section_id)))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.academy_keep_finished(jsonb) from public, anon, authenticated;
grant execute on function app.academy_keep_finished(jsonb) to service_role;
comment on function app.academy_keep_finished(jsonb) is 'REQ-1303 (7447): sections added to paths are not required of staff who had finished. Called by the trigger on academy_path_sections.';

create function app.academy_sections_added() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.academy_keep_finished((select jsonb_agg(jsonb_build_object('path_code', r.path_code, 'section_id', r.section_id)) from new_rows r));
  return null;
end $$;
revoke all on function app.academy_sections_added() from public, anon, authenticated;
grant execute on function app.academy_sections_added() to service_role;
-- the name sorts before academy_path_sections_onboarding and z_leads_ok_forget: they must see it done
create trigger academy_path_sections_a_keep_finished after insert on academy_path_sections
  referencing new table as new_rows for each statement execute function app.academy_sections_added();

create or replace function app.academy_grandfather(p_slug text) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_section uuid := (select id from academy_sections where slug = p_slug);
  n integer;
begin
  if v_section is null then raise exception 'No academy section %', p_slug using errcode = 'P0002'; end if;
  n := app.academy_keep_finished((select coalesce(jsonb_agg(jsonb_build_object('path_code', path_code, 'section_id', section_id)), '[]') from academy_path_sections where section_id = v_section));
  perform app.staff_onboarding_refresh_all();
  return n;
end $$;
comment on function app.academy_grandfather(text) is 'REQ-795 (7421), REQ-1303 (7447): the insert into academy_path_sections does this by itself; kept for the migrations that call it.';

-- practice runs: the whole insert at once, and a run given to one more path
drop trigger practice_run_added on academy_practice_runs;
create or replace function app.practice_run_added() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_added jsonb;
begin
  if tg_op = 'INSERT' then
    select jsonb_agg(jsonb_build_object('code', r.code, 'paths', r.paths, 'before', '{}'::text[])) into v_added from new_rows r;
  else
    select jsonb_agg(jsonb_build_object('code', r.code, 'paths', r.paths, 'before', o.paths)) into v_added from new_rows r join old_rows o on o.code = r.code where not r.paths <@ o.paths;
  end if;
  if v_added is null then return null; end if;
  insert into academy_practice_skipped (user_id, run_code)
  with added as (select * from jsonb_to_recordset(v_added) x(code text, paths text[], before text[])),
  who as (select sp.user_id, app.practice_paths(sp.user_id) as paths from staff_profiles sp)
  select w.user_id, a.code from who w join added a on a.paths && w.paths and not a.before && w.paths
   where app.academy_done_pre6030(w.user_id)
     and not exists (select 1 from academy_practice_runs r
                      where r.paths && w.paths
                        and not exists (select 1 from added x where x.code = r.code and not x.before && w.paths)
                        and not exists (select 1 from academy_practice_done d where d.user_id = w.user_id and d.run_code = r.code)
                        and not exists (select 1 from academy_practice_skipped k where k.user_id = w.user_id and k.run_code = r.code))
  on conflict do nothing;
  return null;
end $$;
create trigger practice_run_added after insert on academy_practice_runs
  referencing new table as new_rows for each statement execute function app.practice_run_added();
create trigger practice_run_paths after update on academy_practice_runs
  referencing old table as old_rows new table as new_rows for each statement execute function app.practice_run_added();

-- the page: "New, optional" for a section the person was let off and has not passed themselves
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7447: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.academy_path_progress(uuid,text)'::regprocedure, '''core'', app.academy_is_core(p.code, s.id),',
  '''core'', app.academy_is_core(p.code, s.id), ''new_optional'', exists (select 1 from academy_grandfathered g where g.user_id = p_user and g.section_id = s.id) and not app.academy_passed_pre6230(p_user, s.id),');
