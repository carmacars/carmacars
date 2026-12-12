-- REQ-1039 (Abbas Dec 12 09:25 and 13:42 UTC: "it should be a slow carousel of every car that has a cutout"): the home
-- owner band's parade (web lib/slot-cars.ts, app src/ui/slot-scene.tsx) shows every published car with a cutout, but
-- app.site_cutouts gave at most 24 cars a shot (5270), so about 150 cars showed 24. The cap is now 400 (one short JSON
-- row a car: path, size, facing, name). Only the cap changes; the body is the live 5270 definition.
-- Test: supabase/tests/99_r48_plates_present.sql (6660 lines). SCHEMA_MARKER 6660.
set local check_function_bodies = off;

create or replace function app.site_cutouts(p_shot text default 'left', p_limit integer default 12) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.j order by x.o), '[]'::jsonb) from (
    select jsonb_build_object('vehicle_id', k.vehicle_id, 'path', k.path, 'width', k.width, 'height', k.height, 'facing', k.facing,
             'kind', k.source_kind, 'shot', s.shot_type, 'alt', app.vehicle_name(k.vehicle_id)) j, c.o
      from app.site_cutout_cars() c
      cross join lateral (select k.* from site_cutouts k
                           where k.vehicle_id = c.vehicle_id and nullif(k.path, '') is not null
                             and (k.shot = p_shot || '_cut' or (k.shot = p_shot and k.kind = 'cutout'))
                           order by (k.shot = p_shot || '_cut') desc limit 1) k
      cross join lateral (select ph.shot_type from vehicle_photos ph
                           where ph.vehicle_id = k.vehicle_id and ph.processed_path = k.source_path and app.photo_render_live(ph) limit 1) s
     order by c.o limit least(greatest(coalesce(p_limit, 12), 1), 400)) x
$$;
comment on function app.site_cutouts(text, integer) is 'The cutouts of published real cars for the site sections, the hero and the owner band parade (every car, REQ-1039 6660: up to 400 a shot).';
