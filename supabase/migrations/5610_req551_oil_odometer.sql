-- 5610: REQ-551. The next oil change due and the current odometer are required when a car is added (Dec 2, 14:26).
-- The owner: "When onboarding vehicles ... there should be a mandatory field ... that tells us when the oil change is next
-- due ... and the current odometer ... into the maintenance dashboard." Dec 4: also when an owner adds another car from
-- their own page.
--   1. vehicle_service_items.stated_next_due_km: the km at which an item is next due as given when the car was added (or by
--      staff later), with the day it was given. app.maint_refresh (0089) works the next due out from the last service; with
--      no service recorded since the stated day, the stated km is the next due for that item (status, detail and the
--      projected date as for any km interval). A service recorded later takes over as before.
--   2. app.add_owner_vehicle takes next_oil_change_km beside odometer_km and puts it on the car's Oil and filter item (the
--      odometer already goes on the car, a 'car' reading, 0089). The forms that add a car (the owner's application and Add
--      a vehicle, staff's Add a car for an owner, the VIN list) require both and the server actions refuse a car without
--      them. Not refused here: 27 database test files add cars without them; moving the refusal into the database is
--      listed as a follow-up in the REQ-551 entry.
--   3. The VIN list (app.owner_add_vins) takes odometer_km and next_oil_change_km on each car and applies them to the
--      cars it makes.
--   4. app.maint_set_stated_due(p_by, vehicle, item, km): Admin or Fleet sets the stated next due of a car's item.
-- No applied migration is edited: functions are wrapped (_pre5610).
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

-- ================================================================ 1. the stated next due
alter table vehicle_service_items
  add column if not exists stated_next_due_km integer check (stated_next_due_km between 1 and 2000000),
  add column if not exists stated_on date,
  add column if not exists stated_by uuid references users (id);
comment on column vehicle_service_items.stated_next_due_km is 'REQ-551 (5610): the km at which the item is next due as given when the car was added (or by staff); used while no service is recorded since stated_on.';

alter function app.maint_refresh(uuid, date) rename to maint_refresh_pre5610;
create function app.maint_refresh(p_vehicle uuid, p_today date default null) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  d date := coalesce(p_today, app.today());
  res text;
  it record;
  cur integer;
  rate numeric;
  soon integer;
  st text; pd date; det text;
  ran boolean := false;
begin
  res := app.maint_refresh_pre5610(p_vehicle, p_today);
  if res is null then return null; end if;
  for it in
    select vi.item_code, vi.stated_next_due_km as nk, r.soon_km
      from vehicle_service_items vi join app.maint_rules(p_vehicle) r on r.code = vi.item_code
     where vi.vehicle_id = p_vehicle and vi.stated_next_due_km is not null and r.active
       and (vi.last_done_on is null or vi.last_done_on < vi.stated_on)
  loop
    if not ran then
      ran := true;
      cur := app.maint_current_km(p_vehicle);
      rate := (app.maint_km_per_day(p_vehicle, d) ->> 'rate')::numeric;
    end if;
    soon := coalesce(it.soon_km, (app.settings(d)).maint_due_soon_km);
    st := case when cur is null then 'unknown' when cur >= it.nk then 'overdue' when cur >= it.nk - soon then 'due_soon' else 'ok' end;
    pd := case when coalesce(rate, 0) > 0 and cur is not null then d + greatest(ceil((it.nk - cur) / rate), 0)::integer end;
    det := 'Next at ' || app.maint_km_text(it.nk) || ' (as given when the car was added)' || case when cur is null then ': record the odometer' else '' end;
    if st = 'overdue' then det := det || ' (' || app.maint_km_text(cur - it.nk) || ' over)'; end if;
    update vehicle_service_items set status = st, next_due_km = it.nk, next_due_on = null, projected_due_on = pd, detail = det,
           status_changed_at = case when status is distinct from st then now() else status_changed_at end, updated_at = now()
     where vehicle_id = p_vehicle and item_code = it.item_code
       and (status, next_due_on, next_due_km, projected_due_on, detail) is distinct from (st, null::date, it.nk, pd, det);
  end loop;
  if not ran then return res; end if;  -- nothing stated: the result of 0089 stands
  return coalesce((select x.status from vehicle_service_items x join app.maint_rules(p_vehicle) r on r.code = x.item_code and r.active
                    where x.vehicle_id = p_vehicle and x.status in ('overdue', 'due_soon', 'unknown', 'ok')
                    order by app.maint_status_rank(x.status) limit 1), 'ok');
end $$;
select pg_temp.copy_grants('app.maint_refresh(uuid, date)'::regprocedure, 'app.maint_refresh_pre5610(uuid, date)'::regprocedure);
revoke all on function app.maint_refresh_pre5610(uuid, date) from public, anon, authenticated;

-- the stated due of one item (no permission check: callers check)
create function app.maint_state_due(p_by uuid, p_vehicle uuid, p_item text, p_km integer) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_km is null or p_km < 1 or p_km > 2000000 then raise exception 'Enter the km at which it is next due' using errcode = '22023'; end if;
  insert into vehicle_service_items (vehicle_id, item_code) values (p_vehicle, p_item) on conflict do nothing;
  update vehicle_service_items set stated_next_due_km = p_km, stated_on = app.today(), stated_by = p_by, updated_at = now()
   where vehicle_id = p_vehicle and item_code = p_item;
  perform app.maint_refresh(p_vehicle);
end $$;
revoke all on function app.maint_state_due(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function app.maint_state_due(uuid, uuid, text, integer) to service_role;

-- 4. Admin or Fleet sets it later
create function app.maint_set_stated_due(p_by uuid, p_vehicle uuid, p_item text, p_km integer) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet')) then
    raise exception 'Not permitted: an Admin or Fleet sets when a service is next due' using errcode = '42501';
  end if;
  if not exists (select 1 from service_items where code = p_item) then raise exception 'Unknown service item' using errcode = '22023'; end if;
  perform app.maint_state_due(p_by, p_vehicle, p_item, p_km);
  return (select jsonb_build_object('vehicle_id', vehicle_id, 'item', item_code, 'next_due_km', next_due_km, 'status', status, 'detail', detail)
            from vehicle_service_items where vehicle_id = p_vehicle and item_code = p_item);
end $$;
revoke all on function app.maint_set_stated_due(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function app.maint_set_stated_due(uuid, uuid, text, integer) to service_role;

-- ================================================================ 2. required when a car is added
create function app.req551_km(p jsonb, p_key text) returns integer language sql immutable as $$
  select case when coalesce(p ->> p_key, '') ~ '^\s*[0-9][0-9 ,]{0,9}\s*$' then nullif(regexp_replace(p ->> p_key, '[\s,]', '', 'g'), '')::integer end
$$;

alter function app.add_owner_vehicle(uuid, jsonb, uuid, uuid) rename to add_owner_vehicle_pre5610;
create function app.add_owner_vehicle(p_owner uuid, p_v jsonb, p_by uuid default null, p_application uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_odo integer := app.req551_km(p_v, 'odometer_km');
  v_oil integer := app.req551_km(p_v, 'next_oil_change_km');
  v_out jsonb;
  v_id uuid;
begin
  v_out := app.add_owner_vehicle_pre5610(p_owner, p_v - 'next_oil_change_km' || case when v_odo between 1 and 2000000 then jsonb_build_object('odometer_km', v_odo) else '{}'::jsonb end, p_by, p_application);
  v_id := nullif(v_out ->> 'vehicle_id', '')::uuid;
  if v_id is not null and v_oil between 1 and 2000000 then perform app.maint_state_due(p_by, v_id, 'oil_filter', v_oil); end if;
  return v_out;
end $$;
select pg_temp.copy_grants('app.add_owner_vehicle(uuid, jsonb, uuid, uuid)'::regprocedure, 'app.add_owner_vehicle_pre5610(uuid, jsonb, uuid, uuid)'::regprocedure);
revoke all on function app.add_owner_vehicle_pre5610(uuid, jsonb, uuid, uuid) from public, anon, authenticated;

-- ================================================================ 3. the VIN list
alter function app.owner_add_vins(uuid, jsonb) rename to owner_add_vins_pre5610;
create function app.owner_add_vins(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb;
  res jsonb;
  v_vin text;
  v_id uuid;
  v_odo integer;
  v_oil integer;
begin
  res := app.owner_add_vins_pre5610(p_by, p);
  if coalesce((p ->> 'preview')::boolean, false) or coalesce((res ->> 'good')::integer, 0) = 0 or jsonb_typeof(coalesce(p -> 'cars', 'null')) <> 'array' then return res; end if;
  for x in select * from jsonb_array_elements(p -> 'cars') loop
    v_odo := app.req551_km(x, 'odometer_km'); v_oil := app.req551_km(x, 'next_oil_change_km');
    continue when coalesce(v_odo, 0) not between 1 and 2000000 and coalesce(v_oil, 0) not between 1 and 2000000;
    v_vin := app.clean_vin(upper(regexp_replace(coalesce(x ->> 'vin', ''), '[\s-]', '', 'g')));
    -- only a car this call made (a row refused, such as a car already on the account, is left alone)
    continue when not exists (select 1 from jsonb_array_elements(coalesce(res -> 'rows', '[]'::jsonb)) w where w ->> 'vin' = v_vin and (w ->> 'ok')::boolean);
    v_id := null;
    select z.id into v_id from vehicles z where upper(z.vin) = v_vin and z.owner_id = nullif(p ->> 'owner_id', '')::uuid and z.created_at >= now() order by z.created_at desc limit 1;
    continue when v_id is null;
    if v_odo between 1 and 2000000 then
      update vehicles set odometer_km = v_odo where id = v_id and coalesce(odometer_km, 0) < v_odo;  -- the 'car' reading (0089 trigger)
    end if;
    if v_oil between 1 and 2000000 then perform app.maint_state_due(p_by, v_id, 'oil_filter', v_oil); end if;
  end loop;
  return res;
end $$;
select pg_temp.copy_grants('app.owner_add_vins(uuid, jsonb)'::regprocedure, 'app.owner_add_vins_pre5610(uuid, jsonb)'::regprocedure);
revoke all on function app.owner_add_vins_pre5610(uuid, jsonb) from public, anon, authenticated;

revoke all on function app.req551_km(jsonb, text) from public, anon, authenticated;
grant execute on function app.req551_km(jsonb, text) to service_role;

-- ================================================================ 5. backfill (REQ-551): the next oil change of one owner's five cars, as the owner gave them on Dec 2
-- (only cars that exist: a database without them, such as the test database, changes nothing)
do $$
declare r record;
begin
  for r in select * from (values ('7315bf3e-19fc-43e8-af36-5b7f0f6be139'::uuid, 107000), ('80cd1419-a47b-4a47-bba8-5b14fd67ddf0'::uuid, 133000),
                                 ('209f6a1c-cd59-4d82-a57d-0e386339e9be'::uuid, 118000), ('9f22210a-7745-41c5-9133-826e1174eec4'::uuid, 136000),
                                 ('fd8c51bf-d1fe-4023-b698-849b69116a2e'::uuid, 65000)) t (vehicle_id, km)
  loop
    if exists (select 1 from vehicles where id = r.vehicle_id) then perform app.maint_state_due(null, r.vehicle_id, 'oil_filter', r.km); end if;
  end loop;
end $$;
