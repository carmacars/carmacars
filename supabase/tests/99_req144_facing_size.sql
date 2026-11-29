-- 99: migration 5360 (REQ-144, owner Nov 28 22:15): every studio render faces the sample car's way. A live render recorded as
-- facing the other way (a report by car code, or the view the check read) is mirrored on the site, its cutouts turn with it
-- and it is made again once, live until the new one passes; the public photos give the car's box for the sample size.
-- Fixtures start with "rqfs_"; no real names or plates.
select test.suite('99 render facing and size (5360)');

update program_settings set listing_showroom_ai = true, listing_photo_r48_auto = true, listing_photo_r45_auto = false, listing_photo_r45_batch = 200,
       listing_photo_r45_reserve = 0, listing_showroom_ai_daily = 20000, listing_photo_r48_paused_at = null, photo_daily_budget_microusd = 1000000000
 where id = (select id from app.settings());
select test.mk_owner('rqfs_olive');
select test.mk_vehicle('rqfs_a', 'rqfs_olive');   -- reported: its side render faces right
select test.mk_vehicle('rqfs_b', 'rqfs_olive');   -- the check read the passenger side on its side render
select test.mk_vehicle('rqfs_c', 'rqfs_olive');   -- right
update vehicles set car_code = 'CC-RQFS' || right(id::text, 4) where id in (test.id('vehicle:rqfs_a'), test.id('vehicle:rqfs_b'), test.id('vehicle:rqfs_c'));

