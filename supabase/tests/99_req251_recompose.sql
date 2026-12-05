-- 99: migration 5811 (REQ-251, REQ-445): the light touch-up's values kept with the photo the image model made; a listing photo
-- drawn again on our server (the "Use original colours" switch, a studio car moved by staff): who may, the file checked, the
-- version before kept, the approval unchanged. Fixtures start with "w2r"; no real names or plates.
select test.suite('99 req251 recompose (5811)');

select test.mk_user('w2r_admin', 'admin');
select test.mk_user('w2r_cs', 'va', 'cs');
select test.mk_user('w2r_sales', 'va', 'sales');
select test.mk_user('w2r_renter', 'renter');
select test.mk_owner('w2r_olive');
select test.mk_vehicle('w2r_car', 'w2r_olive');

create temp table w2r as
with s as (insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, ai_generated, r48, width, height, plate_status, showroom, r45)
  values (test.id('vehicle:w2r_car'), 'front_left', 'front_left', 'vehicles/' || test.id('vehicle:w2r_car') || '/original/fl.jpg', 'vehicles/' || test.id('vehicle:w2r_car') || '/fl-r48a.jpg',
          'approved', true, true, true, 1800, 1200, 'covered',
          jsonb_build_object('key', 'vehicles/' || test.id('vehicle:w2r_car') || '/work/fl-r48a-key.png', 'key_plates', '[{"x":0.4,"y":0.6,"w":0.1,"h":0.05}]'::jsonb),
          jsonb_build_object('state', 'done', 'gate', jsonb_build_object('pass', true, 'measures', jsonb_build_object('car', '{"x":0.1,"y":0.3,"w":0.8,"h":0.5}'::jsonb))))
  returning id),
     p as (insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, width, height, plate_status, showroom)
  values (test.id('vehicle:w2r_car'), 'other', 'front_seats', 'vehicles/' || test.id('vehicle:w2r_car') || '/original/seats.jpg', 'vehicles/' || test.id('vehicle:w2r_car') || '/seats-r45.jpg',
          'approved', true, 1800, 1200, 'not_visible', jsonb_build_object('plain', 'vehicles/' || test.id('vehicle:w2r_car') || '/work/seats-r45-plain.jpg'))
  returning id),
     o as (insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, width, height, plate_status)
  values (test.id('vehicle:w2r_car'), 'other', 'trunk', 'vehicles/' || test.id('vehicle:w2r_car') || '/original/trunk.jpg', 'vehicles/' || test.id('vehicle:w2r_car') || '/trunk.jpg',
          'approved', true, 1800, 1200, 'not_visible')
  returning id)
select (select id from s) studio, (select id from p) plain, (select id from o) old;

create or replace function test.w2r_path(p_name text) returns text language sql as $$ select 'vehicles/' || test.id('vehicle:w2r_car') || '/' || p_name $$;

-- ---------------------------------------------------------------- 1. what the route reads
create temp table w2rg as select app.photo_recompose_get(test.id('w2r_cs'), jsonb_build_object('photo', (select studio from w2r))) g;
select test.ok('customer service reads the kept keyed car, its plates and a file name of the car',
  (select g ->> 'key' = test.w2r_path('work/fl-r48a-key.png') and jsonb_array_length(g -> 'key_plates') = 1 and g ->> 'file_base' ~ '^[0-9]{4}-.*-front-left-[0-9a-f]{8}$'
          and g ->> 'enhance_setting' in ('true', 'false') from w2rg), (select g::text from w2rg));
select test.throws('a sales assistant does not edit listing photos', format('select app.photo_recompose_get(%L, %L)', test.id('w2r_sales'), jsonb_build_object('photo', (select studio from w2r))),
  'Fleet, customer service or an Admin edits listing photos');
select test.throws('a renter does not, through the door either',
  format($$select public.door(%L, null, 'ops_read', 'photo_recompose_get', %L)$$, test.id('w2r_renter'), jsonb_build_object('photo', (select studio from w2r))));
select test.ok('the door answers staff', (public.door(test.id('w2r_admin'), null, 'ops_read', 'photo_recompose_get', jsonb_build_object('photo', (select plain from w2r))) ->> 'plain') = test.w2r_path('work/seats-r45-plain.jpg'));

-- ---------------------------------------------------------------- 2. saving a photo drawn again
select test.throws('a file not of this car is refused', format('select app.photo_recompose_save(%L, %L)', test.id('w2r_admin'),
  jsonb_build_object('photo', (select studio from w2r), 'processed_path', 'vehicles/other/x-rcabcdef.jpg')), 'Unknown file');
select test.throws('a file not made by the route is refused', format('select app.photo_recompose_save(%L, %L)', test.id('w2r_admin'),
  jsonb_build_object('photo', (select studio from w2r), 'processed_path', test.w2r_path('fl.jpg'))), 'Unknown file');
select test.throws('a photo with no kept file cannot be drawn again', format('select app.photo_recompose_save(%L, %L)', test.id('w2r_admin'),
  jsonb_build_object('photo', (select old from w2r), 'processed_path', test.w2r_path('trunk-rcabcdef.jpg'))), 'This photo has no kept file to draw it again from');
