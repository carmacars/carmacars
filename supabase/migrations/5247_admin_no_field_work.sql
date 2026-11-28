-- 5247 (REQ-158, Nov 28 12:05): an Admin account has no field work of its own. The owner: "You should remove the field
-- staff, whatever, from my admin account, obviously." Cause: 0880 and 5241 made any Admin with a field job or a held shift
-- field staff (app.admin_field_jobs), so the owner's Admin showed "Working as: Admin | Field work" and field pages.
--   1. app.admin_field_jobs: an Admin is field staff only when he holds the field function himself (an active staff
--      profile with field in its functions, given in Staff settings). Every other Admin sees the field portal through
--      "view as" only. The 5241 door (his own shift calls as a field person) still works for that Admin.
--   2. app.is_field_person: 5241 replaced it from the 0880 text and lost what came after: the onboarding gate (1151,
--      app.staff_gate_ok: a field person still in onboarding stays out of his own field role, suite 99_r40_partner_sourced)
--      and pg_temp last on the search path (suite 99_r48sec_security). Both are back; the 5241 run-as stays.
-- No applied migration is edited: the functions are replaced with the same signature.
create or replace function app.admin_field_jobs(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_user is not null and app.user_is_admin(p_user)
     and exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.is_active and 'field' = any (sp.functions))
$$;

create or replace function app.is_field_person(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select (exists (
    select 1 from user_roles r join users u on u.id = r.user_id
      join staff_profiles sp on sp.user_id = r.user_id and 'field' = any (sp.functions) and sp.is_active
     where r.user_id = p_user and r.role = 'field' and u.status = 'active') and app.staff_gate_ok(p_user))
    or (p_user is not null and coalesce(current_setting('app.admin_field_as', true), '') = p_user::text)
$$;

revoke all on function app.admin_field_jobs(uuid) from public, anon, authenticated;
revoke all on function app.is_field_person(uuid) from public, anon, authenticated;
grant execute on function app.admin_field_jobs(uuid) to service_role;
grant execute on function app.is_field_person(uuid) to service_role;
