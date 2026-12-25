-- 6415 (outage group 2, Dec 11 2026): check-out condition, every check-out for field people, photo matching, tire facts.
--
-- 1. A check-out records what the staff member found: dirt, a smell, smoke, pet hair (Abbas: "Need to be able to report scent and
--    dirt and smoke during check out"). handover_one_screen takes p.condition and writes the report's cleanliness and odour;
--    the cleaning fee is drafted from them when the report's details are completed, as for every return.
-- 2. app.handovers_due lists EVERY car on rent as a check-out, not only the ones due in the next days (Abbas: "Why does [person 67]
--    only see 4 of the checkouts? He should see all of them").
-- 3. app.handover_photo_match: for photos picked in bulk, the check-ins and check-outs near each photo's capture time.
-- 4. vehicles.tire_size and tire_season, set by Admin or Fleet (app.vehicle_set_tires).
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

-- ===================================================================== 1. condition at a check-out
alter function app.handover_one_screen(uuid, jsonb) rename to handover_one_screen_pre6415;
create function app.handover_one_screen(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_c jsonb := case when jsonb_typeof(p -> 'condition') = 'object' then p -> 'condition' else null end;
  v_dirt boolean := coalesce((v_c ->> 'dirt')::boolean, false);
  v_scent boolean := coalesce((v_c ->> 'scent')::boolean, false);
  v_smoke boolean := coalesce((v_c ->> 'smoke')::boolean, false);
  v_pet boolean := coalesce((v_c ->> 'pet')::boolean, false);
  v_grade text;
  v_said text;
  r jsonb;
begin
  r := app.handover_one_screen_pre6415(p_by, p - 'condition');
  if v_c is null or p ->> 'kind' is distinct from 'return' or (r ->> 'report_id') is null then return r; end if;
  v_grade := case when v_smoke then 'smoking' when v_dirt and v_scent then 'heavy' when v_scent then 'heavy' when v_pet then 'pet'
                  when v_dirt then 'cleaning' else 'clean' end;
  v_said := concat_ws(', ', case when v_dirt then 'dirt' end, case when v_scent then 'a smell' end, case when v_smoke then 'smoke' end, case when v_pet then 'pet hair' end);
  update condition_reports
     set cleanliness = case when v_grade = 'clean' then coalesce(cleanliness, 'clean') else v_grade end,
         odour = case when v_scent or v_smoke then true else odour end,
         notes = case when v_said = '' then notes
                      else left(concat_ws(' ', notes, format('[Found at check-out: %s%s]', v_said, case when nullif(btrim(coalesce(v_c ->> 'note', '')), '') is null then '' else ': ' || left(btrim(v_c ->> 'note'), 300) end)), 4000) end
   where id = (r ->> 'report_id')::uuid and kind = 'return';
  return r || jsonb_build_object('condition', v_grade);
end $$;
select pg_temp.copy_grants('app.handover_one_screen(uuid, jsonb)'::regprocedure, 'app.handover_one_screen_pre6415(uuid, jsonb)'::regprocedure);
revoke all on function app.handover_one_screen_pre6415(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.handover_one_screen_pre6415(uuid, jsonb) to service_role;

-- ===================================================================== 2. every car on rent is a check-out
create or replace function app.handovers_due(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_days integer := least(14, greatest(0, coalesce(nullif(p ->> 'days', '')::integer, 3)));
begin
  if not app.user_may_handover(p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(t.x order by t.ts) from (
    select b.pickup_at ts, jsonb_build_object('booking_number', b.booking_number, 'kind', 'pickup', 'at', b.pickup_at, 'vehicle', app.vehicle_name(b.vehicle_id),
                              'plate', (select v.plate from vehicles v where v.id = b.vehicle_id),
                              'renter', (select r.legal_name from renters r where r.id = b.renter_id), 'late', b.pickup_at < now(),
                              'minutes_late', greatest(0, floor(extract(epoch from (now() - b.pickup_at)) / 60))::integer) x
      from bookings b
     where b.status = 'confirmed' and b.pickup_at > now() - interval '7 days' and app.local_date(b.pickup_at) <= app.today() + v_days
    union all
    select b.return_at ts, jsonb_build_object('booking_number', b.booking_number, 'kind', 'return', 'at', b.return_at, 'vehicle', app.vehicle_name(b.vehicle_id),
                              'plate', (select v.plate from vehicles v where v.id = b.vehicle_id),
                              'renter', (select r.legal_name from renters r where r.id = b.renter_id), 'late', b.return_at < now(),
                              'minutes_late', greatest(0, floor(extract(epoch from (now() - b.return_at)) / 60))::integer)
      from bookings b
     where b.status = 'on_rent') t), '[]'::jsonb);
end $$;

-- ===================================================================== 3. match photos to check-ins and check-outs
-- p.times: up to 300 ISO times (the moment each photo was taken). For each, the check-ins and check-outs within 8 hours of it,
-- closest first (the recorded time when there is a report, else the booked time), up to 4 each.
create function app.handover_photo_match(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_times jsonb := case when jsonb_typeof(p -> 'times') = 'array' then p -> 'times' else '[]'::jsonb end;
begin
  if not app.user_may_handover(p_by) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if jsonb_array_length(v_times) > 300 then raise exception 'Match up to 300 photos at a time' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('i', t.i - 1, 'matches', coalesce(m.list, '[]'::jsonb)) order by t.i)
    from jsonb_array_elements_text(v_times) with ordinality as t(x, i)
    left join lateral (
      select jsonb_agg(c.j order by c.diff) list from (
        select abs(extract(epoch from (k.at - t.x::timestamptz))) diff,
               jsonb_build_object('booking_id', k.id, 'booking_number', k.booking_number, 'kind', k.kind, 'at', k.at, 'recorded', k.recorded,
                                  'vehicle', app.vehicle_name(k.vehicle_id), 'plate', (select v.plate from vehicles v where v.id = k.vehicle_id),
                                  'renter', (select r.legal_name from renters r where r.id = k.renter_id),
                                  'minutes_apart', round(abs(extract(epoch from (k.at - t.x::timestamptz))) / 60)::integer) j
          from (
            select b.id, b.booking_number, b.vehicle_id, b.renter_id, 'pickup'::text kind,
                   coalesce((select cr.completed_at from condition_reports cr where cr.booking_id = b.id and cr.kind = 'pickup' and cr.completed_at is not null), b.handed_over_at, b.pickup_at) at,
                   exists (select 1 from condition_reports cr where cr.booking_id = b.id and cr.kind = 'pickup' and cr.completed_at is not null) recorded
              from bookings b where b.status in ('confirmed', 'on_rent', 'returned', 'closed')
            union all
            select b.id, b.booking_number, b.vehicle_id, b.renter_id, 'return'::text,
                   coalesce((select cr.completed_at from condition_reports cr where cr.booking_id = b.id and cr.kind = 'return' and cr.completed_at is not null), b.return_at),
                   exists (select 1 from condition_reports cr where cr.booking_id = b.id and cr.kind = 'return' and cr.completed_at is not null)
              from bookings b where b.status in ('on_rent', 'returned', 'closed')) k
         where k.at between t.x::timestamptz - interval '8 hours' and t.x::timestamptz + interval '8 hours'
         order by abs(extract(epoch from (k.at - t.x::timestamptz))) limit 4) c) m on true), '[]'::jsonb);
end $$;
revoke all on function app.handover_photo_match(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.handover_photo_match(uuid, jsonb) to service_role;

-- ===================================================================== 4. tire facts
alter table vehicles add column if not exists tire_size text check (tire_size is null or length(tire_size) between 3 and 30);
alter table vehicles add column if not exists tire_season text check (tire_season is null or tire_season in ('summer', 'winter', 'all_season', 'all_weather'));
comment on column vehicles.tire_size is 'Tire size as printed on the sidewall, for example 225/45R17 (6415).';
comment on column vehicles.tire_season is 'Which tires are on the car now: summer, winter, all_season or all_weather (6415).';

create function app.vehicle_set_tires(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := (p ->> 'vehicle_id')::uuid;
  v_size text := nullif(upper(regexp_replace(btrim(coalesce(p ->> 'tire_size', '')), '\s+', '', 'g')), '');
  v_season text := nullif(p ->> 'tire_season', '');
  b vehicles;
begin
  if not (app.user_is_admin(p_by) or app.user_runs_fleet(p_by)) then raise exception 'Only an Admin or Fleet records tires' using errcode = '42501'; end if;
  if v_season is not null and v_season not in ('summer', 'winter', 'all_season', 'all_weather') then raise exception 'Choose summer, winter, all-season or all-weather tires' using errcode = '22023'; end if;
  if v_size is not null and v_size !~ '^[0-9]{3}/[0-9]{2}[A-Z]{0,2}R?[0-9]{2}[A-Z0-9]{0,6}$' and v_size !~ '^[0-9]{2}X[0-9.]{3,5}R[0-9]{2}$' then
    raise exception 'Type the size as printed on the tire, for example 225/45R17' using errcode = '22023';
  end if;
  select * into b from vehicles where id = v_id for update;
  if b.id is null then raise exception 'Car not found' using errcode = 'P0002'; end if;
  update vehicles set tire_size = v_size, tire_season = v_season where id = v_id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'vehicle_set_tires', 'vehicles', v_id::text, jsonb_build_object('tire_size', b.tire_size, 'tire_season', b.tire_season), jsonb_build_object('tire_size', v_size, 'tire_season', v_season));
  return jsonb_build_object('vehicle_id', v_id, 'tire_size', v_size, 'tire_season', v_season);
end $$;
revoke all on function app.vehicle_set_tires(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.vehicle_set_tires(uuid, jsonb) to service_role;

-- ===================================================================== the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6415;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_read' and p_name = 'handover_photo_match' then
    perform app.door_begin(p_user, p_aal);
    return app.handover_photo_match(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name = 'vehicle_tires' then
    perform app.door_begin(p_user, p_aal);
    if not (app.user_is_admin(p_user) or app.user_runs_fleet(p_user)) then raise exception 'Not permitted' using errcode = '42501'; end if;
    return (select jsonb_build_object('vehicle_id', v.id, 'tire_size', v.tire_size, 'tire_season', v.tire_season) from vehicles v where v.id = (p ->> 'vehicle_id')::uuid);
  end if;
  if p_call in ('ops_do', 'admin_do', 'va_do') and p_name = 'vehicle_set_tires' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.vehicle_set_tires(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre6415(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6415(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre6415(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre6415(uuid, text, text, text, jsonb) to service_role;
