-- 99: migration 3040 (release 48): a plate only where the car has one. Whether the car's own photos show a plate at the end
-- a view shows (photo_r48_plate_end), carried in the r48 step's context (plate_end), and the studio views that may carry a
-- blank plate patch or a large blur made again by the fleet job (photo_r48_plate_requeue), once.
-- Fixtures start with "rp40_"; no real names or plates.
select test.suite('99 r48 plates present (3040)');

update program_settings set listing_showroom_ai = true, listing_photo_r48_auto = true, listing_photo_r45_auto = false, listing_photo_r45_batch = 200,
       listing_photo_r45_reserve = 0, listing_showroom_ai_daily = 20000
 where id = (select id from app.settings());

select test.mk_user('rp40_admin', 'admin');
select test.mk_owner('rp40_olive');
select test.mk_vehicle('rp40_a', 'rp40_olive');
select test.mk_vehicle('rp40_b', 'rp40_olive');

create or replace function test.rp40_up(p_intake uuid, p_shot text) returns uuid language sql as $$
  select (app.record_listing_upload(test.id('rp40_admin'), p_intake, jsonb_build_object('shot_type', p_shot,
          'original_path', 'vehicles/original/rp40/' || p_shot || '-' || md5(random()::text) || '.jpg', 'width', 3000, 'height', 2000, 'byte_size', 900000, 'mime_type', 'image/jpeg')) ->> 'photo_id')::uuid $$;
create or replace function test.rp40_row(p_car text, p_shot text) returns vehicle_photos language sql as $$
  select * from vehicle_photos where vehicle_id = test.id('vehicle:' || p_car) and r48 and shot_type = p_shot and replaced_at is null order by created_at desc limit 1 $$;
create or replace function test.rp40_job(p_photo uuid) returns listing_jobs language sql as $$
  select * from listing_jobs where vehicle_photo_id = p_photo and kind = 'photo_r45' order by created_at desc limit 1 $$;

create temp table rp40_i as select
  (app.start_listing_intake(test.id('rp40_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:rp40_a'))) ->> 'intake_id')::uuid as a,
  (app.start_listing_intake(test.id('rp40_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:rp40_b'))) ->> 'intake_id')::uuid as b;
-- car a: its front photo checked with no plate (an Ontario car without a front plate), its rear with the plate covered
create temp table rp40_p as select test.rp40_up((select a from rp40_i), 'front_left') as fl, test.rp40_up((select a from rp40_i), 'rear') as rear,
  test.rp40_up((select a from rp40_i), 'left') as side;
update vehicle_photos set background_status = 'done', status = 'approved', is_public = true,
       processed_path = coalesce(processed_path, 'vehicles/rp40/' || shot_type || '-' || left(id::text, 6) || '.jpg'),
       plate_status = case shot_type when 'front_left' then 'not_visible' when 'rear' then 'covered' else 'not_visible' end,
       plate_boxes = case shot_type when 'rear' then '[{"x": 0.45, "y": 0.7, "w": 0.1, "h": 0.04}]'::jsonb else '[]'::jsonb end
 where vehicle_id = test.id('vehicle:rp40_a') and replaced_at is null and not r48;
-- car b: a front photo not checked yet
select test.rp40_up((select b from rp40_i), 'front');
update vehicle_photos set background_status = 'done', status = 'approved', processed_path = coalesce(processed_path, 'vehicles/rp40/b-' || left(id::text, 6) || '.jpg')
 where vehicle_id = test.id('vehicle:rp40_b') and replaced_at is null and not r48;
update listing_jobs set status = 'succeeded', finished_at = now() where vehicle_id in (test.id('vehicle:rp40_a'), test.id('vehicle:rp40_b')) and status in ('queued', 'running');

-- ---------------------------------------------------------------- 1. whether the car has a plate at that end
select test.eq('a front checked with no plate: no front plate (every front view)',
  array[app.photo_r48_plate_end(test.id('vehicle:rp40_a'), 'front_left'), app.photo_r48_plate_end(test.id('vehicle:rp40_a'), 'front')], array['no', 'no']);
select test.eq('a rear with its plate covered: a rear plate (every rear view)',
  array[app.photo_r48_plate_end(test.id('vehicle:rp40_a'), 'rear_left'), app.photo_r48_plate_end(test.id('vehicle:rp40_a'), 'rear')], array['yes', 'yes']);
select test.ok('a side profile or an inside view shows no end; a front not checked yet is not known',
  app.photo_r48_plate_end(test.id('vehicle:rp40_a'), 'left') is null and app.photo_r48_plate_end(test.id('vehicle:rp40_a'), 'dashboard') is null
  and app.photo_r48_plate_end(test.id('vehicle:rp40_b'), 'front') is null and app.photo_r48_plate_end(test.id('vehicle:rp40_b'), 'rear') is null);

