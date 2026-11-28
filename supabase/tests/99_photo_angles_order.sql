-- 99: migration 5270 (REQ-144, REQ-003): the studio photos in the sample order (the side profile first) on every surface; no
-- side drawing as the camera of a three-quarter; the nearest angles as references; a render whose checked view is not its
-- label queued again once; the home sections and the sample cards get only the side profile (the sample car's angle).
-- Fixtures start with "rqph_"; no real names or plates.
select test.suite('99 photo angles and order (5270)');

update program_settings set listing_showroom_ai = true, listing_photo_r48_auto = true, listing_photo_r45_auto = false, listing_photo_r45_batch = 200,
       listing_photo_r45_reserve = 0, listing_showroom_ai_daily = 20000, listing_photo_r48_paused_at = null, photo_daily_budget_microusd = 1000000000
 where id = (select id from app.settings());

select test.mk_user('rqph_admin', 'admin');
select test.mk_owner('rqph_olive');
select test.mk_vehicle('rqph_a', 'rqph_olive');   -- live renders, made in a shuffled order
select test.mk_vehicle('rqph_b', 'rqph_olive');   -- real photos only
select test.mk_vehicle('rqph_c', 'rqph_olive');   -- renders to check again
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:rqph_a'), 'rqph-a', 'Test car A', 'published', now());

create or replace function test.rqph_photo(p_car text, p_shot text, p_r48 boolean, p_r45 jsonb default null, p_sort integer default 0) returns uuid language sql as $$
  insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, ai_generated, r48, sort_order, r45, width, height, plate_status)
  values (test.id('vehicle:' || p_car), p_shot, p_shot, 'vehicles/original/rqph/' || p_car || '-' || p_shot || '-' || md5(random()::text) || '.jpg',
          'vehicles/rqph/' || p_car || '-' || p_shot || '-' || md5(random()::text) || '.jpg', 'approved', true, 'done', p_r48, p_r48, p_sort, p_r45, 1800, 1200, 'not_visible')
  returning id $$;
