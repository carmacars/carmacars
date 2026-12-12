-- 6411 (REQ-882, Mahad edit 32, approved by Abbas Dec 11): "Staff add a car by hand when the car is not in our fleet (make, model, year,
-- plate, colour, who owns it, daily price, notes), so a salesperson can send an offer for it."
-- The car is a vehicles row marked outside_fleet: owned by the company owner record, never listed on the site, off the public calendar
-- (status out_of_service) but selectable in the offer form. It is NOT on our insurance until an Admin confirms coverage: every such car raises
-- one Admin To do (priority high) "Confirm insurance before any pickup", and the offer form flags the car "Not on our insurance".
-- Staff who may send offers (Admin, customer service, sales) add it; the rate card carries the daily price (weekly 7x, monthly 30x).
-- SCHEMA_MARKER 6411.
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

create function app.manual_car_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_role text := app.offer_role(p_by);
  v_year integer := nullif(p ->> 'year', '')::integer;
  v_make text := left(btrim(coalesce(p ->> 'make', '')), 40);
  v_model text := left(btrim(coalesce(p ->> 'model', '')), 60);
  v_plate text := nullif(upper(regexp_replace(coalesce(p ->> 'plate', ''), '\s', '', 'g')), '');
  v_colour text := nullif(left(btrim(coalesce(p ->> 'colour', '')), 40), '');
  v_source text := nullif(left(btrim(coalesce(p ->> 'source', '')), 200), '');
  v_notes text := nullif(left(btrim(coalesce(p ->> 'notes', '')), 500), '');
  v_rate bigint := nullif(p ->> 'daily_rate_cents', '')::bigint;
  v_dep bigint := coalesce(nullif(p ->> 'deposit_cents', '')::bigint, 100000);
  v_car uuid;
  v_dup uuid;
begin
  if v_role is null then raise exception 'An Admin, customer service or sales adds a car not in the fleet' using errcode = '42501'; end if;
  if v_make = '' or v_model = '' or coalesce(v_year, 0) not between 1980 and extract(year from now())::integer + 2 or v_plate is null then
    raise exception 'The car not in the fleet: its year, make, model and plate' using errcode = '22023';
  end if;
  if v_source is null then raise exception 'Who owns the car, or where it comes from (the source)' using errcode = '22023'; end if;
  if v_rate is null or v_rate <= 0 or v_rate > 1000000 then raise exception 'The daily price, in cents (more than 0)' using errcode = '22023'; end if;
  if v_dep < 0 or v_dep > 1000000 then raise exception 'deposit_cents: the deposit in cents' using errcode = '22023'; end if;
  -- the same plate typed twice gives the same car, never a second row
  select id into v_dup from vehicles where upper(regexp_replace(coalesce(plate, ''), '\s', '', 'g')) = v_plate and retired_at is null limit 1;
  if v_dup is not null then
    if (select outside_fleet from vehicles where id = v_dup) then
      return jsonb_build_object('vehicle_id', v_dup, 'name', app.vehicle_name(v_dup), 'existing', true);
    end if;
    raise exception 'That plate is a car of our fleet: choose it in the list' using errcode = '23505';
  end if;

  insert into vehicles (owner_id, supply_type, year, make, model, colour, plate, status, bookings_enabled, outside_fleet, added_by, notes)
  values (app.company_owner_id(), 'company', v_year, v_make, v_model, v_colour, v_plate, 'out_of_service', true, true, p_by,
          'Not on our insurance (typed in by hand). Source: ' || v_source || coalesce('. ' || v_notes, ''))
  returning id into v_car;
  insert into rate_cards (vehicle_id, daily_rate_cents, weekend_rate_cents, weekly_rate_cents, monthly_rate_cents, km_allowance_per_day,
                          overage_cents_per_km, deposit_cents, delivery_fee_cents, pickup_fee_cents, set_by)
  values (v_car, v_rate, (ceil(v_rate * 1.15 / 100.0) * 100)::bigint, v_rate * 7, v_rate * 30, 200, 75, v_dep, 7500, 7500, p_by);  -- weekend above daily (0271): +15% to the dollar

  perform app.raise_task(p_type => 'manual_car_coverage',
    p_title => 'Confirm insurance for ' || app.vehicle_name(v_car) || ' before any pickup',
    p_detail => 'A car not in our fleet was added by hand (' || v_source || '). It is NOT on our insurance. Before the renter picks it up: confirm the owner''s '
                || 'insurance or add it to ours, check the registration and the owner''s consent, and tell the salesperson. Retire the car when the rental is over.',
    p_vehicle => v_car, p_priority => 'high', p_queue => 'admin', p_dedupe => 'manual_car_coverage:' || v_car, p_created_by => p_by);
  return jsonb_build_object('vehicle_id', v_car, 'name', app.vehicle_name(v_car), 'existing', false);
end $$;
revoke all on function app.manual_car_create(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.manual_car_create(uuid, jsonb) to service_role;

-- the offer form lists the car and flags it
alter function app.staff_offer_form(uuid, jsonb) rename to staff_offer_form_pre6411;
create function app.staff_offer_form(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.staff_offer_form_pre6411(p_by, p);
begin
  return v || jsonb_build_object('cars', coalesce((select jsonb_agg(c || jsonb_build_object('outside_fleet', coalesce(vv.outside_fleet, false)) order by n)
    from jsonb_array_elements(coalesce(v -> 'cars', '[]'::jsonb)) with ordinality x(c, n)
    left join vehicles vv on vv.id = (c ->> 'id')::uuid), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.staff_offer_form(uuid, jsonb)'::regprocedure, 'app.staff_offer_form_pre6411(uuid, jsonb)'::regprocedure);

-- the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6411;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_do', 'admin_do', 'va_do') and p_name = 'manual_car_create' then
    perform app.door_begin(p_user, p_aal);
    return app.manual_car_create(p_user, p_);
  end if;
  return app.door_pre6411(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6411(uuid, text, text, text, jsonb)'::regprocedure);
