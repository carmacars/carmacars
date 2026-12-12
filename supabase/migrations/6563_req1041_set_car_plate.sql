-- 6563 (REQ-1041): the connector's set_car_plate.
-- Abbas, Dec 12 2026: "We need to make sure every single car's license plate is on file."
-- Dec 12 audit: 139 of 167 cars had no plate in list_cars. 133 are a partner's cars (01 Motors, Sauga City: no VIN, no plate
-- by design, 5212 leaves them out), 6 are our own cars still onboarding. 5212 (REQ-141) already gives a car of ours without a
-- plate the Fleet To do "Plate needed", refuses to publish or hand it over, and has the call vehicle_plate_set (own checks:
-- a real plate, 2 to 8 characters, not on another car in the fleet; logged). What was missing is that the connector had no
-- tool for it, so a plate found in mail, a permit or a photo could not be saved. set_car_plate is that tool (admin_do).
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

alter function app.api_action(text) rename to api_action_pre6563;
create function app.api_action(p_tool text) returns jsonb
language sql immutable as $$
  select case p_tool
    when 'set_car_plate' then '{"call":"admin_do","name":"vehicle_plate_set","target":"vehicle"}'::jsonb
    else app.api_action_pre6563(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6563(text)'::regprocedure);

-- SCHEMA_MARKER 6563