select test.throws('a photo with no keyed car cannot be moved', format('select app.photo_recompose_save(%L, %L)', test.id('w2r_admin'),
  jsonb_build_object('photo', (select plain from w2r), 'processed_path', test.w2r_path('seats-rcabcdef.jpg'), 'adjust', jsonb_build_object('dx', 0.1, 'dy', 0, 'scale', 1))),
  'Only a studio view or a photo cut out on the studio can be moved');

-- staff move the studio car and switch the touch-up off
select app.photo_recompose_save(test.id('w2r_cs'), jsonb_build_object('photo', (select studio from w2r), 'processed_path', test.w2r_path('2023-car-front-left-rc0a1b2c.jpg'),
  'variants', jsonb_build_array(jsonb_build_object('width', 480, 'path', test.w2r_path('2023-car-front-left-rc0a1b2c-480.jpg'))), 'width', 1800, 'height', 1200,
  'enhance', null, 'enhance_off', true, 'adjust', jsonb_build_object('dx', 0.1, 'dy', 0, 'scale', 0.9),
  'plates', '[{"x":0.45,"y":0.62,"w":0.09,"h":0.045}]'::jsonb, 'car', '{"x":0.2,"y":0.32,"w":0.72,"h":0.45}'::jsonb));
create temp table w2rs as select * from vehicle_photos where id = (select studio from w2r);
select test.eq('the new file, the move and the switch are kept; the approval is unchanged',
  (select processed_path = test.w2r_path('2023-car-front-left-rc0a1b2c.jpg') and showroom -> 'adjust' ->> 'dx' = '0.1' and enhance_off and enhance is null
          and jsonb_array_length(variants) = 1 and status = 'approved' and is_public from w2rs)::text, 'true');
select test.eq('the plates and the car box follow the car', (select (plate_boxes -> 0 ->> 'x') || '/' || (r45 #>> '{gate,measures,car,x}') from w2rs), '0.45/0.2');
select test.eq('the version before is kept with its reason', (select processed_path || '/' || reason from vehicle_photo_versions where photo_id = (select studio from w2r) order by version desc limit 1),
  test.w2r_path('fl-r48a.jpg') || '/recompose');
select test.eq('the keyed car is kept, so it can be moved again', (select showroom ->> 'key' from w2rs), test.w2r_path('work/fl-r48a-key.png'));

-- put back: the move cleared
select app.photo_recompose_save(test.id('w2r_admin'), jsonb_build_object('photo', (select studio from w2r), 'processed_path', test.w2r_path('2023-car-front-left-rc0d1e2f.jpg'),
  'adjust', null, 'enhance', jsonb_build_object('version', 'enhance_v1', 'gamma', 1.02), 'enhance_off', false));
select test.eq('"Put back" clears the move; the touch-up on again keeps its values',
  (select coalesce(showroom ->> 'adjust', 'none') || '/' || (enhance ->> 'version') || '/' || enhance_off from vehicle_photos where id = (select studio from w2r)), 'none/enhance_v1/false');
select test.eq('two versions kept', (select count(*)::text from vehicle_photo_versions where photo_id = (select studio from w2r) and reason = 'recompose'), '2');

-- ---------------------------------------------------------------- 3. the touch-up values from the worker
create temp table w2ri as select (app.start_listing_intake(test.id('w2r_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:w2r_car'))) ->> 'intake_id')::uuid as i;
insert into listing_jobs (intake_id, vehicle_id, vehicle_photo_id, kind, status, input, attempts, max_attempts, locked_at, locked_by, started_at)
values ((select i from w2ri), test.id('vehicle:w2r_car'), (select plain from w2r), 'photo_r45', 'running', '{"r45": {"mode": "edit"}}'::jsonb, 1, 3, now(), 'w2r', now());
select app.worker_listing_result((select id from listing_jobs where vehicle_photo_id = (select plain from w2r) and kind = 'photo_r45' and locked_by = 'w2r'),
  jsonb_build_object('ok', true, 'provider', 'ai', 'output', jsonb_build_object('processed_path', test.w2r_path('seats-r45b.jpg'), 'width', 1800, 'height', 1200,
    'variants', '[]'::jsonb, 'preset_version', 'gemini_r45', 'flags', '[]'::jsonb,
    'showroom', jsonb_build_object('provider', 'ai', 'spec', 'r45.1', 'plain', test.w2r_path('work/seats-r45b-plain.jpg')),
    'enhance', jsonb_build_object('version', 'enhance_v1', 'gamma', 0.98),
    'r45', jsonb_build_object('pass', true, 'spec', 'r45.1', 'plates', '[]'::jsonb, 'view', 'front_seats', 'reasons', '[]'::jsonb))));
select test.eq('a passing image keeps the touch-up values it was given (REQ-251)',
  (select coalesce(processed_path, '') || '/' || coalesce(enhance ->> 'version', 'none') from vehicle_photos where id = (select plain from w2r)),
  test.w2r_path('seats-r45b.jpg') || '/enhance_v1');
select test.eq('and its plain file (before the touch-up), so the switch can draw it again', (select showroom ->> 'plain' from vehicle_photos where id = (select plain from w2r)),
  test.w2r_path('work/seats-r45b-plain.jpg'));

select test.ok('the new functions are for the server only', not has_function_privilege('authenticated', 'app.photo_recompose_save(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'app.photo_recompose_get(uuid, jsonb)', 'execute') and has_function_privilege('service_role', 'app.photo_recompose_save(uuid, jsonb)', 'execute'));
