-- 5270 (REQ-144, REQ-003, REQ-001): the studio photos in the sample order, each render in the angle it is labelled with, and
-- the home cutouts in the sample car's angle. The owner (Nov 28 11:03, repeated Nov 20, 25, 27): "the AI photos are still not
-- in the correct order and are still not generating in the right angles." And (Nov 28 11:10): "The cutout photos should be
-- going on the angles of the sample photos on the home pages. That's something we've discussed many times."
-- What was wrong:
--   1. The order: 5080 put the front three-quarter first (app.photo_render_order), against REQ-003 (Nov 20: the side profile
--      first, 3150). app.photo_rank (2841, the real photos, the cover, the fallback gallery) had a third order (front_left,
--      front, left, rear_left, rear). Now one order everywhere: left, front_left, rear_left, front, rear, dashboard, front
--      seats, wheel (web lib/photo-order.ts, features/listing/r48.ts R48_ANGLES, features/car/studio.ts SHOTS).
--   2. The angles: the composition guide of the front three-quarter (sample "lead") and of the rear three-quarter (sample
--      "rear34") is a side profile drawing (studio.ts carShot draws carSide for both), sent with the words "copy exactly its
--      camera position": the image model made side profiles for the three-quarters. No drawing is sent for them now
--      (app.photo_r48_guide, the worker); the words name the camera position, height, direction and what must show.
--   3. The references: the same angle first, then app.photo_rank (the front three-quarter for every view). Now the nearest
--      angle first (app.photo_angle_gap: the turn between the two views, the other side mirrored).
--   4. The check named the view from an example that said front_left, with no meaning given to the names (web r48.ts
--      VIEW_WORDS now defines each view by its camera). A render whose stored view is not its label is made again here.
--   5. The home cutouts: the cards' sample photos and every home section's sample car are side profiles; the cards showed
--      the front three-quarter's matte. The side profile is the cover now: its matte (cards, drive-off) stays in
--      site_cutouts 'left', its crop for the sections in 'left_cut'; app.site_cutouts and app.site_studio_covers say the
--      render's angle (shot) and the site uses only the side profile there (web lib/slot-cars.ts slotShot).
-- One-time: the photos re-sorted; the three-quarters made with the side drawing and every render whose checked view is not
-- its label queued again (it stays on the site until its new render passes; the tries a day, the 3-try flag and the cost
-- guard of 2840 and 5080 bound the spend). Tests: supabase/tests/99_photo_angles_order.sql. SCHEMA_MARKER 5270.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5270: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. one order: the sample photos', the side profile first
create or replace function app.photo_render_order() returns text[] language sql immutable parallel safe as $$
  select array['left', 'front_left', 'rear_left', 'front', 'rear', 'dashboard', 'front_seats', 'wheel']
$$;
comment on function app.photo_render_order() is 'REQ-144 (5270): the order of a car''s studio views on the site, the sample photos'' order with the side profile first (REQ-003): side profile (the cover), front three-quarter, rear three-quarter, front, rear, dashboard, front seats, wheel. Equal to web features/listing/r48.ts R48_ANGLES.';

create or replace function app.photo_rank(p_shot text) returns integer
language sql immutable parallel safe as $$
  select case when p_shot like 'cover\_%' then -1
              when p_shot = any (array['left', 'front_left', 'rear_left', 'front', 'rear', 'front_right', 'right', 'rear_right', 'exterior_more'])
                then array_position(array['left', 'front_left', 'rear_left', 'front', 'rear', 'front_right', 'right', 'rear_right', 'exterior_more'], p_shot) - 1
              when p_shot = any (array['dashboard', 'front_seats', 'wheel', 'rear_seats', 'trunk'])
                then 19 + array_position(array['dashboard', 'front_seats', 'wheel', 'rear_seats', 'trunk'], p_shot)
              else 30 end
$$;
comment on function app.photo_rank(text) is 'Which photo of a car comes first (2690, 2841; REQ-144 5270: the sample order): a made cover -1, left 0, front_left 1, rear_left 2, front 3, rear 4, front_right 5, right 6, rear_right 7, exterior_more 8, then the inside: dashboard 20, front seats 21, wheel 22, rear seats 23, trunk 24, any other detail 30. Same ranks as web/src/lib/photo-order.ts.';

