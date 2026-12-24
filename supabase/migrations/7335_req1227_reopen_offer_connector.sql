-- REQ-1227 (Abbas Dec 20: "Reopen them" on the expired offers card): the connector reopens an expired offer as the Admin button
-- Reopen offer does (admin action reopen_expired: app.reopen_offer, new dates when the pickup has passed, the car must still be free,
-- the usual offer email and text, open for the hours given). Wraps the newest app.api_action; no function body is copied.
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

alter function app.api_action(text) rename to api_action_pre7335;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'reopen_offer' then '{"call":"admin_do","name":"reopen_expired","target":"booking"}'::jsonb
    else app.api_action_pre7335(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7335(text)'::regprocedure);
revoke all on function app.api_action_pre7335(text) from public, anon, authenticated;
grant execute on function app.api_action_pre7335(text) to service_role;
