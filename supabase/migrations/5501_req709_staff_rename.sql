-- 5501 (REQ-709, Dec 4): an Admin changes a staff member's name, and a name change request reaches the Admins with an alert.
-- The owner, Dec 2: "staff should have the ability to change their name if they've mistyped it, and we should be able to change
-- their name for them as well. For example, somebody said they submitted a request to change their name, but we don't have anywhere
-- to see that request. We didn't even get notified either."
--   1. app.staff_rename: an Admin sets a staff member's full name. It goes through the same record as a request (name_change_requests,
--      approved by that Admin), so the log and the To do stay one trail: a waiting request of that person is approved with the new name.
--      Door: admin_do staff_rename. Connector: rename_staff (preview, then confirm).
--   2. A new name change request raises the staff alert name_change_asked (Admins, in the app and on the phone) beside the To do,
--      which links to /admin. Before, the To do was the only trace (normal priority, folded under "less urgent").
-- No applied migration is edited: app.door and app.api_action are wrapped.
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

-- ================================================================ 1. an Admin renames a staff member
-- p: {user_id, full_name, reason (optional)}
create function app.staff_rename(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_user uuid;
  v_name text := nullif(btrim(regexp_replace(coalesce(p ->> 'full_name', ''), '\s+', ' ', 'g')), '');
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_cur text;
  n name_change_requests;
begin
  perform app.assert_admin(p_by);
  begin
    v_user := nullif(coalesce(p ->> 'user_id', p ->> 'user'), '')::uuid;
  exception when invalid_text_representation then v_user := null;
  end;
  if v_user is null or not exists (select 1 from staff_profiles sp where sp.user_id = v_user) then
    raise exception 'Pick a staff member' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) < 3 or length(v_name) > 120 then
    raise exception 'Write the full name, 3 to 120 characters' using errcode = '22023';
  end if;
  v_cur := coalesce(app.self_legal_name(v_user), '');
  if lower(v_name) = lower(v_cur) then raise exception 'That is already their name on file' using errcode = '22023'; end if;
  v_reason := left(coalesce(v_reason, 'Changed by an Admin'), 500);

  select * into n from name_change_requests where user_id = v_user and status = 'requested' for update;
  if n.id is null then
    insert into name_change_requests (user_id, current_name, requested_name, reason) values (v_user, v_cur, v_name, v_reason) returning * into n;
  elsif n.requested_name is distinct from v_name then
    update name_change_requests set requested_name = v_name where id = n.id;
  end if;
  perform app.name_change_decide(p_by, jsonb_build_object('id', n.id, 'decision', 'approve', 'note', v_reason));

  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'staff_rename', 'users', v_user::text, jsonb_build_object('full_name', v_cur), jsonb_build_object('full_name', v_name, 'reason', v_reason));
  return jsonb_build_object('ok', true, 'user_id', v_user, 'from', v_cur, 'full_name', v_name, 'request_id', n.id);
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5501;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_do' and p_name = 'staff_rename' then
    perform app.door_begin(p_user, p_aal);
    return app.staff_rename(p_user, coalesce(p, '{}'::jsonb));
  end if;
  return app.door_pre5501(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5501(uuid, text, text, text, jsonb)'::regprocedure);

alter function app.api_action(text) rename to api_action_pre5501;
create function app.api_action(p_tool text) returns jsonb
language sql immutable as $$
  select case p_tool
    when 'rename_staff' then '{"call":"admin_do","name":"staff_rename","target":"staff"}'::jsonb
    else app.api_action_pre5501(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre5501(text)'::regprocedure);

-- ================================================================ 2. a request reaches the Admins
insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort, pref_type) values
  ('name_change_asked', 'Someone asked to change their name', 'Team', '{admin}', 'normal', 'alerts', true, false,
   '5501 (REQ-709): a staff member, owner or investor asked to change the legal name on their agreements. Approve or decline it on To do.', 134, 'staff_system')
on conflict (rule) do nothing;

create function app.name_change_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  begin
    perform app.staff_alert('name_change_asked', 'tasks', new.id, new.id::text, left(new.title, 140), left(coalesce(new.detail, ''), 240),
      jsonb_build_object('path_admin', '/admin', 'path_staff', '/staff/tasks'));
  exception when others then raise warning 'name change alert: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists name_change_alert on tasks;
create trigger name_change_alert after insert on tasks for each row when (new.task_type = 'name_change_approve' and new.queue = 'admin')
  execute function app.name_change_alert();

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['staff_rename', 'name_change_alert', 'door_pre5501', 'api_action_pre5501']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- SCHEMA_MARKER 5501