-- ---------------------------------------------------------------- 2. the r48 step's context carries it
select app.photo_r48_queue(null, test.id('vehicle:rp40_a'), s, false) from unnest(array['front_left', 'rear', 'left']) s;
select test.eq('the front three-quarter step is told the car has no front plate',
  app.listing_job_context((test.rp40_job((test.rp40_row('rp40_a', 'front_left')).id)).id) #>> '{input,r45,plate_end}', 'no');
select test.eq('the rear step is told the car carries a rear plate',
  app.listing_job_context((test.rp40_job((test.rp40_row('rp40_a', 'rear')).id)).id) #>> '{input,r45,plate_end}', 'yes');
select test.ok('the side profile step: not known (null), the rest of the context kept',
  (select x -> 'input' -> 'r45' ? 'plate_end' and x #>> '{input,r45,plate_end}' is null and x #>> '{input,r45,shot}' = 'left' and x #>> '{input,r45,mode}' = 'r48'
     from (select app.listing_job_context((test.rp40_job((test.rp40_row('rp40_a', 'left')).id)).id) as x) t));

-- ---------------------------------------------------------------- 3. the views made before 3040 are made again, once
-- made before 3040: the three views done; the side profile once with a plain result, the rear with a blurred plate
-- (the requeue takes every car's views: photos other files left go first, so the counts below are this car's own)
select app.photo_r48_plate_requeue();
update listing_jobs set status = 'succeeded', finished_at = now() where vehicle_id = test.id('vehicle:rp40_a') and kind = 'photo_r45' and status in ('queued', 'running');
update vehicle_photos set r45 = jsonb_build_object('state', 'done', 'tries', 1, 'spec', 'r48.2', 'reasons', '[]'::jsonb), processed_path = 'vehicles/rp40/r48-' || shot_type || '.jpg',
       plate_status = case when shot_type = 'rear' then 'covered' else 'not_visible' end
 where vehicle_id = test.id('vehicle:rp40_a') and r48;
select test.eq('the requeue takes the front and rear views (a blank plate patch or a blur), not a plain side profile', app.photo_r48_plate_requeue(), 2);
select test.ok('they are made again (state redo, no try counted); the side profile stays done',
  (test.rp40_row('rp40_a', 'front_left')).r45 ->> 'state' = 'redo' and ((test.rp40_row('rp40_a', 'front_left')).r45 ->> 'tries')::int = 0
  and (test.rp40_row('rp40_a', 'rear')).r45 ->> 'state' = 'redo' and (test.rp40_row('rp40_a', 'left')).r45 ->> 'state' = 'done'
  and (test.rp40_row('rp40_a', 'front_left')).processed_path = 'vehicles/rp40/r48-front_left.jpg');
update vehicle_photos set plate_status = 'covered' where id = (test.rp40_row('rp40_a', 'left')).id;
select test.eq('a side profile with a blurred plate is made again too', app.photo_r48_plate_requeue(), 1);
select app.photo_r48_queue(null, test.id('vehicle:rp40_a'), 'front_left', false);
select test.ok('the fleet job queues the views made again (a step for the view in redo)', exists (select 1 from listing_jobs j where j.vehicle_photo_id = (test.rp40_row('rp40_a', 'front_left')).id and j.kind = 'photo_r45' and j.status = 'queued'));

-- a view made after 3040 records it and is never taken again
create temp table rp40_j as select (test.rp40_job((test.rp40_row('rp40_a', 'front_left')).id)).id as id;
update listing_jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = 'rp40', started_at = now() where id = (select id from rp40_j);
select app.worker_listing_result((select id from rp40_j), jsonb_build_object('ok', true, 'provider', 'ai', 'output', jsonb_build_object('processed_path', 'vehicles/rp40/r48-fl-new.jpg',
  'width', 1800, 'height', 1200, 'variants', '[]'::jsonb, 'preset_version', 'gemini_r48', 'flags', '[]'::jsonb,
  'showroom', jsonb_build_object('provider', 'ai', 'mode', 'r48', 'spec', 'r48.2', 'scene', 'showroom_dark'),
  'r45', jsonb_build_object('pass', true, 'spec', 'r48.2', 'generated', true, 'plates', '[]'::jsonb, 'model', 'm', 'view', 'front_left', 'reasons', '[]'::jsonb,
    'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'reasons', '[]'::jsonb)))));  -- 3701: passed the studio gate
select test.ok('the new view: done, no plate cover, marked as following 3040',
  (test.rp40_row('rp40_a', 'front_left')).r45 ->> 'state' = 'done' and (test.rp40_row('rp40_a', 'front_left')).r45 ->> 'plate_rule' = '3040'
  and (test.rp40_row('rp40_a', 'front_left')).plate_status = 'not_visible' and (test.rp40_row('rp40_a', 'front_left')).processed_path = 'vehicles/rp40/r48-fl-new.jpg');
select test.eq('a view that follows 3040 is not taken again', app.photo_r48_plate_requeue(), 0);

-- ---------------------------------------------------------------- 4. real studio covers where a sample photo was shown
select test.eq('a car not published: its studio cover is not shown', (select count(*) from jsonb_array_elements(app.site_studio_covers(48)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rp40_a')), 0::bigint);
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:rp40_a'), 'rp40-a', 'Test car A', 'published', now()) on conflict do nothing;
update vehicle_listings set status = 'published', published_at = coalesce(published_at, now()) where vehicle_id = test.id('vehicle:rp40_a');
-- 5080 / REQ-002: where a sample photo was shown, only the real car's cutout on the one room, never its full render
select test.ok('a published real car''s live studio cover without its cutout: not shown in place of a sample photo',
  not exists (select 1 from jsonb_array_elements(public.site_studio_covers(48)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rp40_a')));
insert into site_cutouts (vehicle_id, shot, source_kind, source_bucket, source_path, path, width, height, facing, made_at, kind, plate_path)
values (test.id('vehicle:rp40_a'), 'front_left', 'studio', 'vehicle-public', 'vehicles/rp40/r48-fl-new.jpg', 'site/cutouts/rp40/front_left-a1.png', 1800, 1200, 'left', now(), 'matte', 'site/cutouts/room-r48.4.jpg');
select test.ok('with its cutout: the cutout and the room are shown, with its size, never the render itself',
  exists (select 1 from jsonb_array_elements(public.site_studio_covers(48)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rp40_a')
            and e ->> 'path' = 'site/cutouts/rp40/front_left-a1.png' and e ->> 'plate' = 'site/cutouts/room-r48.4.jpg' and (e ->> 'width')::int = 1800 and jsonb_typeof(e -> 'variants') = 'array'));
update vehicles set is_sample = true where id = test.id('vehicle:rp40_a');
select test.eq('a sample car''s photo is never one of them', (select count(*) from jsonb_array_elements(app.site_studio_covers(48)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rp40_a')), 0::bigint);
update vehicles set is_sample = false where id = test.id('vehicle:rp40_a');
update vehicle_photos set status = 'rejected', is_public = false where id = (test.rp40_row('rp40_a', 'front_left')).id;
select test.eq('a cover taken off the site is not shown', (select count(*) from jsonb_array_elements(app.site_studio_covers(48)) e where (e ->> 'vehicle_id')::uuid = test.id('vehicle:rp40_a')), 0::bigint);
select test.ok('the site may read them; the inner function is the server''s',
  has_function_privilege('anon', 'public.site_studio_covers(integer)', 'execute') and not has_function_privilege('anon', 'app.site_studio_covers(integer)', 'execute'));

-- ---------------------------------------------------------------- 5. privileges
select test.ok('the new functions are the server''s only',
  not has_function_privilege('authenticated', 'app.photo_r48_plate_end(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'app.photo_r48_plate_requeue()', 'execute')
  and has_function_privilege('service_role', 'app.photo_r48_plate_requeue()', 'execute'));

-- ---------------------------------------------------------------- 6660 (REQ-1039): the parade shows every car with a cutout
select test.ok('6660: site_cutouts gives up to 400 cars a shot (was 24), so the owner band parade shows every car',
  position('limit least(greatest(coalesce(p_limit, 12), 1), 400)' in pg_get_functiondef('app.site_cutouts(text, integer)'::regprocedure)) > 0
  and jsonb_typeof(public.site_cutouts('left', 400)) = 'array');

-- ---------------------------------------------------------------- REQ-1098 (6691, 6692): the metadata of every stored file
-- Fixtures start with "pm51_".

select test.mk_user('pm51_admin', 'admin');
select test.mk_owner('pm51_olive');
select test.mk_vehicle('pm51_a', 'pm51_olive');
update vehicles set make = 'BMW', model = 'M3', trim = 'Competition', year = 2022, colour = 'Grey' where id = test.id('vehicle:pm51_a');

create temp table pm51_i as select (app.start_listing_intake(test.id('pm51_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:pm51_a'))) ->> 'intake_id')::uuid as a;
create or replace function test.pm51_up(p_shot text) returns uuid language sql as $$
  select (app.record_listing_upload(test.id('pm51_admin'), (select a from pm51_i), jsonb_build_object('shot_type', p_shot,
          'original_path', 'vehicles/original/pm51/' || p_shot || '.jpg', 'width', 3000, 'height', 2000, 'byte_size', 900000, 'mime_type', 'image/jpeg')) ->> 'photo_id')::uuid $$;
create temp table pm51_p as select test.pm51_up('left') as side, test.pm51_up('rear') as rear;
update vehicle_photos set processed_path = 'vehicles/pm51/side.jpg', status = 'approved',
       variants = '[{"width": 480, "format": "jpeg", "path": "vehicles/pm51/side-480.jpg"}]'::jsonb where id = (select side from pm51_p);
update vehicle_photos set processed_path = 'vehicles/pm51/rear.jpg', status = 'approved' where id = (select rear from pm51_p);
insert into site_cutouts (vehicle_id, shot, source_kind, source_bucket, source_path, path, width, height)
  values (test.id('vehicle:pm51_a'), 'left', 'studio', 'vehicle-public', 'vehicles/pm51/side.jpg', 'site/cutouts/' || test.id('vehicle:pm51_a') || '/left-abc.webp', 1200, 500);

select test.eq('a listing photo: the car, its view and its kind',
  array[app.photo_file_meta('vehicles/pm51/side.jpg') ->> 'kind', app.photo_file_meta('vehicles/pm51/side.jpg') ->> 'model', app.photo_file_meta('vehicles/pm51/side.jpg') ->> 'colour'],
  array['photo', 'M3', 'Grey']);
select test.ok('every photo has its own place in the listing',
  (app.photo_file_meta('vehicles/pm51/side.jpg') ->> 'position') is distinct from (app.photo_file_meta('vehicles/pm51/rear.jpg') ->> 'position')
  and (app.photo_file_meta('vehicles/pm51/side.jpg') ->> 'total')::int = 2);
select test.eq('a smaller copy of a photo carries its width',
  array[app.photo_file_meta('vehicles/pm51/side-480.jpg') ->> 'kind', app.photo_file_meta('vehicles/pm51/side-480.jpg') ->> 'width'], array['size', '480']);
select test.eq('a cutout: its own kind and the side profile view',
  array[app.photo_file_meta('site/cutouts/' || test.id('vehicle:pm51_a') || '/left-abc.webp') ->> 'kind', app.photo_file_meta('site/cutouts/' || test.id('vehicle:pm51_a') || '/left-abc.webp') ->> 'label'],
  array['cutout', 'Side profile']);
select test.eq('a file with only the car in its path is a plain file of that car',
  app.photo_file_meta('vehicles/' || test.id('vehicle:pm51_a') || '/original/x.jpg') ->> 'kind', 'file');
select test.ok('a file with no car is not stamped', app.photo_file_meta('site/logo.png') is null);

-- every other stored file is marked first, so the 500 of the list are only this car's files (the list is ordered by path)
do $$ begin
  loop
    perform app.photo_meta_mark(array(select p from jsonb_array_elements_text(app.photo_meta_due(500)) p where p not like '%pm51%'));
    exit when not exists (select 1 from jsonb_array_elements_text(app.photo_meta_due(500)) p where p not like '%pm51%');
  end loop;
end $$;
-- the cutout's path has no pm51 in it, so the loop above marked it: only the photo and its smaller copy are counted here
select test.ok('the stored files are due', app.photo_meta_due(500) ?& array['vehicles/pm51/side.jpg', 'vehicles/pm51/side-480.jpg', 'vehicles/pm51/rear.jpg']);
select test.eq('the mark counts the files it takes', app.photo_meta_mark(array['vehicles/pm51/side.jpg', 'vehicles/pm51/rear.jpg']), 2);
-- a separate statement: a function in the same statement does not see rows the mark just wrote
select test.ok('the mark takes them off the list', not (app.photo_meta_due(500) ? 'vehicles/pm51/side.jpg'));
select test.eq('a rerun of the mark gives nothing', app.photo_meta_mark(array['vehicles/pm51/side.jpg']), 0);

-- migration 7219 (REQ-1202): a test or stand-in booking's check-in photos are never a Gemini source (fixtures start with gs19_)
select test.mk_owner('gs19_olive');
select test.mk_vehicle('gs19_car', 'gs19_olive');
select test.mk_renter('gs19_real', false);
select test.mk_renter('gs19_dummy', false);
update renters set email = 'verify-gs19dummy@carmacars.ca' where id = test.id('renter:gs19_dummy');

select test.mk_booking('GS19-1', 'gs19_car', 'gs19_real', '2026-01-05 10:00', '2026-01-06 10:00');
select test.mk_booking('GS19-2', 'gs19_car', 'gs19_dummy', '2026-01-07 10:00', '2026-01-08 10:00');

set session_replication_role = replica;
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_by_role, performed_at)
values (test.id('gs19_cr1'), test.id('vehicle:gs19_car'), test.id('booking:GS19-1'), 'pickup', 'field', timestamptz '2026-01-05 10:00-05'),
       (test.id('gs19_cr2'), test.id('vehicle:gs19_car'), test.id('booking:GS19-2'), 'pickup', 'field', timestamptz '2026-01-07 10:00-05');
insert into condition_report_photos (condition_report_id, seq, shot, storage_path)
values (test.id('gs19_cr1'), 1, 'front_left', 'bookings/gs19/real-front-left.jpg'),
       (test.id('gs19_cr2'), 1, 'front_left', 'bookings/gs19/dummy-front-left.jpg');
set session_replication_role = origin;

select test.ok('the real booking''s check-in photo is offered',
  (app.photo_r48_refs(test.id('vehicle:gs19_car'), 'front_left')::text like '%real-front-left.jpg%'));
select test.ok('the test booking''s check-in photo is never offered',
  (app.photo_r48_refs(test.id('vehicle:gs19_car'), 'front_left')::text not like '%dummy-front-left.jpg%'));

-- migration 7602 (REQ-144): a person says what a photo shows, and the site's order follows (fixtures start with pv20_)
select test.mk_user('pv20_admin', 'admin');
select test.mk_user('pv20_renter', 'renter');
select test.mk_owner('pv20_olive');
select test.mk_vehicle('pv20_car', 'pv20_olive');
insert into vehicle_photos (id, vehicle_id, angle, shot_type, original_path, processed_path, status, sort_order, is_cover, plate_status, is_public, background_status, ai_generated, r48)
values (test.id('pv20_wheel'), test.id('vehicle:pv20_car'), 'front_left', 'front_left', 'pv20/0.jpg', 'pv20/0.jpg', 'approved', 0, true, 'not_visible', true, 'done', false, false),
       (test.id('pv20_front'), test.id('vehicle:pv20_car'), 'other', 'other', 'pv20/1.jpg', 'pv20/1.jpg', 'approved', 1, false, 'not_visible', true, 'done', false, false),
       (test.id('pv20_side'), test.id('vehicle:pv20_car'), 'other', 'other', 'pv20/2.jpg', 'pv20/2.jpg', 'approved', 2, false, 'not_visible', true, 'done', false, false),
       (test.id('pv20_render'), test.id('vehicle:pv20_car'), 'front', 'front', 'pv20/3.jpg', 'pv20/3.jpg', 'approved', 3, false, 'not_visible', false, 'done', true, true);
select test.eq('before: the photo the import called front left leads', (app.cover_photo(test.id('vehicle:pv20_car'))).id, test.id('pv20_wheel'));
select test.ok('a photo is filed through the staff door',
  (app.door(test.id('pv20_admin'), 'aal2', 'ops_do', 'photo_view_set', jsonb_build_object('photo', test.id('pv20_front'), 'shot', 'front_left')) ->> 'changed')::boolean);
select test.eq('the photo that had the view gives it up', (select shot_type from vehicle_photos where id = test.id('pv20_wheel')), 'exterior_more');
select app.photo_view_set(test.id('pv20_admin'), jsonb_build_object('photo', test.id('pv20_wheel'), 'shot', 'dashboard'));
select app.photo_view_set(test.id('pv20_admin'), jsonb_build_object('photo', test.id('pv20_side'), 'shot', 'left'));
select test.eq('after: side, front, then the inside photo; the first is the cover',
  (select string_agg(right(e ->> 'path', 5), ' ' order by n) from jsonb_array_elements(app.public_listing_photos(test.id('vehicle:pv20_car'))) with ordinality t(e, n)), '2.jpg 1.jpg 0.jpg');
select test.eq('the staff list has the same order and no render',
  (select string_agg(e ->> 'shot', ' ' order by n) from jsonb_array_elements(app.door(test.id('pv20_admin'), 'aal2', 'ops_read', 'photo_views',
     jsonb_build_object('vehicle', test.id('vehicle:pv20_car'))) -> 'photos') with ordinality t(e, n)), 'left front_left dashboard');
select test.throws('a renter cannot file a photo', format('select app.photo_view_set(%L, %L::jsonb)', test.id('pv20_renter'),
  jsonb_build_object('photo', test.id('pv20_side'), 'shot', 'left')), '%edits listing photos%');
select test.throws('a studio render is never filed by hand', format('select app.photo_view_set(%L, %L::jsonb)', test.id('pv20_admin'),
  jsonb_build_object('photo', test.id('pv20_render'), 'shot', 'left')), '%own photos%');
select test.throws('a view that is not on the list is refused', format('select app.photo_view_set(%L, %L::jsonb)', test.id('pv20_admin'),
  jsonb_build_object('photo', test.id('pv20_side'), 'shot', 'odometer')), '%what the photo shows%');
-- REQ-1202 (7580): every view names its own camera drawing, the three-quarters too
select test.eq('the guide of each view', (select string_agg(coalesce(substring(app.photo_r48_guide(test.id('vehicle:gs19_car'), s) from '-(q-[a-z]+|[a-z]+)\.jpg$'), 'none'), ',' order by n)
  from unnest(array['left', 'front_left', 'rear_left', 'front', 'rear', 'dashboard', 'front_seats', 'wheel']) with ordinality u(s, n)),
  'side,q-front,q-rear,front,rear,dash,seats,wheel');

-- ---------------------------------------------------------------- REQ-1369 (7632): the widgets' cars: each car's own cutout of a photo
-- that is live; a car without one is left out (never another car's picture); the server only
create or replace function test.w7588() returns jsonb language sql as $$
  select public.server_widget_cars('{}', array[test.id('vehicle:pm51_a'), test.id('vehicle:rp40_b')]) -> 'cars' $$;
select test.eq('7632: a photo that is not live gives a widget nothing', test.w7588(), '{}'::jsonb);
update vehicle_photos set r48 = true, r45 = jsonb_build_object('redo_live', processed_path) where id = (select side from pm51_p);
select test.eq('7632: a widget gets the car''s own cutout, and nothing for a car without one', test.w7588(),
  jsonb_build_object(test.id('vehicle:pm51_a')::text, jsonb_build_object('path', 'site/cutouts/' || test.id('vehicle:pm51_a') || '/left-abc.webp', 'width', 1200, 'height', 500)));
select test.ok('7632: the server only', not has_function_privilege('authenticated', 'public.server_widget_cars(text[], uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.server_widget_cars(text[], uuid[])', 'execute'));

-- migration 7732 (REQ-1394): a live studio view never takes the car's real photos off its page (fixtures start with rs28_)
select test.mk_owner('rs28_olive');
select test.mk_vehicle('rs28_car', 'rs28_olive');
insert into vehicle_photos (id, vehicle_id, angle, shot_type, original_path, processed_path, status, sort_order, is_cover, plate_status, is_public, background_status, ai_generated, r48, provider, preset_version)
values (test.id('rs28_front'), test.id('vehicle:rs28_car'), 'front_left', 'front_left', 'rs28/o1.jpg', 'rs28/1.jpg', 'approved', 0, true, 'not_visible', true, 'done', false, false, 'local', 'studio_v1'),
       (test.id('rs28_more'), test.id('vehicle:rs28_car'), 'other', 'other', 'rs28/2.jpg', 'rs28/2.jpg', 'approved', 1, false, 'not_visible', true, 'done', false, false, null, null);
create or replace function test.rs28_page() returns text language sql as $$
  select coalesce(string_agg(right(e ->> 'path', 5), ' ' order by n), '') from jsonb_array_elements(app.public_listing_photos(test.id('vehicle:rs28_car'))) with ordinality t(e, n)
   where e ->> 'path' like 'rs28/%' $$;
select test.eq('7732: before a studio view, the two real photos', test.rs28_page(), '1.jpg 2.jpg');
insert into vehicle_photos (id, vehicle_id, angle, shot_type, original_path, processed_path, status, sort_order, plate_status, is_public, background_status, ai_generated, r48, r45)
values (test.id('rs28_side'), test.id('vehicle:rs28_car'), 'left', 'left', 'rs28/s.jpg', 'rs28/s.jpg', 'approved', 2, 'not_visible', true, 'done', true, true, jsonb_build_object('redo_live', 'rs28/s.jpg'));
select test.eq('7732: the studio view leads and both real photos stay', test.rs28_page(), 's.jpg 1.jpg 2.jpg');

-- migration 7760 (REQ-1388): an Admin hides a photo, shows it again, moves it to another car; the connector's links (fixtures ph17_)
select test.mk_user('ph17_admin', 'admin');
select test.mk_user('ph17_fleet', 'va', 'fleet');
select test.mk_owner('ph17_olive');
select test.mk_vehicle('ph17_a', 'ph17_olive');
select test.mk_vehicle('ph17_b', 'ph17_olive');
insert into vehicle_photos (id, vehicle_id, angle, shot_type, original_path, processed_path, status, sort_order, is_cover, plate_status, is_public, background_status, ai_generated, r48)
values (test.id('ph17_front'), test.id('vehicle:ph17_a'), 'front', 'front', 'partners/ph17/1.jpg', 'partners/ph17/1.jpg', 'approved', 0, true, 'not_visible', true, 'done', false, false),
       (test.id('ph17_rear'), test.id('vehicle:ph17_a'), 'rear', 'rear', 'vehicles/ph17/o2.jpg', 'vehicles/ph17/2.jpg', 'approved', 1, false, 'not_visible', true, 'done', false, false),
       (test.id('ph17_wait'), test.id('vehicle:ph17_a'), 'trunk', 'trunk', 'ph17/3.jpg', 'ph17/3.jpg', 'processed', 2, false, 'not_visible', false, 'done', false, false),
       (test.id('ph17_render'), test.id('vehicle:ph17_a'), 'left', 'left', 'ph17/4.jpg', 'ph17/4.jpg', 'approved', 3, false, 'not_visible', false, 'done', true, true),
       (test.id('ph17_bfront'), test.id('vehicle:ph17_b'), 'front', 'front', 'ph17/5.jpg', 'ph17/5.jpg', 'approved', 0, true, 'not_visible', true, 'done', false, false);
create or replace function test.ph17(p_name text, p jsonb, p_who text default 'ph17_admin') returns jsonb language sql as $$
  select app.door(test.id(p_who), 'aal2', 'ops_do', p_name, p) $$;
create or replace function test.ph17_page(p_car text) returns text language sql as $$
  select coalesce(string_agg(right(e ->> 'path', 5), ' ' order by n), '') from jsonb_array_elements(app.public_listing_photos(test.id('vehicle:' || p_car))) with ordinality t(e, n)
   where not coalesce((e ->> 'sample')::boolean, false) and e ->> 'path' like '%ph17%' $$;
select test.throws('Fleet does not hide a photo', format('select test.ph17(%L, %L::jsonb, %L)', 'photo_hide', jsonb_build_object('photo', test.id('ph17_front'), 'hidden', true), 'ph17_fleet'), '%Only an Admin%');
select test.throws('Fleet does not move a photo', format('select test.ph17(%L, %L::jsonb, %L)', 'photo_move', jsonb_build_object('photo', test.id('ph17_front'), 'vehicle', test.id('vehicle:ph17_b')), 'ph17_fleet'), '%Only an Admin%');
select test.eq('before: both photos are on the page', test.ph17_page('ph17_a'), '1.jpg 2.jpg');
select test.ph17('photo_hide', jsonb_build_object('photo', test.id('ph17_front'), 'hidden', true));
select test.eq('a hidden photo is off the page', test.ph17_page('ph17_a'), '2.jpg');
select test.ok('and no longer the cover', (select not is_cover from vehicle_photos where id = test.id('ph17_front')));
update vehicle_photos set is_public = true, status = 'approved' where id = test.id('ph17_front');
select test.ok('a job or a publish does not put it back', (select not is_public and hidden_at is not null and replaced_at is null from vehicle_photos where id = test.id('ph17_front')));
select test.ok('a studio view is never made from it', app.photo_r48_refs(test.id('vehicle:ph17_a'), 'front')::text not like '%ph17/1.jpg%');
select test.ok('the Listing tab lists it as hidden', exists (select 1 from jsonb_array_elements(app.photo_views(test.id('ph17_admin'), jsonb_build_object('vehicle', test.id('vehicle:ph17_a'))) -> 'photos') e
  where e ->> 'id' = test.id('ph17_front')::text and (e ->> 'hidden')::boolean));
select test.ph17('photo_hide', jsonb_build_object('photo', test.id('ph17_front'), 'hidden', false));
select test.eq('shown again: back on the page, first', test.ph17_page('ph17_a'), '1.jpg 2.jpg');
select test.ph17('photo_hide', jsonb_build_object('photo', test.id('ph17_wait'), 'hidden', true));
select test.ph17('photo_hide', jsonb_build_object('photo', test.id('ph17_wait'), 'hidden', false));
select test.ok('a photo that waits for approval is not published by Show', (select not is_public from vehicle_photos where id = test.id('ph17_wait')));

select test.throws('a studio view is not moved', format('select test.ph17(%L, %L::jsonb)', 'photo_move', jsonb_build_object('photo', test.id('ph17_render'), 'vehicle', test.id('vehicle:ph17_b'))), '%made for its car%');
select test.ph17('photo_move', jsonb_build_object('photo', test.id('ph17_front'), 'vehicle', test.id('vehicle:ph17_b')));
select test.eq('the moved photo leaves the first car', test.ph17_page('ph17_a'), '2.jpg');
select test.eq('and stands after the photo the other car has of that view', test.ph17_page('ph17_b'), '5.jpg 1.jpg');
select test.eq('filed with the extra photos', (select shot_type from vehicle_photos where id = test.id('ph17_front')), 'exterior_more');
select test.eq('the first car still has one cover', (select count(*) from vehicle_photos where vehicle_id = test.id('vehicle:ph17_a') and is_cover), 1::bigint);
select test.eq('an edited outside photo is made again for its new car', test.ph17('photo_move', jsonb_build_object('photo', test.id('ph17_rear'), 'vehicle', test.id('vehicle:ph17_b'))) ->> 'made_again', 'true');
select test.ok('off the site until then, its job on the new car''s listing', (select not ph.is_public and i.vehicle_id = ph.vehicle_id and exists (select 1 from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'process_photo' and j.intake_id = i.id)
  from vehicle_photos ph join listing_intakes i on i.id = ph.intake_id where ph.id = test.id('ph17_rear')));
insert into vehicle_photos (id, vehicle_id, angle, shot_type, original_path, status, sort_order) values (test.id('ph17_new'), test.id('vehicle:ph17_a'), 'dashboard', 'dashboard', 'ph17/6.jpg', 'uploaded', 4);
select test.eq('a photo not processed yet is processed for its new car', test.ph17('photo_move', jsonb_build_object('photo', test.id('ph17_new'), 'vehicle', test.id('vehicle:ph17_b'))) ->> 'made_again', 'true');

-- the connector: a preview changes nothing, the confirm does it; a partner car's photo links name the bucket its file is in
insert into api_keys (user_id, created_by, name, key_hash, prefix, scopes) values (test.id('ph17_admin'), test.id('ph17_admin'), 'ph17', encode(sha256('cc_live_ph17'::bytea), 'hex'), 'cc_live_ph17', array['admin:read', 'admin:write']);
create or replace function test.ph17_api(p_tool text, p jsonb) returns jsonb language sql as $$ select app.api_call(encode(sha256('cc_live_ph17'::bytea), 'hex'), p_tool, p, 'test') $$;
create temp table ph17_pv as select test.ph17_api('photo_hide', jsonb_build_object('photo', test.id('ph17_front'), 'hidden', true)) r;
select test.eq('the preview says what changes', (select r #>> '{result,will_change,on_site,after}' from ph17_pv), 'false');
select test.ok('and changes nothing', (select hidden_at is null from vehicle_photos where id = test.id('ph17_front')));
select test.ok('the confirm is done', (test.ph17_api('photo_hide', jsonb_build_object('photo', test.id('ph17_front'), 'hidden', true, 'confirm', true, 'preview_id', (select r #>> '{result,preview_id}' from ph17_pv))) #>> '{result,done}')::boolean);
select test.ok('the photo is hidden after it', (select hidden_at is not null from vehicle_photos where id = test.id('ph17_front')));
select test.eq('photo_move previews the new car', test.ph17_api('photo_move', jsonb_build_object('photo', test.id('ph17_front'), 'vehicle', test.id('vehicle:ph17_a'))) #>> '{result,will_change,vehicle_id,after}', test.id('vehicle:ph17_a')::text);
select test.eq('a partner photo''s link names vehicle-public, a listing photo''s vehicle-originals',
  (select string_agg(distinct (e #>> '{image,_file,bucket}') || ':' || split_part(e #>> '{image,_file,key}', '/', 1), ' ' order by (e #>> '{image,_file,bucket}') || ':' || split_part(e #>> '{image,_file,key}', '/', 1))
     from jsonb_array_elements(app.comms_listing_files(jsonb_build_object('cars', jsonb_build_array(jsonb_build_object('vehicle_id', test.id('vehicle:ph17_b'))))) #> '{cars,0,images}') e
    where e #>> '{image,_file,key}' like '%/ph17/%'), 'vehicle-originals:vehicles vehicle-public:partners');

-- 7760 (REQ-1388): an old address of a hidden or moved photo leads nowhere (fixtures pg17_)
create or replace function test.pg17(p_car text) returns text language sql as $$
  select 'vehicles/' || test.id('vehicle:' || p_car) || '/a-car-front-' || left(test.id('pg17_p')::text, 8) || '-c0ffee1.jpg' $$;
select test.mk_owner('pg17_olive');
select test.mk_vehicle('pg17_a', 'pg17_olive');
select test.mk_vehicle('pg17_b', 'pg17_olive');
insert into vehicle_photos (id, vehicle_id, angle, shot_type, original_path, processed_path, status, sort_order, plate_status, is_public, background_status)
values (test.id('pg17_p'), test.id('vehicle:pg17_a'), 'front', 'front', 'pg17/1.jpg', 'pg17/1.jpg', 'approved', 0, 'not_visible', true, 'done');
select test.ok('7760: a photo on the page keeps its old addresses', not public.photo_old_gone(test.pg17('pg17_a')));
select test.ph17('photo_hide', jsonb_build_object('photo', test.id('pg17_p'), 'hidden', true));
select test.ok('7760: a hidden photo''s old address leads nowhere', public.photo_old_gone(test.pg17('pg17_a')));
select test.ph17('photo_hide', jsonb_build_object('photo', test.id('pg17_p'), 'hidden', false));
select test.ph17('photo_move', jsonb_build_object('photo', test.id('pg17_p'), 'vehicle', test.id('vehicle:pg17_b')));
select test.ok('7760: a moved photo''s old address does not lead back to the wrong car', public.photo_old_gone(test.pg17('pg17_a')));
select test.ok('7760: under the car it moved to it still works', not public.photo_old_gone(test.pg17('pg17_b')));
select test.ok('7760: the server only', not has_function_privilege('anon', 'public.photo_old_gone(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.photo_old_gone(text)', 'execute'));

-- 7760: the Gemini studio shows one car's waiting views, and reaches the ones past the first page (fixtures gs49_)
select test.mk_user('gs49_admin', 'admin');
select test.mk_owner('gs49_olive');
select test.mk_vehicle('gs49_a', 'gs49_olive');
select test.mk_vehicle('gs49_b', 'gs49_olive');
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, status, sort_order)
select test.id('vehicle:' || c), 'other', 'other', 'gs49/' || c || '.jpg', 'approved', 0 from unnest(array['gs49_a', 'gs49_b']) c;
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, status, sort_order, ai_generated, r48, r45)
select test.id('vehicle:' || c), s, s, 'gs49/' || c || s, 'processing', 1, true, true, jsonb_build_object('waiting', 'no_key')
  from unnest(array['gs49_a', 'gs49_b']) c, unnest(array['front', 'rear']) s;
create or replace function test.gs49(p_car text, p_limit integer, p_offset integer) returns jsonb language sql as $$
  select public.server_studio_list(test.id('gs49_admin'), p_limit, case when p_car is null then null else test.id('vehicle:' || p_car) end, p_offset) $$;
select test.eq('7760: one car''s views only', (select string_agg(distinct e ->> 'vehicle_id', ',') from jsonb_array_elements(test.gs49('gs49_b', 80, 0) -> 'items') e),
  test.id('vehicle:gs49_b')::text);
select test.eq('7760: and how many of them wait', (test.gs49('gs49_b', 1, 0) ->> 'total')::int, 2);
select test.ok('7760: the next page has the next view', test.gs49('gs49_b', 1, 0) #>> '{items,0,photo_id}' <> test.gs49('gs49_b', 1, 1) #>> '{items,0,photo_id}');
select test.ok('7760: the server only', not has_function_privilege('authenticated', 'public.server_studio_list(uuid, integer, uuid, integer)', 'execute'));

-- REQ-1202 (7809): a placeholder model year never reaches photo names or the studio's car facts
update vehicles set year_approximate = true where id = test.id('vehicle:gs19_car');
select test.ok('7809: no placeholder year in photo names', (select app.photo_alt_text(v.id, 'left') !~ ('^' || v.year) and not app.photo_r45_car(v.id) ? 'year' from vehicles v where v.id = test.id('vehicle:gs19_car')));
update vehicles set year_approximate = false where id = test.id('vehicle:gs19_car');
select test.ok('7809: a real year stays', (select app.photo_alt_text(v.id, 'left') like v.year || ' %' and (app.photo_r45_car(v.id) ->> 'year')::int = v.year from vehicles v where v.id = test.id('vehicle:gs19_car')));
update vehicles set year_approximate = true where id = (select vehicle_id from vehicle_photos where processed_path = 'vehicles/pm51/side.jpg');
select test.ok('7813: no placeholder year in the file metadata', app.photo_file_meta('vehicles/pm51/side.jpg') ->> 'year' is null);
update vehicles set year_approximate = false where id = (select vehicle_id from vehicle_photos where processed_path = 'vehicles/pm51/side.jpg');
select test.ok('7813: a real year stays in the file metadata', app.photo_file_meta('vehicles/pm51/side.jpg') ->> 'year' is not null);
select test.ok('7813: file names leave a placeholder year out', (select bool_and(pg_get_functiondef(f) like '%not v.year_approximate then v.year::text%')
  from unnest(array['app.listing_job_context_pre0073(uuid)', 'app.photo_recompose_get(uuid, jsonb)', 'public.cover_name_due(integer)']::regprocedure[]) f));

-- REQ-1440 (7815): a corrected colour reaches the stored words and the files are stamped again
update vehicles set colour = 'White' where id = test.id('vehicle:gs49_a');
update vehicle_photos set alt_text = 'Mercedes-Benz C-Class in white, front left view' where vehicle_id = test.id('vehicle:gs49_a');
insert into photo_meta_done (path) values ('vehicles/' || test.id('vehicle:gs49_a') || '/a.jpg') on conflict do nothing;
update vehicles set colour = 'Black' where id = test.id('vehicle:gs49_a');
select test.ok('7815: alt texts follow the colour', (select bool_and(alt_text = 'Mercedes-Benz C-Class in black, front left view') from vehicle_photos where vehicle_id = test.id('vehicle:gs49_a')));
select test.ok('7815: the files are stamped again', not exists (select 1 from photo_meta_done where path like 'vehicles/' || test.id('vehicle:gs49_a') || '/%'));
select test.ok('7815: waiting studio jobs name the new colour', not exists (select 1 from listing_jobs where vehicle_id = test.id('vehicle:gs49_a') and status = 'queued' and input #> '{r45,car}' is not null and input #>> '{r45,car,colour}' <> 'Black'));
insert into car_copy (vehicle_id, facts, facts_hash, source, copy)
  values (test.id('vehicle:gs49_a'), '{}', 'x', 'template', '{"alt_texts": {"a": "Mercedes-Benz C-Class in black, front left view"}}')
  on conflict (vehicle_id) do update set copy = excluded.copy;
update vehicles set colour = 'Black "gloss" \ 2' where id = test.id('vehicle:gs49_a');
select test.ok('7815: a colour with a quote and a backslash is saved and reaches the page copy', (select copy #>> '{alt_texts,a}' = 'Mercedes-Benz C-Class in black "gloss" \ 2, front left view' from car_copy where vehicle_id = test.id('vehicle:gs49_a')));
