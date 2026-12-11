-- 6407 (REQ-872, Abbas Dec 7): "their auto responses for each staff member include their own extension numbers".
-- app.mp_team_read (the Marketing tab's data) now also carries the person's own extension: ext = {extension, key, phone}
-- (key is the Quo menu option, null until Quo has it; phone is the company number). Nothing else changes.
-- SCHEMA_MARKER 6407.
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

alter function app.mp_team_read(uuid, jsonb) rename to mp_team_read_pre6407;
create function app.mp_team_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language sql volatile security definer set search_path = public, app, pg_temp as $$
  select app.mp_team_read_pre6407(p_by, p) || jsonb_build_object('ext',
    (select jsonb_build_object('extension', l.extension, 'key', (app.settings()).phone_ext_key,
              'phone', coalesce(app.phone_display(app.phone_our_number()), (select coalesce(ss.phone_display, ss.phone) from site_settings ss limit 1)))
       from staff_phone_lines l where l.user_id = p_by limit 1))
$$;
select pg_temp.copy_grants('app.mp_team_read(uuid, jsonb)'::regprocedure, 'app.mp_team_read_pre6407(uuid, jsonb)'::regprocedure);
