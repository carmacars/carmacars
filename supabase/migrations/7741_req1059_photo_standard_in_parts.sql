-- REQ-1059 (Dec 25 2026, Abbas: "It should be at 0"): 4 Admin connector calls timed out between 10:41 and 10:44 UTC. All were
-- photo_standard for the whole fleet: it grows with the cars' photos and studio views, and reached the API's 8 seconds.
--   1. It builds each car's listing row once, not twice.
--   2. It answers what it finished in 4 seconds, with next_offset and cars_left; the next call goes on with offset. However many
--      photos there are, or however busy the server is, it no longer runs into the limit.
-- From the live definitions (2896, 3700, 6697). Tests: supabase/tests/99_req288_no_blip_rollback.sql. Re-run safe.
set local check_function_bodies = off;

CREATE OR REPLACE FUNCTION app.photo_standard_read_pre3030(p_by uuid, p jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare
  ps program_settings := app.settings();
  q text := nullif(btrim(coalesce(p ->> 'vehicle', '')), '');
  v_lim integer := least(greatest(coalesce(nullif(p ->> 'limit', '')::integer, 200), 1), 500);
  v_one uuid;
  v_start timestamptz := clock_timestamp();
  v_cars jsonb;
  v_used integer;
  -- 7741: the fleet read answers what it finished in 4 seconds and where to go on (the API stops a call at 8)
  v_from integer := greatest(coalesce(nullif(p ->> 'offset', '')::integer, 0), 0);
  v_ids uuid[]; v_total integer; v_read integer := 0; v_list jsonb[] := '{}'; v_id uuid;
begin
  if not app.photo_r45_may(p_by) then raise exception 'An Admin or fleet sees the photo standard' using errcode = '42501'; end if;
  if q is not null then
    select v.id into v_one from vehicles v
     where v.id::text = lower(q) or upper(btrim(v.fleet_number)) = upper(q)
        or upper(regexp_replace(coalesce(v.plate, ''), '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(q, '[^A-Za-z0-9]', '', 'g'))
     order by (v.id::text = lower(q)) desc, v.retired_at nulls first limit 1;
    if v_one is null then raise exception 'No car matches "%": give its vehicle id, fleet number or plate', left(q, 60) using errcode = 'P0002'; end if;
    v_cars := jsonb_build_array(app.photo_standard_car(v_one));
  else
    select coalesce(array_agg(c.id order by c.listed_at desc, c.id), '{}') into v_ids
      from (select v.id, coalesce((select max(i.created_at) from listing_intakes i where i.vehicle_id = v.id), v.created_at) listed_at
              from vehicles v
             where not coalesce(v.is_sample, false) and v.retired_at is null
               and (exists (select 1 from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected')
                    or exists (select 1 from vehicle_listings l where l.vehicle_id = v.id and l.status in ('published', 'paused')))
           ) c;
    v_total := cardinality(v_ids);
    foreach v_id in array v_ids[v_from + 1 : v_from + v_lim] loop
      v_list := v_list || app.photo_standard_car(v_id);
      v_read := v_read + 1;
      exit when clock_timestamp() > v_start + interval '4 seconds';
    end loop;
    v_cars := to_jsonb(v_list);
  end if;
  v_used := (select count(*)::integer from provider_calls c where c.purpose = 'listing_showroom' and c.created_at >= app.local_midnight(app.local_date(now())));
  return jsonb_build_object(
    'spec', app.photo_spec(),
    'auto', coalesce(ps.listing_photo_r45_auto, true) and coalesce(ps.listing_showroom_ai, false),
    'gemini', jsonb_build_object('used_today', v_used, 'daily_limit', ps.listing_showroom_ai_daily, 'reserve', ps.listing_photo_r45_reserve,
                                 'left_today', app.photo_gemini_left(0), 'waiting', app.photo_r45_outstanding(), 'day', app.local_date(now())),
    'totals', (select jsonb_build_object('cars', count(*), 'cars_done', count(*) filter (where (c ->> 'done')::boolean),
                 'photos', coalesce(sum((c ->> 'photos')::integer), 0), 'public', coalesce(sum((c ->> 'public')::integer), 0),
                 'at_standard', coalesce(sum((c ->> 'at_standard')::integer), 0), 'flagged', coalesce(sum((c ->> 'flagged')::integer), 0),
                 'queued', coalesce(sum((c ->> 'queued')::integer), 0), 'ai_angles', coalesce(sum((c ->> 'ai_angles')::integer), 0),
                 'missing_angles', coalesce(sum(jsonb_array_length(c -> 'missing_angles')), 0),
                 'cover_real', count(*) filter (where c ->> 'cover' = 'real'), 'cover_sample', count(*) filter (where c ->> 'cover' = 'sample'),
                 'cover_none', count(*) filter (where c ->> 'cover' = 'none'),
                 'first_photo_inside', count(*) filter (where c ->> 'first_photo_shot' is not null and not app.photo_is_exterior(c ->> 'first_photo_shot')))
               from jsonb_array_elements(v_cars) c),
    'cars', v_cars)
    || case when v_from + v_read < v_total then jsonb_build_object('next_offset', v_from + v_read, 'cars_left', v_total - v_from - v_read) else '{}'::jsonb end;
end $function$;

CREATE OR REPLACE FUNCTION app.photo_standard_car_pre3030(p_vehicle uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
  with pub as (select coalesce(app.public_listing_photos(p_vehicle), '[]'::jsonb) j),
       row_ as materialized (select app.public_listing_row(p_vehicle) r)
  select jsonb_build_object(
    'vehicle_id', v.id, 'car', app.vehicle_name(v.id), 'fleet_number', v.fleet_number, 'plate', v.plate,
    'listing', (select l.status from vehicle_listings l where l.vehicle_id = v.id order by l.created_at desc limit 1),
    'photos', (select count(*) from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected'),
    'public', (select jsonb_array_length(j) from pub),
    'standard_applies', (select count(*) from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected' and app.photo_r45_applies(ph)),
    'at_standard', (select count(*) from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected' and app.photo_r45_applies(ph) and ph.r45 ->> 'spec' = app.photo_spec() and ph.r45 ->> 'state' = 'done'),
    'queued', (select count(*) from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected' and app.photo_r45_applies(ph) and ph.r45 ->> 'state' = 'queued'),
    'flagged', (select count(*) from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected' and app.photo_r45_applies(ph) and ph.r45 ->> 'state' = 'flagged'),
    'flagged_photos', coalesce((select jsonb_agg(jsonb_build_object('photo_id', ph.id, 'shot', ph.shot_type, 'ai_generated', ph.ai_generated,
                                   'why', ph.r45 -> 'why', 'reasons', coalesce(ph.r45 -> 'reasons', '[]'::jsonb), 'tries', ph.r45 -> 'tries', 'at', ph.r45 -> 'at')
                                   order by app.photo_rank(ph.shot_type), ph.id)
                                  from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected' and app.photo_r45_applies(ph) and ph.r45 ->> 'state' = 'flagged'), '[]'::jsonb),
    'ai_angles', (select count(*) from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected' and ph.ai_generated and ph.r45 ->> 'state' = 'done'),
    'ai_angle_shots', coalesce((select jsonb_agg(ph.shot_type order by app.photo_rank(ph.shot_type)) from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected' and ph.ai_generated and ph.r45 ->> 'state' = 'done'), '[]'::jsonb),
    'missing_angles', coalesce((select jsonb_agg(m) from app.photo_r45_missing(v.id) m), '[]'::jsonb),
    'first_photo_shot', (select j -> 0 ->> 'shot' from pub),
    'first_photo_ai', (select coalesce((j -> 0 ->> 'generated')::boolean, false) from pub),
    'cover', (select case when r is null then 'none'
                          when coalesce((r ->> 'sample_photos')::boolean, false) then 'sample'
                          when nullif(r #>> '{cover,path}', '') is null then 'none'
                          else 'real' end from row_),
    'cover_generated', (select coalesce((r #>> '{cover,generated}')::boolean, false) from row_),   -- 7741: for app.photo_standard_car, which takes it out
    'done', app.photo_r45_car_done(v.id),
    'last_run', (select max((ph.r45 ->> 'at')::timestamptz) from vehicle_photos ph where ph.vehicle_id = v.id and ph.replaced_at is null and ph.status <> 'rejected'),
    'admin_path', '/admin/vehicles/' || v.id)
  from vehicles v where v.id = p_vehicle
$function$;

CREATE OR REPLACE FUNCTION app.photo_standard_car(p_vehicle uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare x jsonb := app.photo_standard_car_pre3700(p_vehicle);
begin
  if x is null then return null; end if;
  -- 7741: the listing row is built once a car (it was built a second time here)
  return (x - 'cover_generated') || jsonb_build_object(
    'cover', case when coalesce((x ->> 'cover_generated')::boolean, false) then 'studio' else x ->> 'cover' end,
    'resorting', (select count(*) from vehicle_photos ph where ph.vehicle_id = p_vehicle and ph.shot_type = 'other' and ph.replaced_at is null
                    and ph.status <> 'rejected' and ph.resort ->> 'decision' = 'queued'),
    'details_unsorted', (select count(*) from vehicle_photos ph where ph.vehicle_id = p_vehicle and ph.shot_type = 'other' and ph.replaced_at is null
                           and ph.status <> 'rejected'));
end $function$;

-- the connector hands the offset on
do $$
declare d text := pg_get_functiondef('app.api_call_pre2923(text,text,jsonb,text)'::regprocedure);
  o text := $o$'limit', a ->> 'limit'))$o$; n text := $n$'limit', a ->> 'limit', 'offset', a ->> 'offset'))$n$;
begin
  if position(n in d) > 0 then return; end if;
  if position('photo_standard_read(k.user_id, jsonb_build_object(''vehicle'', a ->> ''vehicle'', ' || o in d) = 0 then raise exception '7741: the photo_standard call was not found'; end if;
  execute replace(d, 'photo_standard_read(k.user_id, jsonb_build_object(''vehicle'', a ->> ''vehicle'', ' || o, 'photo_standard_read(k.user_id, jsonb_build_object(''vehicle'', a ->> ''vehicle'', ' || n);
end $$;
