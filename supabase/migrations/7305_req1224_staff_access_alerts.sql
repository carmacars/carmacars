-- 7305 (REQ-1224, Dec 19): a staff member reported locked out after the townhall unlock (7260); field staff not told of jobs.
-- Live probes (req-live-audit, Dec 19 05:50Z): the person was no longer suspended (7260 lifted the lock, the restored email
-- was sent), but Bookings still sent them to an academy lesson they had passed weeks before (7290 skipped only passes from
-- 14 days before the stuck-page assignment). And at least 10 active staff, 4 or more of them field staff, were suspended for
-- inactivity (no portal sign-in for 5 days); app.staff_notice_block (3113) then muted every staff notice to them, job
-- assignments included (20 or more muted in a week).
--   1. A lesson the person passed (any time, not voided) is never required again (BR-493: "The academy just pops up on the
--      screen even tho I finished it already"); open holds that match close now; no new hold is made for a passed lesson.
--   2. Work alerts (a field job assigned or changed, the day's jobs, a job or work item assigned) reach a person even while
--      suspended, by email, text and push.
--   3. Field work counts as activity for the inactivity rule: a field job the person started or finished, a shift clocked.
--      (Portal and phone app use already count: every door call touches staff_seen.)
--   4. Every active staff member suspended for inactivity now is unlocked once (the staff_access_restored email goes to each).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7305: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. a passed lesson is never required again
create or replace function app.academy_required(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'area', a.area, 'path', a.path_code, 'section', s.slug, 'title', s.title,
           'href', '/staff/academy/' || a.path_code || '/' || s.slug, 'reason', a.reason, 'at', a.created_at) order by a.created_at), '[]'::jsonb)
    from academy_assignments a join academy_sections s on s.id = a.section_id
   where a.user_id = p_user and a.done_at is null
     and not exists (select 1 from academy_attempts t where t.user_id = a.user_id and t.section_id = a.section_id and t.passed and not t.voided)
     and not app.academy_waived(p_user)
     and not app.agreement_locked(p_user)
     and not exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.onboarding_exempt)
$$;

update academy_assignments a set done_at = now()
 where a.done_at is null
   and exists (select 1 from academy_attempts t where t.user_id = a.user_id and t.section_id = a.section_id and t.passed and not t.voided);

select pg_temp.patch_fn('public.academy_assign_stuck(uuid,jsonb)'::regprocedure,
  'and t.passed and not t.voided and t.created_at > now() - interval ''14 days'') then',
  'and t.passed and not t.voided) then');

-- ================================================================ 2. work alerts pass a suspension
create function app.staff_work_code(p_code text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p_code like 'staff_field_job%' or p_code in ('job_assigned', 'work_assigned'), false)
$$;

create or replace function app.staff_notice_block(p_user uuid, p_code text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when p_user is null or app.user_is_admin(p_user) then null
    when coalesce((select u.staff_notices_off from users u where u.id = p_user), false) then 'not sent: staff notifications turned off'
    when p_code in ('staff_access_suspended', 'staff_access_restored') then null
    when app.staff_work_code(p_code) then null
    when exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.inactive_locked_at is not null) then 'not sent: staff access suspended'
  end
$$;

select pg_temp.patch_fn('app.push_staff_block()'::regprocedure,
  'app.staff_notice_block(new.user_id, null)', 'app.staff_notice_block(new.user_id, new.code)');

-- ================================================================ 3. field work counts as activity
create or replace function app.staff_last_active(sp staff_profiles) returns timestamptz
language sql stable security definer set search_path = public, app, pg_temp as $$
  select greatest(sp.last_seen_at, sp.inactive_unlocked_at, (select x.last_seen_at from staff_seen x where x.user_id = sp.user_id),
                  (select u.last_sign_in_at from users u where u.id = sp.user_id), sp.created_at,
                  (select max(greatest(j.started_at, j.completed_at)) from field_jobs j where j.assigned_to = sp.user_id),
                  (select max(coalesce(f.ended_at, f.started_at)) from field_shifts f where f.staff_id = sp.user_id and f.voided_at is null))
$$;

-- ================================================================ 4. the inactivity suspensions lifted once
insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
select null, 'staff_unlocked', 'staff_profiles', sp.user_id::text, jsonb_build_object('reason', 'REQ-1224: inactivity suspensions lifted once (work alerts were muted)', 'locked_at', sp.inactive_locked_at)
  from staff_profiles sp
 where sp.inactive_locked_at is not null and sp.lock_reason = 'inactivity' and sp.is_active and not app.staff_is_test(sp.user_id);

update staff_profiles sp set inactive_locked_at = null, inactive_unlocked_at = now(), inactive_warned_at = null, last_seen_at = now()
 where sp.inactive_locked_at is not null and sp.lock_reason = 'inactivity' and sp.is_active and not app.staff_is_test(sp.user_id);

revoke all on function app.staff_work_code(text) from public, anon, authenticated;
grant execute on function app.staff_work_code(text) to service_role;
