-- 7120 (REQ-364; owner Oct 27): Admin > Hiring > Roles and links shows the OnlineJobs.ph post of each remote assistant role, built
-- from the role itself (summary, duties, hours, pay, requirements), with no link to our site and a line about the other roles. The
-- roles list of app.hiring_read gains each role's summary, details and function. No applied migration is edited: app.hiring_read is
-- wrapped.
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

alter function app.hiring_read(uuid, jsonb) rename to hiring_read_pre7120;
create function app.hiring_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.hiring_read_pre7120(p_by, p);
begin
  if jsonb_typeof(v -> 'roles') = 'array' then
    v := jsonb_set(v, '{roles}', coalesce((
      select jsonb_agg(e || coalesce((select jsonb_build_object('summary', r.summary, 'details', coalesce(r.details, '{}'::jsonb), 'va_function', r.va_function)
                                        from hiring_roles r where r.id::text = e ->> 'id'), '{}'::jsonb) order by o)
        from jsonb_array_elements(v -> 'roles') with ordinality x(e, o)), '[]'::jsonb));
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.hiring_read(uuid,jsonb)'::regprocedure, 'app.hiring_read_pre7120(uuid,jsonb)'::regprocedure);
revoke all on function app.hiring_read_pre7120(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.hiring_read_pre7120(uuid, jsonb) to service_role;