-- ================================================================ 2. the angles: no side drawing for a three-quarter
create or replace function app.photo_r48_guide(p_vehicle uuid, p_shot text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'site/r48/guides/' || coalesce(app.sample_body_key(p_vehicle), 'sedan') || '-' || g || '.jpg'
    from (select case p_shot when 'front' then 'front' when 'left' then 'side' when 'rear' then 'rear'
                             when 'dashboard' then 'dash' when 'front_seats' then 'seats' end as g) x
   where g is not null
$$;
comment on function app.photo_r48_guide(uuid, text) is 'REQ-144 (5270): the sample drawing sent as the camera of a view, only where the drawing shows that view: the sample "lead" and "rear34" drawings are side profiles, so the front and rear three-quarters get none (their words set the camera).';

-- where the camera stands for each outside view, in degrees around the car (0 the front, 90 the driver side)
create or replace function app.photo_angle_deg(p_shot text) returns integer language sql immutable parallel safe as $$
  select case p_shot when 'front' then 0 when 'front_left' then 45 when 'left' then 90 when 'rear_left' then 135 when 'rear' then 180
                     when 'rear_right' then 225 when 'right' then 270 when 'front_right' then 315 end
$$;
-- how far one photo's view is from the wanted view: 0 the same; the turn in degrees between them; the same view of the other
-- side counts as its mirror plus 30 (the shape is the same, the side's details are not); inside photos 0 or 60 among
-- themselves; anything else 400
create or replace function app.photo_angle_gap(p_shot text, p_want text) returns integer language sql immutable parallel safe as $$
  select case
    when p_shot is null or p_want is null then 400
    when p_shot = p_want then 0
    when app.photo_angle_deg(p_shot) is not null and app.photo_angle_deg(p_want) is not null then
      least(least(abs(app.photo_angle_deg(p_shot) - app.photo_angle_deg(p_want)), 360 - abs(app.photo_angle_deg(p_shot) - app.photo_angle_deg(p_want))),
            30 + least(abs((360 - app.photo_angle_deg(p_shot)) % 360 - app.photo_angle_deg(p_want)), 360 - abs((360 - app.photo_angle_deg(p_shot)) % 360 - app.photo_angle_deg(p_want))))
    when app.photo_angle_deg(p_shot) is null and app.photo_angle_deg(p_want) is null and not app.photo_is_exterior(p_shot) and not app.photo_is_exterior(p_want) then 60
    else 400 end
$$;
comment on function app.photo_angle_gap(text, text) is 'REQ-144 (5270): how far a photo''s view is from the wanted view (the turn in degrees; the other side mirrored plus 30): the references of a render are its nearest angles first.';

-- The references of one view (5080's rule), the nearest angle first (was: the same angle, then the front three-quarter)
create or replace function app.photo_r48_refs(p_vehicle uuid, p_shot text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with real as (
    select ph.original_path as path, ph.shot_type as shot, ph.created_at,
           (app.photo_is_exterior(ph.shot_type) = app.photo_is_exterior(p_shot)) as side
      from vehicle_photos ph join listing_shot_types st on st.code = ph.shot_type and st.is_public
     where ph.vehicle_id = p_vehicle and not ph.ai_generated and ph.replaced_at is null and ph.status <> 'rejected' and nullif(ph.original_path, '') is not null),
  hand as (
    select p.storage_bucket as bucket, p.storage_path as path, app.photo_r48_handover_shot(p.shot, p.angle) as shot, r.performed_at
      from condition_reports r join condition_report_photos p on p.condition_report_id = r.id
     where r.vehicle_id = p_vehicle and app.photo_r48_handover_shot(p.shot, p.angle) is not null and nullif(p.storage_path, '') is not null),
  has as (select exists (select 1 from real where side) as side_real, exists (select 1 from real) as any_real),
  pick as (
    select 'vehicle-originals' as bucket, path, shot, 'listing' as src, case when side then 0 else 2 end as grp,
           row_number() over (order by app.photo_angle_gap(shot, p_shot), app.photo_rank(shot), created_at desc, path) as k
      from real
    union all
    select h.bucket, h.path, h.shot, 'handover', case when (app.photo_is_exterior(h.shot) = app.photo_is_exterior(p_shot)) then 1 else 3 end,
           row_number() over (order by app.photo_angle_gap(h.shot, p_shot), (h.shot = 'wheel'), h.performed_at desc, app.photo_rank(h.shot), h.path)
      from hand h, has
     where case when (app.photo_is_exterior(h.shot) = app.photo_is_exterior(p_shot)) then not has.side_real else not has.any_real end)
  select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket, 'path', path, 'shot', shot, 'from', src) order by grp, k), '[]'::jsonb)
    from (select * from pick order by grp, k limit 6) x
$$;

-- the view a render really shows (the check's answer, kept in r45.view) is its label: the same view, or the same view of the
-- other side (web r48.ts viewReasons; the nose is checked there)
create or replace function app.photo_r48_view_ok(p_shot text, p_view text) returns boolean language sql immutable parallel safe as $$
  select p_view is not null and regexp_replace(case when p_view = 'right' then 'left' else p_view end, '_right$', '_left')
                              = regexp_replace(case when p_shot = 'right' then 'left' else p_shot end, '_right$', '_left')
$$;
comment on function app.photo_r48_view_ok(text, text) is 'REQ-144 (5270): the view the check read on a render is the view it is labelled with (the other side counts, as web r48.ts viewReasons).';

-- the staff "Missing angle" words (2200): the view named by its camera, not by its label alone
create or replace function app.photo_angle_words(p_shot text) returns text language sql immutable parallel safe as $$
  select case p_shot
    when 'left' then 'driver side profile (the camera square to the left side, level with the wheel hubs, the nose pointing to the left of the frame, no part of the front or the back visible)'
    when 'front_left' then 'front three-quarter (the camera at the front left corner, 45 degrees, at headlight height: the whole front face and the whole driver side visible, the nose pointing to the left of the frame)'
    when 'rear_left' then 'rear three-quarter (the camera at the rear left corner, 45 degrees, at tail-light height: the whole back and the whole driver side visible, the nose pointing to the right of the frame)'
    when 'front' then 'straight front view (the camera on the centre line, square to the front, at headlight height, the sides hidden)'
    when 'rear' then 'straight rear view (the camera on the centre line, square to the back, at tail-light height, the sides hidden)'
    when 'right' then 'passenger side profile (the camera square to the right side, level with the wheel hubs, the nose pointing to the right of the frame)'
    when 'front_right' then 'front three-quarter of the passenger side (the camera at the front right corner, 45 degrees, the nose pointing to the right of the frame)'
    when 'rear_right' then 'rear three-quarter of the passenger side (the camera at the rear right corner, 45 degrees, the nose pointing to the left of the frame)'
  end
$$;
select pg_temp.patch_fn('app.listing_angle_make(uuid, jsonb)'::regprocedure,
  $q$replace(ps.listing_angle_prompt, '{angle}', lower(st.label))$q$,
  $q$replace(ps.listing_angle_prompt, '{angle}', coalesce(app.photo_angle_words(st.code), lower(st.label)))$q$);

-- ================================================================ 3. the side profile's cutouts: matte (cards), crop (sections)
alter table site_cutouts drop constraint if exists site_cutouts_shot_check;
alter table site_cutouts add constraint site_cutouts_shot_check check (shot in ('left', 'front_left', 'left_cut'));
comment on column site_cutouts.shot is 'The render''s angle: left (the cover''s matte since 5270, for the cards and their drive-off), left_cut (5270: the side profile cropped to the car, for the home sections and the hero), front_left (the cover''s matte before 5270).';

-- the crop the worker makes with the side profile (showroom.crop) is kept as left_cut
alter function app.worker_listing_result(uuid, jsonb) rename to worker_listing_result_pre5270;
create function app.worker_listing_result(p_job uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare j listing_jobs; r jsonb; ph vehicle_photos;
begin
  select * into j from listing_jobs where id = p_job;
  r := app.worker_listing_result_pre5270(p_job, p);
  if j.kind = 'photo_r45' and coalesce((p #>> '{output,r45,pass}')::boolean, false) and jsonb_typeof(p #> '{output,showroom,crop}') = 'object'
     and p #>> '{output,showroom,crop,path}' ~ '^site/cutouts/[0-9a-f-]+/left-cut-[0-9a-f]+\.png$' then
    select * into ph from vehicle_photos where id = j.vehicle_photo_id;
    if ph.r48 and ph.shot_type = 'left' and nullif(ph.processed_path, '') is not null then
      insert into site_cutouts (vehicle_id, shot, source_kind, source_bucket, source_path, path, width, height, facing, made_at, kind, tries)
      values (ph.vehicle_id, 'left_cut', 'studio', 'vehicle-public', ph.processed_path, p #>> '{output,showroom,crop,path}',
              (p #>> '{output,showroom,crop,width}')::integer, (p #>> '{output,showroom,crop,height}')::integer, app.site_cutout_facing('left'), now(), 'cutout', 0)
      on conflict (vehicle_id, shot) do update set source_kind = excluded.source_kind, source_bucket = excluded.source_bucket, source_path = excluded.source_path,
        path = excluded.path, width = excluded.width, height = excluded.height, facing = excluded.facing, made_at = now(), kind = 'cutout',
        plate_path = null, box = null, tries = 0, error = null, next_try_at = null, updated_at = now();
    end if;
  end if;
  return r;
end $$;
do $$
declare g text;
begin
  revoke all on function app.worker_listing_result(uuid, jsonb) from public, anon, authenticated;
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.worker_listing_result_pre5270(uuid, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.worker_listing_result(uuid, jsonb) to %I', g);
    end if;
  end loop;
  revoke all on function app.worker_listing_result_pre5270(uuid, jsonb) from public, anon, authenticated;
end $$;

-- the home sections and the hero: each car's side profile crop (left_cut), else a cropped side cutout made before 5270; the
-- render's angle is given (shot), so the site places only the sample car's angle (REQ-144)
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
     order by c.o limit least(greatest(coalesce(p_limit, 12), 1), 24)) x
$$;

-- the cards whose photo is a sample photo: the real car's cover matte, with the render's angle (shot)
create or replace function app.site_studio_covers(p_limit integer default 24) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.j order by x.o), '[]'::jsonb) from (
    select jsonb_build_object('vehicle_id', v.id, 'path', k.path, 'plate', k.plate_path, 'variants', '[]'::jsonb, 'shot', c.shot_type,
             'width', coalesce(k.width, 1800), 'height', coalesce(k.height, 1200), 'alt', app.vehicle_name(v.id)) j,
           row_number() over (order by l.pinned_rank nulls last, coalesce(t.score, 0) desc, v.id) o
      from vehicles v
      join vehicle_listings l on l.vehicle_id = v.id and l.status = 'published'
      cross join lateral app.photo_r48_cover(v.id) c
      join site_cutouts k on k.vehicle_id = v.id and k.shot = c.shot_type and k.source_path = c.processed_path and k.kind = 'matte'
                         and nullif(k.path, '') is not null and nullif(k.plate_path, '') is not null
      left join app.fleet_trend t on t.vehicle_id = v.id
     where not coalesce(v.is_sample, false) and v.retired_at is null and c.id is not null and app.photo_render_live(c)
     order by o limit least(greatest(coalesce(p_limit, 24), 1), 48)) x
$$;

-- ================================================================ 4. once: the data
-- the side profiles' crops made before 5270 (kind cutout in 'left') kept for the sections; their 'left' row then gets the
-- matte for the cards (server/site-cutouts.ts: app.site_cutouts_due finds a studio render with a plate and no matte)
insert into site_cutouts (vehicle_id, shot, source_kind, source_bucket, source_path, path, width, height, facing, made_at, kind, tries)
select k.vehicle_id, 'left_cut', k.source_kind, k.source_bucket, k.source_path, k.path, k.width, k.height, k.facing, k.made_at, 'cutout', 0
  from site_cutouts k where k.shot = 'left' and k.kind = 'cutout' and nullif(k.path, '') is not null
on conflict (vehicle_id, shot) do nothing;

-- the studio views in the new order
update vehicle_photos set sort_order = -100 + array_position(app.photo_render_order(), shot_type)
 where r48 and replaced_at is null and shot_type = any (app.photo_render_order())
   and sort_order is distinct from -100 + array_position(app.photo_render_order(), shot_type);
-- every car's own photos in the new order, and its cover mark on its first one (2690's rule with the new ranks)
with cars as (
  select distinct ph.vehicle_id from vehicle_photos ph where ph.replaced_at is null and not ph.r48 and app.photo_rank(ph.shot_type) between 0 and 8
), numbered as (
  select ph.id, row_number() over (partition by ph.vehicle_id order by app.photo_rank(ph.shot_type), ph.is_cover desc, ph.sort_order, ph.created_at, ph.id) - 1 as n
    from vehicle_photos ph join cars c on c.vehicle_id = ph.vehicle_id where ph.replaced_at is null and not ph.r48
)
update vehicle_photos ph set sort_order = nu.n from numbered nu where nu.id = ph.id and ph.sort_order is distinct from nu.n;
update vehicle_photos ph set is_cover = (ph.id = (app.primary_photo(ph.vehicle_id)).id)
 where ph.vehicle_id in (select x.vehicle_id from vehicle_photos x where x.replaced_at is null and app.photo_rank(x.shot_type) between 0 and 8)
   and ph.is_cover is distinct from (ph.id = (app.primary_photo(ph.vehicle_id)).id);

-- a render queued again by this job stays on the site with the file it had (r45.redo_live) until a new render passes (the
-- file changes) or staff hide it, even when the new tries fail and the view is flagged: a car never has fewer live views
create or replace function app.photo_render_live(ph vehicle_photos) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((ph.r48 and ph.replaced_at is null and ph.status = 'approved' and ph.is_public and nullif(ph.processed_path, '') is not null
     and ph.processed_path !~ '^/' and coalesce(ph.r45 ->> 'state', '') <> 'flagged'
     and ((coalesce((ph.r45 #>> '{gate,pass}')::boolean, false) and ph.r45 #>> '{gate,spec}' = app.photo_r48_spec())
          or (coalesce(ph.r45 ->> 'prev_live', '') = 'true' and coalesce(ph.r45 #>> '{gate,spec}', '') <> app.photo_r48_spec()
              and coalesce(ph.r45 ->> 'state', '') in ('done', 'queued', 'redo')))
     and (ph.shot_type = any (app.photo_render_order()) or (ph.shot_type = 'studio_extra' and ph.r48_source is not null)))
  or (ph.r48 and ph.replaced_at is null and ph.status <> 'rejected' and nullif(ph.processed_path, '') is not null and ph.processed_path !~ '^/'
      and ph.r45 ->> 'redo_live' = ph.processed_path and not coalesce((ph.r45 ->> 'hidden')::boolean, false)
      and ph.shot_type = any (app.photo_render_order())), false)
$$;
comment on function app.photo_render_live(vehicle_photos) is 'R50 hotfix 2 (5080), 5270: a studio view the public may see: made to the current standard (r48.4), passed the check and the gate, approved, on the site; a standard view or a real photo cut out on the dealership (studio_extra). A render of an older standard that was live when r48.4 began stays until its view is made again. 5270: a render queued again by app.photo_r48_angle_redo keeps its file live (r45.redo_live) until a new render replaces it or staff hide it, even when the new tries are flagged.';

-- made again: every three-quarter made with the side drawing (r48.4, before 5270), and every render whose checked view is not
-- its label. It stays on the site until its new render passes (photo_render_live, redo_live); the job queues it (state redo).
create function app.photo_r48_angle_redo() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update vehicle_photos vp set r45 = (coalesce(vp.r45, '{}'::jsonb) - 'reasons' - 'why')
                                  || jsonb_build_object('state', 'redo', 'tries', 0, 'at', now(), 'redo_why', 'REQ-144: the angle is made again (5270)',
                                                        'redo_live', vp.processed_path)
   where vp.r48 and vp.replaced_at is null and vp.shot_type = any (app.photo_render_order()) and coalesce(vp.r45 ->> 'state', '') = 'done'
     and vp.r45 #>> '{gate,spec}' = app.photo_r48_spec() and coalesce(vp.r45 ->> 'redo_why', '') = '' and app.photo_render_live(vp)
     and (vp.shot_type in ('front_left', 'rear_left') or (vp.r45 ? 'view' and not app.photo_r48_view_ok(vp.shot_type, vp.r45 ->> 'view')));
  get diagnostics n = row_count;
  return n;
end $$;
comment on function app.photo_r48_angle_redo() is 'REQ-144 (5270), run once: queues again every three-quarter made with the side drawing and every render whose checked view is not its label; each one once (redo_why), within the caps a day and the cost guard.';
revoke all on function app.photo_r48_angle_redo() from public, anon, authenticated;
grant execute on function app.photo_r48_angle_redo() to service_role;
select app.photo_r48_angle_redo();

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['photo_angle_deg', 'photo_angle_gap', 'photo_r48_view_ok', 'photo_angle_words'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- the listing rows and the landing pages' snapshots: the new order and covers
do $$
begin
  perform app.listing_cache_refresh(array(select l.vehicle_id from vehicle_listings l where l.status in ('published', 'paused')));
  perform app.seo_snapshot_refresh();
exception when undefined_function then null;
end $$;