create or replace function test.rqfs_photo(p_car text, p_shot text, p_view text) returns uuid language sql as $$
  insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, ai_generated, r48, sort_order, r45, width, height, plate_status)
  values (test.id('vehicle:' || p_car), p_shot, p_shot, 'vehicles/original/rqfs/' || p_car || '-' || p_shot || '.jpg', 'vehicles/rqfs/' || p_car || '-' || p_shot || '.jpg',
          'approved', true, 'done', true, true, 0,
          jsonb_build_object('state', 'done', 'spec', 'r45.1', 'tries', 1, 'view', p_view,
                             'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'reasons', '[]'::jsonb, 'at', now())), 1800, 1200, 'not_visible')
  returning id $$;
create or replace function test.rqfs_row(p_car text, p_shot text) returns vehicle_photos language sql as $$
  select * from vehicle_photos where vehicle_id = test.id('vehicle:' || p_car) and shot_type = p_shot and replaced_at is null limit 1 $$;

select test.rqfs_photo('rqfs_a', 'left', 'left'), test.rqfs_photo('rqfs_a', 'front_left', 'front_left'), test.rqfs_photo('rqfs_a', 'front', 'front');
select test.rqfs_photo('rqfs_b', 'left', 'right');
select test.rqfs_photo('rqfs_c', 'left', 'left'), test.rqfs_photo('rqfs_c', 'rear_left', 'rear_left');
-- the cards' matte of A's side render, with its car's box, and a section crop
insert into site_cutouts (vehicle_id, shot, source_kind, source_bucket, source_path, path, width, height, facing, made_at, kind, plate_path, box, tries)
values (test.id('vehicle:rqfs_a'), 'left', 'studio', 'vehicle-public', 'vehicles/rqfs/rqfs_a-left.jpg', 'site/cutouts/' || test.id('vehicle:rqfs_a') || '/left-aa.png',
        1800, 1200, 'left', now(), 'matte', 'site/cutouts/' || test.id('vehicle:rqfs_a') || '/plate-aa.jpg', '{"x": 0.12, "y": 0.42, "w": 0.7, "h": 0.36}', 0),
       (test.id('vehicle:rqfs_a'), 'left_cut', 'studio', 'vehicle-public', 'vehicles/rqfs/rqfs_a-left.jpg', 'site/cutouts/' || test.id('vehicle:rqfs_a') || '/left-cut-aa.png',
        1200, 400, 'left', now(), 'cutout', null, null, 0);

select test.eq('the standard facing of each view (web r48.ts FACING) and of each view the check reads (VIEW_WORDS)',
  (select string_agg(coalesce(app.photo_standard_facing(s), '-') || '/' || coalesce(app.photo_view_facing(s), '-'), ',' order by n)
     from unnest(array['left', 'front_left', 'rear_left', 'right', 'rear_right', 'front']) with ordinality t(s, n)),
  'left/left,left/left,right/right,-/right,-/left,-/-');

select test.eq('REQ-144: the reported side render and the passenger side read by the check are queued again; the rest stay',
  app.photo_r48_facing_redo(array[(select car_code from vehicles where id = test.id('vehicle:rqfs_a'))]), 2);
select test.eq('each render records where it faces',
  (select string_agg(v.k || ':' || coalesce(ph.r45 ->> 'facing', '-') || ':' || (ph.r45 ->> 'state'), ',' order by v.k)
     from (values ('a-left', 'rqfs_a', 'left'), ('a-front_left', 'rqfs_a', 'front_left'), ('a-front', 'rqfs_a', 'front'), ('b-left', 'rqfs_b', 'left'),
                  ('c-left', 'rqfs_c', 'left'), ('c-rear_left', 'rqfs_c', 'rear_left')) v(k, car, shot)
     cross join lateral test.rqfs_row(v.car, v.shot) ph),
  'a-front:-:done,a-front_left:left:done,a-left:right:redo,b-left:right:redo,c-left:left:done,c-rear_left:right:done');
select test.ok('they stay on the site, the old file kept live (redo_live)',
  app.photo_render_live(test.rqfs_row('rqfs_a', 'left')) and app.photo_render_live(test.rqfs_row('rqfs_b', 'left'))
  and (test.rqfs_row('rqfs_a', 'left')).r45 ->> 'redo_live' = 'vehicles/rqfs/rqfs_a-left.jpg');
select test.eq('queued once: a second run queues nothing', app.photo_r48_facing_redo(array[(select car_code from vehicles where id = test.id('vehicle:rqfs_a'))]), 0);

select test.eq('REQ-144: the cutouts made from it turn with it (the home sections mirror it, the drive-off runs its way)',
  (select string_agg(shot || ':' || facing, ',' order by shot) from site_cutouts where vehicle_id = test.id('vehicle:rqfs_a')), 'left:right,left_cut:right');
update site_cutouts set facing = 'left' where vehicle_id = test.id('vehicle:rqfs_a') and shot = 'left_cut';
select test.eq('a cutout written again with the label''s facing keeps its render''s', (select facing from site_cutouts where vehicle_id = test.id('vehicle:rqfs_a') and shot = 'left_cut'), 'right');

select test.ok('REQ-144: the car page shows it mirrored, with its car''s box; a render facing the standard way is not mirrored',
  (select bool_and(case e ->> 'shot' when 'left' then (e ->> 'mirror')::boolean and e #>> '{box,w}' = '0.7' else not (e ? 'mirror') end)
     from jsonb_array_elements(app.public_listing_photos(test.id('vehicle:rqfs_a'))) e)
  and (select bool_and(not (e ? 'mirror')) from jsonb_array_elements(app.public_listing_photos(test.id('vehicle:rqfs_c'))) e));
select test.ok('the card''s cover says mirror and gives the box',
  coalesce((app.photo_row_cover(test.id('vehicle:rqfs_a'), '{}'::jsonb) #>> '{cover,mirror}')::boolean, false)
  and app.photo_row_cover(test.id('vehicle:rqfs_a'), '{}'::jsonb) #>> '{cover,box,x}' = '0.12'
  and not (app.photo_row_cover(test.id('vehicle:rqfs_c'), '{}'::jsonb) -> 'cover' ? 'mirror'));
select test.ok('only the renders that face the other way are mirrored',
  app.photo_render_mirror(test.rqfs_row('rqfs_a', 'left')) and not app.photo_render_mirror(test.rqfs_row('rqfs_c', 'rear_left'))
  and not app.photo_render_mirror(test.rqfs_row('rqfs_a', 'front')));

-- ---------------------------------------------------------------- the redo passes: the cached card cover is no longer mirrored
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:rqfs_a'), 'rqfs-a', 'Test car A', 'published', now());
select app.listing_cache_refresh(array[test.id('vehicle:rqfs_a')]);
select test.ok('before the redo: the cached card cover is mirrored',
  coalesce((select (c.row #>> '{cover,mirror}')::boolean from app.listing_row_cache c where c.vehicle_id = test.id('vehicle:rqfs_a')), false));
-- a real photo of the car to make it from
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, ai_generated, r48, sort_order, width, height, plate_status)
values (test.id('vehicle:rqfs_a'), 'left', 'left', 'vehicles/original/rqfs/rqfs_a-left-real.jpg', 'vehicles/rqfs/rqfs_a-left-real.jpg', 'approved', true, 'done', false, false, 5, 1800, 1200, 'not_visible');
select test.ok('the redo is queued as a step', app.photo_r48_queue(null, test.id('vehicle:rqfs_a'), 'left', false) is not null);
create or replace function test.rqfs_pass() returns jsonb language plpgsql as $$
declare v uuid := (select j.id from listing_jobs j where j.vehicle_id = test.id('vehicle:rqfs_a') and j.kind = 'photo_r45' order by j.created_at desc limit 1);
begin
  update listing_jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = 'rqfs', started_at = now() where id = v;
  return app.worker_listing_result(v, jsonb_build_object('ok', true, 'provider', 'ai', 'output', jsonb_build_object(
    'processed_path', 'vehicles/rqfs/rqfs_a-left-new.jpg', 'width', 1800, 'height', 1200, 'variants', '[]'::jsonb, 'preset_version', 'gemini_r48', 'flags', '[]'::jsonb,
    'showroom', jsonb_build_object('provider', 'ai', 'mode', 'r48', 'spec', app.photo_r48_spec(), 'scene', 'showroom_dark', 'background', 'site/cutouts/room-rqfs.jpg',
      'cutout', jsonb_build_object('path', 'site/cutouts/' || test.id('vehicle:rqfs_a') || '/left-bb.png', 'width', 1800, 'height', 1200, 'kind', 'matte',
                                   'box', jsonb_build_object('x', 0.2, 'y', 0.45, 'w', 0.6, 'h', 0.35))),
    'r45', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'generated', true, 'plates', '[]'::jsonb, 'view', 'left', 'nose', 'left', 'reasons', '[]'::jsonb,
      'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'reasons', '[]'::jsonb, 'at', now())))));
end $$;
select test.rqfs_pass();
select test.eq('the passed render records the check''s nose', (select ph.r45 ->> 'facing' from vehicle_photos ph where ph.processed_path = 'vehicles/rqfs/rqfs_a-left-new.jpg'), 'left');
select test.ok('REQ-144: after the redo passes, the cached card cover faces the sample''s way (no mirror) and has the new box',
  (select not (c.row -> 'cover' ? 'mirror') and c.row #>> '{cover,path}' = 'vehicles/rqfs/rqfs_a-left-new.jpg' and c.row #>> '{cover,cutout,box,w}' = '0.6'
     from app.listing_row_cache c where c.vehicle_id = test.id('vehicle:rqfs_a')),
  (select c.row ->> 'cover' from app.listing_row_cache c where c.vehicle_id = test.id('vehicle:rqfs_a')));
