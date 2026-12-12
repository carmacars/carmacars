-- 6601 (REQ-1052, Dec 12): the Admin connector can sort a car's detail photos again. photo_resort {vehicle}: every photo of the
-- car filed as a detail ("other") that is not being sorted is queued for the vision sort (app.photo_resort_queue, 2780). A photo
-- that says "queued" but has no job (lost, or its worker died; the Levante and Bentayga showed 3 and 5 for days) is cleared first,
-- so it is queued for real. Photos already sorted under the current standard, and those with a job running, are left alone.
-- Answer: queued, stuck_cleared, already_running. Admins only; runs through the same preview, then confirm path as every connector write.
-- SCHEMA_MARKER 6601. No applied migration is edited.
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

create function app.photo_resort_car(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v uuid; r record; n_queued integer := 0; n_cleared integer := 0; n_running integer := 0;
begin
  perform app.assert_admin(p_by);
  v := nullif(coalesce(p ->> 'vehicle', p ->> 'vehicle_id'), '')::uuid;
  if v is null or not exists (select 1 from vehicles x where x.id = v) then raise exception 'No car %', coalesce(p ->> 'vehicle', p ->> 'vehicle_id', '') using errcode = 'P0002'; end if;
  for r in select ph.id, ph.resort from vehicle_photos ph
            where ph.vehicle_id = v and ph.shot_type = 'other' and ph.replaced_at is null and ph.status <> 'rejected' and nullif(ph.original_path, '') is not null
            order by ph.sort_order, ph.created_at, ph.id loop
    if exists (select 1 from listing_jobs j where j.vehicle_photo_id = r.id and j.kind = 'photo_resort' and j.status in ('queued', 'running')) then
      n_running := n_running + 1;
      continue;
    end if;
    if r.resort ->> 'decision' = 'queued' then
      update vehicle_photos set resort = null where id = r.id;
      n_cleared := n_cleared + 1;
    end if;
    if app.photo_resort_queue(p_by, r.id) then n_queued := n_queued + 1; end if;
  end loop;
  return jsonb_build_object('vehicle', v, 'queued', n_queued, 'stuck_cleared', n_cleared, 'already_running', n_running);
end $$;
revoke all on function app.photo_resort_car(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.photo_resort_car(uuid, jsonb) to service_role;

-- the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6601;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('ops_do', 'admin_do') and p_name = 'photo_resort' then
    perform app.door_begin(p_user, p_aal);
    return app.photo_resort_car(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6601(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6601(uuid, text, text, text, jsonb)'::regprocedure);

-- the connector's name for the action (the record shown before and after is the car, as for publish_car)
alter function app.api_action(text) rename to api_action_pre6601;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'photo_resort' then '{"call":"admin_do","name":"photo_resort","target":"vehicle"}'::jsonb
    else app.api_action_pre6601(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre6601(text)'::regprocedure);
