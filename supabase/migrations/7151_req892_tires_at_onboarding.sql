-- 7151 (REQ-892, Dec 7; built Dec 13): the tire size and whether winter, summer, all-season or all-weather tires are on
-- the car are asked when the car is added, by the owner too. The owner: "we have to be able to see if they're winter
-- tires or summer tires during owner onboarding. That should be one of the things that we ask people for each of their
-- car information, or that we have to fill out ourselves." 6415 stored them (vehicles.tire_size, tire_season) only
-- through app.vehicle_set_tires, an Admin or Fleet action, so a size an owner typed when adding a car was dropped.
--   1. app.tires_check(p): the size as printed on the tire and the season, cleaned and checked as vehicle_set_tires does;
--      both optional.
--   2. app.add_owner_vehicle (the owner's application, Add a vehicle, staff's Add a car for an owner) and
--      app.owner_add_vins (the VIN list of the owner portal, staff and a fleet supplier) store them on the car they make.
-- No applied migration is edited: both functions are wrapped (_pre7151).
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

-- ================================================================ 1. the check
create function app.tires_check(p jsonb) returns jsonb
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare
  v_size text := nullif(upper(regexp_replace(btrim(coalesce(p ->> 'tire_size', '')), '\s+', '', 'g')), '');
  v_season text := nullif(p ->> 'tire_season', '');
begin
  if v_season is not null and v_season not in ('summer', 'winter', 'all_season', 'all_weather') then raise exception 'Choose summer, winter, all-season or all-weather tires' using errcode = '22023'; end if;
  if v_size is not null and v_size !~ '^[0-9]{3}/[0-9]{2}[A-Z]{0,2}R?[0-9]{2}[A-Z0-9]{0,6}$' and v_size !~ '^[0-9]{2}X[0-9.]{3,5}R[0-9]{2}$' then
    raise exception 'Type the tire size as printed on the tire, for example 225/45R17' using errcode = '22023';
  end if;
  return jsonb_build_object('tire_size', v_size, 'tire_season', v_season);
end $$;
revoke all on function app.tires_check(jsonb) from public, anon, authenticated;
grant execute on function app.tires_check(jsonb) to service_role;

-- ================================================================ 2a. one car added
alter function app.add_owner_vehicle(uuid, jsonb, uuid, uuid) rename to add_owner_vehicle_pre7151;
create function app.add_owner_vehicle(p_owner uuid, p_v jsonb, p_by uuid default null, p_application uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t jsonb := app.tires_check(p_v);
  v_out jsonb := app.add_owner_vehicle_pre7151(p_owner, p_v - 'tire_size' - 'tire_season', p_by, p_application);
  v_id uuid := nullif(v_out ->> 'vehicle_id', '')::uuid;
begin
  if v_id is not null and (t ->> 'tire_size' is not null or t ->> 'tire_season' is not null) then
    update vehicles set tire_size = t ->> 'tire_size', tire_season = t ->> 'tire_season' where id = v_id;
  end if;
  return v_out;
end $$;
select pg_temp.copy_grants('app.add_owner_vehicle(uuid, jsonb, uuid, uuid)'::regprocedure, 'app.add_owner_vehicle_pre7151(uuid, jsonb, uuid, uuid)'::regprocedure);
revoke all on function app.add_owner_vehicle_pre7151(uuid, jsonb, uuid, uuid) from public, anon, authenticated;

-- ================================================================ 2b. the VIN list
alter function app.owner_add_vins(uuid, jsonb) rename to owner_add_vins_pre7151;
create function app.owner_add_vins(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb;
  t jsonb;
  res jsonb;
  v_vin text;
begin
  -- a size or season that is not right stops the list before any car is made
  if jsonb_typeof(coalesce(p -> 'cars', 'null')) = 'array' then
    for x in select * from jsonb_array_elements(p -> 'cars') loop perform app.tires_check(x); end loop;
  end if;
  res := app.owner_add_vins_pre7151(p_by, p);
  if coalesce((p ->> 'preview')::boolean, false) or coalesce((res ->> 'good')::integer, 0) = 0 or jsonb_typeof(coalesce(p -> 'cars', 'null')) <> 'array' then return res; end if;
  for x in select * from jsonb_array_elements(p -> 'cars') loop
    t := app.tires_check(x);
    continue when t ->> 'tire_size' is null and t ->> 'tire_season' is null;
    v_vin := app.clean_vin(upper(regexp_replace(coalesce(x ->> 'vin', ''), '[\s-]', '', 'g')));
    -- only a car this call made (a row refused, such as a car already on the account, is left alone)
    continue when not exists (select 1 from jsonb_array_elements(coalesce(res -> 'rows', '[]'::jsonb)) w where w ->> 'vin' = v_vin and (w ->> 'ok')::boolean);
    update vehicles z set tire_size = t ->> 'tire_size', tire_season = t ->> 'tire_season'
     where z.id = (select y.id from vehicles y where upper(y.vin) = v_vin and y.owner_id = nullif(p ->> 'owner_id', '')::uuid and y.created_at >= now()
                    order by y.created_at desc limit 1);
  end loop;
  return res;
end $$;
select pg_temp.copy_grants('app.owner_add_vins(uuid, jsonb)'::regprocedure, 'app.owner_add_vins_pre7151(uuid, jsonb)'::regprocedure);
revoke all on function app.owner_add_vins_pre7151(uuid, jsonb) from public, anon, authenticated;
