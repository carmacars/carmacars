-- 5820 (REQ-220, Nov 29 and Dec 2): RentalCover on or off per partner and per car.
-- The owner, Nov 29: "All O1 cars should not accept rental cover. However, you can accept it on all of the other cars for
-- now. But keep that as a feature that we can turn on later." Dec 2: "It should stay on for the 01 motors cars that they
-- state are no insurance needed."
--   1. partners.rentalcover_enabled (on by default): off for 01 Motors here. A car of a partner with it off is offered the
--      Protection Plan only when the car is marked "Insurance included: no personal auto policy needed".
--   2. vehicles.rentalcover_mode: empty follows the partner rule above; 'on' or 'off' wins for that car (any car).
--   3. app.rentalcover_check (1202) reads both first, so every path that offers or refuses the plan (the request form,
--      the offer, the checkout quote, the bookings trigger) follows the switch. The value cap stays after it.
--   4. Admin and Fleet set them: the partner page (Protection Plan) and the car page (Value for the Protection Plan).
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

-- ================================================================ 1. the switches
alter table partners add column if not exists rentalcover_enabled boolean not null default true;
comment on column partners.rentalcover_enabled is 'REQ-220 (5820): the Protection Plan (RentalCover) may be offered on this partner''s cars. Off: only on its cars marked insurance included, or a car switched on by itself.';
alter table vehicles add column if not exists rentalcover_mode text check (rentalcover_mode in ('on', 'off'));
comment on column vehicles.rentalcover_mode is 'REQ-220 (5820): the Protection Plan on this car: on or off; empty follows its partner (on for every car that is not a partner''s).';

-- 01 Motors starts off (the owner, Nov 29)
update partners set rentalcover_enabled = false where lower(btrim(business_name)) = '01 motors';

-- ================================================================ 2. the switch, then the value cap
alter function app.rentalcover_check(uuid) rename to rentalcover_check_pre5820;
create function app.rentalcover_check(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when sw.on_ then c else c || jsonb_build_object('allowed', false,
           'reason', 'The Protection Plan is not offered for this car: choose your own policy with OPCF 27, or credit card coverage.') end
         || jsonb_build_object('car_mode', sw.mode, 'partner_enabled', sw.partner_on, 'switch_on', sw.on_)
    from app.rentalcover_check_pre5820(p_vehicle) c,
         lateral (select v.rentalcover_mode as mode, p.rentalcover_enabled as partner_on,
                         case when v.rentalcover_mode is not null then v.rentalcover_mode = 'on'
                              when p.id is null or p.rentalcover_enabled then true
                              else v.insurance_included end as on_
                    from vehicles v left join partners p on p.id = v.partner_id where v.id = p_vehicle) sw
$$;
select pg_temp.copy_grants('app.rentalcover_check(uuid)'::regprocedure, 'app.rentalcover_check_pre5820(uuid)'::regprocedure);

-- ================================================================ 3. the partner page shows them
alter function app.partner_detail(uuid, uuid) rename to partner_detail_pre5820;
create function app.partner_detail(p_by uuid, p_id uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select d || jsonb_build_object('rentalcover_enabled', (select p.rentalcover_enabled from partners p where p.id = p_id))
    from app.partner_detail_pre5820(p_by, p_id) d where d is not null
$$;
select pg_temp.copy_grants('app.partner_detail(uuid, uuid)'::regprocedure, 'app.partner_detail_pre5820(uuid, uuid)'::regprocedure);

alter function app.partner_car_row(uuid) rename to partner_car_row_pre5820;
create function app.partner_car_row(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select r || jsonb_build_object('rentalcover_mode', v.rentalcover_mode, 'rentalcover_allowed', (app.rentalcover_check(p_vehicle) ->> 'allowed')::boolean)
    from app.partner_car_row_pre5820(p_vehicle) r join vehicles v on v.id = p_vehicle
$$;
select pg_temp.copy_grants('app.partner_car_row(uuid)'::regprocedure, 'app.partner_car_row_pre5820(uuid)'::regprocedure);

-- ================================================================ 4. the actions (Admin, Fleet)
create function app.rentalcover_switch_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_vehicle uuid := nullif(p ->> 'vehicle_id', '')::uuid;
  v_partner uuid := nullif(p ->> 'partner_id', '')::uuid;
  v_mode text := nullif(btrim(coalesce(p ->> 'rentalcover_mode', '')), '');
  v_before jsonb;
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet')) then
    raise exception 'Only an Admin or Fleet turns the Protection Plan on or off' using errcode = '42501';
  end if;
  if v_vehicle is not null then
    if v_mode is not null and v_mode not in ('on', 'off') then raise exception 'Choose on, off or the partner''s rule' using errcode = '22023'; end if;
    select jsonb_build_object('rentalcover_mode', rentalcover_mode) into v_before from vehicles where id = v_vehicle for update;
    if v_before is null then raise exception 'Car not found' using errcode = 'P0002'; end if;
    update vehicles set rentalcover_mode = v_mode where id = v_vehicle;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'rentalcover_switch_save', 'vehicles', v_vehicle::text, v_before, jsonb_build_object('rentalcover_mode', v_mode));
    return jsonb_build_object('ok', true, 'rentalcover', app.rentalcover_check(v_vehicle));
  end if;
  if v_partner is not null then
    if not (p ? 'rentalcover_enabled') then raise exception 'Say whether the Protection Plan is on' using errcode = '22023'; end if;
    select jsonb_build_object('rentalcover_enabled', rentalcover_enabled) into v_before from partners where id = v_partner for update;
    if v_before is null then raise exception 'Partner not found' using errcode = 'P0002'; end if;
    update partners set rentalcover_enabled = coalesce((p ->> 'rentalcover_enabled')::boolean, false) where id = v_partner;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (p_by, 'rentalcover_switch_save', 'partners', v_partner::text, v_before,
            jsonb_build_object('rentalcover_enabled', coalesce((p ->> 'rentalcover_enabled')::boolean, false)));
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'Name a car or a partner' using errcode = '22023';
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5820;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('admin_do', 'ops_do') and p_name = 'rentalcover_switch_save' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.rentalcover_switch_save(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5820(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5820(uuid, text, text, text, jsonb)'::regprocedure);

revoke all on function app.rentalcover_switch_save(uuid, jsonb), app.rentalcover_check_pre5820(uuid), app.partner_detail_pre5820(uuid, uuid),
  app.partner_car_row_pre5820(uuid), app.door_pre5820(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.rentalcover_switch_save(uuid, jsonb), app.rentalcover_check_pre5820(uuid), app.partner_detail_pre5820(uuid, uuid),
  app.partner_car_row_pre5820(uuid), app.door_pre5820(uuid, text, text, text, jsonb) to service_role;