create or replace function test.rqph_live(p_view text default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('state', 'done', 'spec', 'r45.1', 'tries', 1, 'view', p_view,
           'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'reasons', '[]'::jsonb, 'at', now()))) $$;
create or replace function test.rqph_shots(p jsonb) returns text language sql as $$
  select string_agg((e ->> 'shot') || case when coalesce((e ->> 'is_cover')::boolean, false) then '*' else '' end, ',' order by n) from jsonb_array_elements(p) with ordinality t(e, n) $$;
create or replace function test.rqph_row(p_car text, p_shot text) returns vehicle_photos language sql as $$
  select * from vehicle_photos where vehicle_id = test.id('vehicle:' || p_car) and r48 and shot_type = p_shot and replaced_at is null order by created_at desc limit 1 $$;

-- ---------------------------------------------------------------- 1. one order everywhere: the sample photos', the side profile first
select test.eq('REQ-144: the studio views in the sample order, the side profile first (web r48.ts R48_ANGLES)',
  app.photo_render_order(), array['left', 'front_left', 'rear_left', 'front', 'rear', 'dashboard', 'front_seats', 'wheel']);
select test.eq('REQ-144: the real photos ranked in the same order (web lib/photo-order.ts)',
  (select string_agg(s, ',' order by app.photo_rank(s), s) from unnest(array['wheel', 'rear', 'front_seats', 'front', 'rear_left', 'dashboard', 'left', 'front_left', 'trunk', 'rear_seats']) s),
  'left,front_left,rear_left,front,rear,dashboard,front_seats,wheel,rear_seats,trunk');
select test.ok('the outside photos are still the ranks 0 to 8', (select bool_and(app.photo_is_exterior(s)) and not app.photo_is_exterior('dashboard') and not app.photo_is_exterior('wheel')
  from unnest(array['left', 'front_left', 'rear_left', 'front', 'rear', 'front_right', 'right', 'rear_right', 'exterior_more']) s));

select test.rqph_photo('rqph_a', s, true, test.rqph_live(s)) from unnest(array['wheel', 'rear', 'front_left', 'dashboard', 'left', 'front', 'front_seats', 'rear_left']) s;
select test.eq('REQ-144: the car page shows the views in the sample order, the side profile the cover, whatever order they were made in',
  test.rqph_shots(app.public_listing_photos(test.id('vehicle:rqph_a'))), 'left*,front_left,rear_left,front,rear,dashboard,front_seats,wheel');
select test.eq('the studio cover (cards, home, connector) is the side profile', (app.photo_r48_cover(test.id('vehicle:rqph_a'))).shot_type, 'left');

select test.rqph_photo('rqph_b', s, false, null, n::int) from unnest(array['front_left', 'dashboard', 'rear', 'left', 'front']) with ordinality t(s, n);
select test.eq('REQ-144: a car with no render shows its own photos in the same order, the side profile first',
  (select string_agg(shot_type, ',' order by app.photo_rank(shot_type)) from vehicle_photos where vehicle_id = test.id('vehicle:rqph_b')), 'left,front_left,front,rear,dashboard');
select test.eq('its cover photo is the side profile', (app.cover_photo(test.id('vehicle:rqph_b'))).shot_type, 'left');
select test.eq('its first photo is the side profile', (app.primary_photo(test.id('vehicle:rqph_b'))).shot_type, 'left');

-- ---------------------------------------------------------------- 2. the angles: the camera words, the nearest references
select test.eq('REQ-144: no side drawing is sent as the camera of a three-quarter (the sample lead and rear34 drawings are side profiles)',
  coalesce(app.photo_r48_guide(test.id('vehicle:rqph_b'), 'front_left'), '-') || ',' || coalesce(app.photo_r48_guide(test.id('vehicle:rqph_b'), 'rear_left'), '-'), '-,-');
select test.ok('the side profile, the front and the rear keep their drawing', app.photo_r48_guide(test.id('vehicle:rqph_b'), 'left') like 'site/r48/guides/%-side.jpg'
  and app.photo_r48_guide(test.id('vehicle:rqph_b'), 'front') like '%-front.jpg' and app.photo_r48_guide(test.id('vehicle:rqph_b'), 'rear') like '%-rear.jpg');
select test.eq('the turn between two views: the same 0, the next angle 45, the other side mirrored plus 30',
  (select string_agg(app.photo_angle_gap(a, b)::text, ',' order by n) from (values ('left', 'left', 1), ('front_left', 'left', 2), ('right', 'left', 3), ('rear', 'left', 4), ('front', 'rear_left', 5), ('dashboard', 'left', 6), ('front_seats', 'dashboard', 7)) v(a, b, n)),
  '0,45,30,90,135,400,60');
create temp table rqph_refs as select test.rqph_photo('rqph_c', s, false, null, n::int) from unnest(array['front', 'rear', 'right', 'front_left']) with ordinality t(s, n);
select test.eq('REQ-144: the references of the side profile, the nearest angle first (the other side, the front three-quarter, then straight on)',
  (select string_agg(e ->> 'shot', ',' order by n) from jsonb_array_elements(app.photo_r48_refs(test.id('vehicle:rqph_c'), 'left')) with ordinality t(e, n)), 'right,front_left,front,rear');
select test.eq('and of the rear three-quarter: the rear first',
  (select string_agg(e ->> 'shot', ',' order by n) from jsonb_array_elements(app.photo_r48_refs(test.id('vehicle:rqph_c'), 'rear_left')) with ordinality t(e, n)), 'rear,right,front_left,front');
select test.ok('the staff "Missing angle" words name the camera, not the label alone',
  app.photo_angle_words('front_left') like '%front left corner%' and app.photo_angle_words('left') like '%no part of the front or the back visible%' and app.photo_angle_words('dashboard') is null);

-- ---------------------------------------------------------------- 3. the angle check: a render whose view is not its label is made again, once
select test.eq('the checked view matches its label (the other side counts, as web viewReasons)',
  (select string_agg(app.photo_r48_view_ok(a, b)::text, ',' order by n) from (values ('left', 'left', 1), ('left', 'right', 2), ('front_left', 'front_right', 3), ('front_left', 'left', 4), ('left', 'front_left', 5), ('rear', null, 6)) v(a, b, n)),
  'true,true,true,false,false,false');
select test.rqph_photo('rqph_c', 'left', true, test.rqph_live('front_left'));   -- labelled side, the check read a three-quarter
select test.rqph_photo('rqph_c', 'front', true, test.rqph_live('front'));       -- right
select test.rqph_photo('rqph_c', 'rear', true, test.rqph_live('right'));        -- labelled rear, the check read a side
select test.rqph_photo('rqph_c', 'front_left', true, test.rqph_live('front_left'));  -- made with the side drawing
select test.rqph_photo('rqph_c', 'dashboard', true, test.rqph_live(null));      -- no view kept: left as it is
select app.photo_r48_angle_redo();
select test.eq('REQ-144: the wrong angles and the three-quarters made with the side drawing are queued again; the right ones stay',
  (select string_agg(shot_type || ':' || (r45 ->> 'state'), ',' order by array_position(app.photo_render_order(), shot_type)) from vehicle_photos where vehicle_id = test.id('vehicle:rqph_c') and r48),
  'left:redo,front_left:redo,front:done,rear:redo,dashboard:done');
select test.ok('they stay on the site until the new render passes', (select bool_and(app.photo_render_live(ph)) from vehicle_photos ph where ph.vehicle_id = test.id('vehicle:rqph_c') and ph.r48));
create temp table rqph_q as select app.photo_r48_queue(null, test.id('vehicle:rqph_c'), 'rear', false) as id;
select test.ok('the job queues them (state redo is made again)', (select id from rqph_q) = (test.rqph_row('rqph_c', 'rear')).id
  and exists (select 1 from listing_jobs j where j.vehicle_photo_id = (test.rqph_row('rqph_c', 'rear')).id and j.kind = 'photo_r45' and j.status = 'queued'));
-- the new render of the rear is refused three times: the view is flagged, and its old file stays on the site
create or replace function test.rqph_refuse(p_photo uuid) returns jsonb language plpgsql as $$
declare v uuid;
begin
  select j.id into v from listing_jobs j where j.vehicle_photo_id = p_photo and j.kind = 'photo_r45' and j.status in ('queued', 'running') order by j.created_at desc limit 1;
  if v is null then return null; end if;
  update listing_jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = 'rqph', started_at = now() where id = v;
  return app.worker_listing_result(v, jsonb_build_object('ok', true, 'provider', 'ai', 'output', jsonb_build_object('r45', jsonb_build_object(
    'pass', false, 'spec', app.photo_r48_spec(), 'generated', true, 'why', 'the check refused it: wrong_view', 'reasons', '["wrong_view"]'::jsonb, 'view', 'right'))));
end $$;
create temp table rqph_old as select (test.rqph_row('rqph_c', 'rear')).processed_path as path;
select test.rqph_refuse((test.rqph_row('rqph_c', 'rear')).id) from generate_series(1, 3);
select test.eq('the redo refused three times is flagged', (test.rqph_row('rqph_c', 'rear')).r45 ->> 'state', 'flagged');
select test.ok('REQ-144: a redo that fails three times keeps the old photo live: the car keeps every view it had',
  app.photo_render_live(test.rqph_row('rqph_c', 'rear')) and (test.rqph_row('rqph_c', 'rear')).processed_path = (select path from rqph_old)
  and exists (select 1 from jsonb_array_elements(app.public_listing_photos(test.id('vehicle:rqph_c'))) e where e ->> 'shot' = 'rear' and e ->> 'path' = (select path from rqph_old)));
update vehicle_photos set r45 = r45 || '{"hidden": true}' where id = (test.rqph_row('rqph_c', 'rear')).id;
select test.ok('staff hiding it still takes it off', not app.photo_render_live(test.rqph_row('rqph_c', 'rear')));
update vehicle_photos set r45 = r45 - 'hidden' where id = (test.rqph_row('rqph_c', 'rear')).id;
update vehicle_photos set r45 = r45 || '{"state": "done"}' where vehicle_id = test.id('vehicle:rqph_c') and r48;
select app.photo_r48_angle_redo();
select test.ok('each one once: a second run queues none of them again', not exists (select 1 from vehicle_photos where vehicle_id = test.id('vehicle:rqph_c') and r48 and r45 ->> 'state' = 'redo'));

-- ---------------------------------------------------------------- 4. the home sections and the sample cards: only the side profile
create or replace function test.rqph_made(p_shot text, p_cutout jsonb, p_crop jsonb default null) returns jsonb language plpgsql as $$
declare ph uuid := app.photo_r48_queue(null, test.id('vehicle:rqph_d'), p_shot, true); v uuid;
begin
  select j.id into v from listing_jobs j where j.vehicle_photo_id = ph and j.kind = 'photo_r45' order by j.created_at desc limit 1;
  update listing_jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = 'rqph', started_at = now() where id = v;
  return app.worker_listing_result(v, jsonb_build_object('ok', true, 'provider', 'ai', 'output', jsonb_build_object(
    'processed_path', 'vehicles/rqph/d-' || p_shot || '-r48.jpg', 'width', 1800, 'height', 1200, 'variants', '[]'::jsonb, 'preset_version', 'gemini_r48', 'flags', '[]'::jsonb,
    'showroom', jsonb_build_object('provider', 'ai', 'mode', 'r48', 'spec', app.photo_r48_spec(), 'scene', 'showroom_dark', 'background', 'site/cutouts/room-r48.4.jpg', 'cutout', p_cutout, 'crop', p_crop),
    'r45', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'generated', true, 'plates', '[]'::jsonb, 'view', p_shot, 'reasons', '[]'::jsonb,
      'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'reasons', '[]'::jsonb, 'at', now())))));
end $$;
select test.mk_vehicle('rqph_d', 'rqph_olive');
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:rqph_d'), 'rqph-d', 'Test car D', 'published', now());
select test.rqph_photo('rqph_d', 'front_left', false, null, 1);
-- a three-quarter's matte (as before 5270) and the side profile's matte and crop (the worker since 5270)
select test.rqph_made('front_left', jsonb_build_object('path', 'site/cutouts/' || test.id('vehicle:rqph_d') || '/front_left-abc001.png', 'width', 1800, 'height', 1200, 'kind', 'matte',
  'box', jsonb_build_object('x', 0.1, 'y', 0.3, 'w', 0.8, 'h', 0.5)));
select test.ok('no side profile yet: no home section and no sample card gets this car (never another angle)',
  not exists (select 1 from jsonb_array_elements(app.site_cutouts('left', 24)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rqph_d'))
  and not exists (select 1 from jsonb_array_elements(app.site_studio_covers(48)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rqph_d') and e ->> 'shot' = 'left'));
select test.rqph_made('left', jsonb_build_object('path', 'site/cutouts/' || test.id('vehicle:rqph_d') || '/left-abc002.png', 'width', 1800, 'height', 1200, 'kind', 'matte',
  'box', jsonb_build_object('x', 0.1, 'y', 0.3, 'w', 0.8, 'h', 0.5)),
  jsonb_build_object('path', 'site/cutouts/' || test.id('vehicle:rqph_d') || '/left-cut-abc003.png', 'width', 1400, 'height', 560, 'kind', 'cutout'));
select test.eq('the side profile keeps its matte (cards) and its crop (sections)', (select string_agg(k.shot || ':' || k.kind, ',' order by k.shot) from site_cutouts k
  where k.vehicle_id = test.id('vehicle:rqph_d')), 'front_left:matte,left:matte,left_cut:cutout');
select test.eq('REQ-144: the home sections and the hero get the side profile''s crop, with its angle (the sample car''s)',
  (select (e ->> 'shot') || '|' || (e ->> 'path') from jsonb_array_elements(app.site_cutouts('left', 24)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rqph_d')),
  'left|site/cutouts/' || test.id('vehicle:rqph_d') || '/left-cut-abc003.png');
select test.eq('REQ-144: a card that shows a sample photo gets the side profile''s matte, with its angle, never the full photo',
  (select (e ->> 'shot') || '|' || (e ->> 'path') from jsonb_array_elements(app.site_studio_covers(48)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rqph_d')),
  'left|site/cutouts/' || test.id('vehicle:rqph_d') || '/left-abc002.png');
select test.eq('the car''s own card opens on the side profile and drives off with its matte',
  (select (r -> 'cover' ->> 'shot') || '|' || (r -> 'cover' -> 'cutout' ->> 'kind') from (select app.photo_row_cover(test.id('vehicle:rqph_d'), '{}'::jsonb) r) x), 'left|matte');
select test.ok('a crop outside the side profile''s name is never kept', not exists (select 1 from site_cutouts k where k.shot = 'left_cut' and k.path !~ '/left-cut-[0-9a-f]+\.png$' and k.vehicle_id = test.id('vehicle:rqph_d')));

