-- 5241 (REQ-150, Nov 28 11:12): an Admin opens his own field shifts. The owner: "I'm testing out the field stuff page and it
-- seems like when I click on my shift it says the server is busy". The live error: GET /staff/field/shifts, "Not permitted".
-- Cause: an Admin with a field job of his own is field staff for the portal (app.admin_field_jobs, 0880: app.my_roles says
-- field, app.user_is_field lets field_read in), but the shift calls check app.is_field_person (0880, 0931, 1770, 5136):
-- a field role and a field staff profile, which an Admin does not have. The page asked my_shifts and failed.
--   1. app.admin_field_jobs: also an Admin holding a shift (field_shift_plans: claimed or put there by Fleet or an Admin,
--      not cancelled, not ended more than a day ago). Such an Admin is field staff for the portal (my_roles, user_is_field).
--   2. app.is_field_person: also the Admin named in the transaction setting app.admin_field_as, which only the door sets,
--      only for the field person's own shift calls (below), only for an Admin with field work of his own (1).
--   3. app.door: the shift calls of an Admin with field work run as a field person for himself: my_shifts, and taking,
--      giving up, swapping a shift and the standing shifts. Nothing else changes for him (pay, sales, the automatic
--      assignment still read the field staff profile).
-- No applied migration is edited: the functions are replaced with the same signature, or wrapped (_pre5241).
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

-- 1. an Admin with field work of his own: a field job (0880) or a shift
create or replace function app.admin_field_jobs(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select p_user is not null and app.user_is_admin(p_user)
     and (exists (select 1 from field_jobs j where j.assigned_to = p_user and j.status <> 'cancelled' and (j.completed_at is null or j.completed_at > now() - interval '24 hours'))
       or exists (select 1 from field_shift_plans s where s.staff_id = p_user and s.cancelled_at is null and s.ends_at > now() - interval '24 hours'))
$$;

-- 2. the field person check, with the Admin the door runs as a field person for his own shifts
create or replace function app.is_field_person(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from user_roles r join users u on u.id = r.user_id
      join staff_profiles sp on sp.user_id = r.user_id and 'field' = any (sp.functions) and sp.is_active
     where r.user_id = p_user and r.role = 'field' and u.status = 'active')
    or (p_user is not null and coalesce(current_setting('app.admin_field_as', true), '') = p_user::text)
$$;

-- 3. the door: an Admin's own shift calls
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5241;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb;
begin
  if ((p_call = 'field_read' and p_name = 'my_shifts')
      or (p_call = 'field_do' and p_name in ('shift_take', 'shift_drop', 'shift_cancel', 'offer_claim', 'swap_ask', 'swap_answer', 'standing_add', 'standing_end', 'standing_skip')))
     and not app.is_field_person(p_user) and app.admin_field_jobs(p_user) then
    perform set_config('app.admin_field_as', p_user::text, true);
    begin
      v := app.door_pre5241(p_user, p_aal, p_call, p_name, p);
    exception when others then
      perform set_config('app.admin_field_as', '', true);
      raise;
    end;
    perform set_config('app.admin_field_as', '', true);
    return v;
  end if;
  return app.door_pre5241(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5241(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5241(uuid, text, text, text, jsonb) from public, anon, authenticated;
