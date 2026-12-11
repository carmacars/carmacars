-- REQ-162 (owner Nov 28: "How many monthly active users do we have?"): one read gives the unique visitors of the last 30
-- days (counted as one set of browsers, never a sum of weeks) and the signed-in users active in the last 30 days, by
-- renter, owner and staff. Toronto days: today and the 29 days before it. Unique visitors leave out bots and staff, as
-- app.visitor_weeks does; signed-in users leave out bots only (staff are the staff line). A person who holds two roles is
-- counted in each line and once in the total. Read only: Admin and the staff the Visitors page serves; the connector read
-- visitor_active_users is Admin only. No applied migration is edited: app.door and app.api_call are wrapped.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function app.visitor_active_users(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_day date := app.today() - 29;
  v_from timestamptz := ((app.today() - 29)::timestamp at time zone 'America/Toronto');
  v_kept date := (select app.local_date(min(started_at)) from visitor_sessions);
  v_visitors bigint;
  v_signed jsonb;
begin
  if p_by is null or not (app.user_is_admin(p_by) or app.user_is_staff(p_by)) then
    raise exception 'Only staff read the visitors' using errcode = '42501';
  end if;
  select count(distinct s.visitor_id) into v_visitors from visitor_sessions s
   where s.exclude_reason is null and s.started_at >= v_from;
  select jsonb_build_object(
      'renters', count(*) filter (where exists (select 1 from renters r where r.user_id = u.user_id)
                                      or exists (select 1 from user_roles x where x.user_id = u.user_id and x.role = 'renter')),
      'owners', count(*) filter (where exists (select 1 from owners o where o.user_id = u.user_id)
                                     or exists (select 1 from user_roles x where x.user_id = u.user_id and x.role = 'owner')),
      'staff', count(*) filter (where exists (select 1 from user_roles x where x.user_id = u.user_id and x.role in ('admin', 'va', 'field'))),
      'total', count(*)) into v_signed
    from (select distinct s.user_id from visitor_sessions s
           where s.user_id is not null and s.started_at >= v_from and coalesce(s.exclude_reason, '') <> 'bot') u;
  return jsonb_build_object(
    'days', 30, 'from', v_day, 'to', app.today(),
    'unique_visitors', case when v_kept is null or v_kept > v_day then null else v_visitors end,
    'signed_in_active', v_signed,
    'visits_kept_since', v_kept,
    'note', 'The last 30 Toronto days, today included. unique_visitors counts each browser once (bots and staff left out) and is null when the kept visits do not reach back 30 days. signed_in_active counts each signed-in person once per line; a person with two roles is in both lines and once in the total.');
end $$;
comment on function app.visitor_active_users(uuid) is 'REQ-162 (5830): unique visitors and signed-in active users of the last 30 days, read only, for staff.';

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5830;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('admin_read', 'va_read') and p_name = 'visitor_active_users' then
    perform app.door_begin(p_user, p_aal);
    if p_call = 'va_read' then perform app.assert_live_staff(p_user); end if;
    return app.visitor_active_users(p_user);
  end if;
  return app.door_pre5830(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5830(uuid, text, text, text, jsonb)'::regprocedure);

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre5830;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_result jsonb;
begin
  if p_tool <> 'visitor_active_users' then return app.api_call_pre5830(p_hash, p_tool, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:read', p_tool, a, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    if not app.user_is_admin(k.user_id) then raise exception 'Only an Admin reads the visitors' using errcode = '42501'; end if;
    v_result := app.visitor_active_users(k.user_id);
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, a, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client) values (k.id, k.user_id, p_tool, p_tool, a, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre5830(text, text, jsonb, text)'::regprocedure);

revoke all on function app.visitor_active_users(uuid) from public, anon, authenticated;
revoke all on function app.door_pre5830(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function app.api_call_pre5830(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function app.visitor_active_users(uuid) to service_role;
grant execute on function app.door_pre5830(uuid, text, text, text, jsonb) to service_role;
grant execute on function app.api_call_pre5830(text, text, jsonb, text) to service_role;
