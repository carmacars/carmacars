-- 6341 (REQ-856): Admin > Agents "Set up all agents". One Admin step makes the six agent accounts and a working key for each, so nobody
-- signs in as an agent. An agent account is a user row with the Admin role and no sign-in (an address on the .invalid domain: no
-- email can reach it, no password or code exists). Each call revokes the agent's earlier "office agent" keys and makes a new one.
-- Admin access is limited to the addresses in site_settings.admin_allowed_emails (0054), so each agent address is added to that list;
-- an .invalid address cannot receive mail or sign in, so the list grows by no person.
-- The website makes the secrets and sends only their SHA-256 here. Admin only, step-up checked like every API key action.
create function app.agent_setup_make(p_admin uuid, p_hashes jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r agent_roles; v_u uuid; v_k record; v_done text[] := '{}';
begin
  perform app.assert_admin(p_admin);
  perform app.door_begin(p_admin, 'aal2');
  if jsonb_typeof(p_hashes) <> 'object' then raise exception 'Send a hash for each role' using errcode = '22023'; end if;
  for r in select * from agent_roles order by role loop
    if not (p_hashes ? r.role) or coalesce(p_hashes -> r.role ->> 'hash', '') !~ '^[0-9a-f]{64}$' then continue; end if;
    v_u := r.user_id;
    if v_u is null then
      insert into users (email, full_name, status) values ('agent-' || r.role || '@agents.invalid', left('Agent ' || r.label, 80), 'active')
      on conflict (lower(email)) do update set status = 'active' returning id into v_u;
      update site_settings set admin_allowed_emails = admin_allowed_emails || array['agent-' || r.role || '@agents.invalid']
       where singleton and not ('agent-' || r.role || '@agents.invalid' = any (admin_allowed_emails));
      insert into user_roles (user_id, role, granted_by) values (v_u, 'admin', p_admin) on conflict do nothing;
      update agent_roles set user_id = v_u, updated_by = p_admin, updated_at = now() where role = r.role;
    end if;
    for v_k in select id from api_keys where user_id = v_u and kind = 'key' and revoked_at is null and name like 'office agent %' loop
      perform app.api_key_revoke(p_admin, v_k.id);
    end loop;
    perform app.api_key_create(p_admin, v_u, 'office agent ' || r.role, array['admin:read', 'admin:write'], p_hashes -> r.role ->> 'hash', left(coalesce(p_hashes -> r.role ->> 'prefix', ''), 16));
    v_done := v_done || r.role;
  end loop;
  return jsonb_build_object('ok', true, 'roles', to_jsonb(v_done));
end $$;

create function public.server_agent_setup_make(p_admin uuid, p_hashes jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.agent_setup_make(p_admin, p_hashes) $$;

revoke all on function app.agent_setup_make(uuid, jsonb), public.server_agent_setup_make(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.agent_setup_make(uuid, jsonb), public.server_agent_setup_make(uuid, jsonb) to service_role;
