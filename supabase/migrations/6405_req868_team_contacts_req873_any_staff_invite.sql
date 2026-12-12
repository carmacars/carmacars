-- 6405 (REQ-868, REQ-873): a manager sees how to reach each person on their team, and any staff member adds a salesperson.
-- The owner (Dec 7):
--   REQ-868: "Managers should be able to see the staff under them, as well as their emails and phone numbers."
--   REQ-873: "If a staff member wants to open a salesperson under them, they should be able to. Even if they're not a manager,
--     It should allow them to do it".
-- 1. app.team_row (the line of My team and of one team member) now carries the person's email and phone. It is read only
--    through app.my_team_read and app.team_member_read, which already refuse anyone but that person's manager. These are staff
--    contacts (never a customer's, REQ-613).
-- 2. app.manager_invite_account (5670) no longer asks for the manager mark: an active, fully onboarded staff member invites a
--    salesperson, who joins the inviter's team (staff_profiles.manager_id). It does not make the inviter a manager: the team's
--    hours, pay and activity stay visible to managers and Admins only.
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
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6405: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter function app.team_row(uuid) rename to team_row_pre6405;
create function app.team_row(p_member uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.team_row_pre6405(p_member) || (select jsonb_build_object('email', u.email, 'phone', u.phone) from users u where u.id = p_member)
$$;
select pg_temp.copy_grants('app.team_row(uuid)'::regprocedure, 'app.team_row_pre6405(uuid)'::regprocedure);

select pg_temp.patch_fn('app.manager_invite_account(uuid, jsonb)'::regprocedure,
  '  if not app.staff_is_manager(p_admin) then raise exception ''Only a manager invites a salesperson'' using errcode = ''42501''; end if;',
  '  if not (app.staff_is_manager(p_admin) or (app.staff_is_member(p_admin) and app.staff_fully_onboarded(p_admin))) then
    raise exception ''Only a staff member who finished onboarding invites a salesperson'' using errcode = ''42501'';   -- 6405 (REQ-873)
  end if;');
