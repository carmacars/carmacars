-- 5507 (REQ-565; Dec 4 gap list): "managers should be handling live call interviews for us or with us". 5504 put a booked call on every
-- active manager's calendar. Here:
--   1. the invite's link opens a staff page the manager can use (/staff/interview/<id>: who, which role, when, the call link), because the
--      Admin hiring page is for Admins only; an Admin keeps the Admin page;
--   2. the interviewing manager says "I will manage this person" (or takes it back): job_applications.manager_pick. When the person is hired
--      (or already is), the pick becomes their manager (app.staff_team_set, as the system admin), and the application's note says so.
-- A manager sees the name, the role, the time and the call link only: no email, phone or answers.
-- No applied migration is edited: app.door and app.staff_calendar_events are patched from their live definitions.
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
  if position(p_old in d) = 0 then raise exception '5507: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table job_applications
  add column if not exists manager_pick uuid references users (id) on delete set null,
  add column if not exists manager_pick_at timestamptz;
create index if not exists job_applications_manager_pick_idx on job_applications (manager_pick) where manager_pick is not null;
comment on column job_applications.manager_pick is 'REQ-565 (5507): the manager who interviewed this person and chose to manage them; it becomes their manager when they are hired.';

-- what a manager (or an Admin) sees of a booked call
create function app.manager_interview_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  a job_applications;
  r hiring_roles;
  v_slot interview_slots;
begin
  if not (app.staff_is_manager(p_by) or app.user_is_admin(p_by)) then raise exception 'Managers only' using errcode = '42501'; end if;
  select * into a from job_applications where id = nullif(p ->> 'id', '')::uuid and purged_at is null;
  if a.id is null then raise exception 'Interview not found' using errcode = 'P0002'; end if;
  select * into r from hiring_roles where id = a.role_id;
  select * into v_slot from interview_slots where id = a.slot_id;
  return jsonb_build_object('id', a.id, 'name', a.full_name, 'role', coalesce(r.title, 'a role'), 'status', a.status,
    'starts_at', v_slot.starts_at, 'ends_at', v_slot.ends_at, 'meet_url', nullif(btrim(coalesce(a.meet_url, '')), ''),
    'phone_call', not coalesce(r.remote, false), 'mine', a.manager_pick = p_by, 'picked', a.manager_pick is not null,
    'picked_by', case when a.manager_pick is null then null else app.staff_display_name(a.manager_pick) end,
    'is_admin', app.user_is_admin(p_by));
end $$;

-- the choice: p {id, manage (true: I will manage this person; false: take it back)}
create function app.manager_interview_pick(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a job_applications;
  v_manage boolean := coalesce((p ->> 'manage')::boolean, true);
  v_msg text;
begin
  if not app.staff_is_manager(p_by) then raise exception 'Only a manager chooses to manage a person' using errcode = '42501'; end if;
  select * into a from job_applications where id = nullif(p ->> 'id', '')::uuid and purged_at is null for update;
  if a.id is null then raise exception 'Interview not found' using errcode = 'P0002'; end if;
  if v_manage then
    if a.manager_pick is not null and a.manager_pick <> p_by then
      raise exception '% has already chosen to manage this person', app.staff_display_name(a.manager_pick) using errcode = '23514';
    end if;
    update job_applications set manager_pick = p_by, manager_pick_at = now(), updated_at = now() where id = a.id returning * into a;
    v_msg := format('Manager %s chose to manage this person.', app.staff_display_name(p_by));
  else
    if a.manager_pick is distinct from p_by then raise exception 'You have not chosen this person' using errcode = '23514'; end if;
    update job_applications set manager_pick = null, manager_pick_at = null, updated_at = now() where id = a.id returning * into a;
    v_msg := format('Manager %s took back the choice to manage this person.', app.staff_display_name(p_by));
  end if;
  update job_applications set note = concat_ws(E'\n', note, v_msg) where id = a.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'manager_interview_pick', 'job_applications', a.id::text, jsonb_build_object('manage', v_manage));
  return jsonb_build_object('ok', true, 'manage', v_manage);
end $$;

-- hired (or picked after the hire): the pick becomes their manager
create function app.manager_pick_apply() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.hired_user_id is not null and new.manager_pick is not null and app.staff_is_manager(new.manager_pick) then
    begin
      perform app.staff_team_set(app.system_admin(), jsonb_build_object('user_id', new.hired_user_id, 'manager_id', new.manager_pick));
    exception when others then raise warning 'manager pick not applied for %: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
create trigger job_applications_manager_pick after update of hired_user_id, manager_pick on job_applications for each row
  when (new.hired_user_id is not null and new.manager_pick is not null) execute function app.manager_pick_apply();

revoke all on function app.manager_interview_read(uuid, jsonb), app.manager_interview_pick(uuid, jsonb), app.manager_pick_apply() from public, anon, authenticated;
grant execute on function app.manager_interview_read(uuid, jsonb), app.manager_interview_pick(uuid, jsonb), app.manager_pick_apply() to service_role;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5507;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call in ('ops_read', 'va_read', 'admin_read') and p_name = 'manager_interview') or (p_call in ('ops_do', 'va_do') and p_name = 'manager_interview_pick') then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'manager_interview' then app.manager_interview_read(p_user, coalesce(p, '{}'::jsonb))
                       else app.manager_interview_pick(p_user, coalesce(p, '{}'::jsonb)) end;
  end if;
  return app.door_pre5507(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5507(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5507(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5507(uuid, text, text, text, jsonb) to service_role;

-- the calendar invite's link: an Admin opens the Admin page, a manager the staff page
select pg_temp.patch_fn('app.staff_calendar_events(timestamptz)'::regprocedure,
  $o$base.b || '/admin/hiring/' || a.id$o$,
  $n$base.b || case when app.user_is_admin(ad.user_id) then '/admin/hiring/' else '/staff/interview/' end || a.id$n$);
