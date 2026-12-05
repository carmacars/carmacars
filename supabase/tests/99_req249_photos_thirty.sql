-- 99: migration 5810 (REQ-249, REQ-445): a car takes up to 30 photos and the 31st is refused with a message; the capture
-- says the count and the most; "Approve and publish" holds a car until 10 of its own photos are approved with a cover, then it
-- publishes by itself; the gallery of a car with studio views shows every approved photo (none skipped), less a photo still
-- carrying an old Cloudflare edit. Fixtures start with "w2p"; no real names or plates.
select test.suite('99 req249 photos thirty (5810)');

create temp table w2p_prev as select listing_max_photos as mx, listing_min_photos as mn from app.settings();
update program_settings set listing_max_photos = 30, listing_min_photos = 10 where id = (select id from app.settings());

select test.mk_user('w2p_admin', 'admin');
select test.mk_user('w2p_renter', 'renter');
select test.mk_owner('w2p_olive');
select test.mk_vehicle('w2p_a', 'w2p_olive');   -- 30 photos
select test.mk_vehicle('w2p_b', 'w2p_olive');   -- the publish waits for 10 approved
select test.mk_vehicle('w2p_c', 'w2p_olive');   -- the gallery with studio views

create or replace function test.w2p_intake(p_car text) returns uuid language sql as $$
  select (app.start_listing_intake(test.id('w2p_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:' || p_car))) ->> 'intake_id')::uuid $$;
create or replace function test.w2p_up(p_intake uuid, p_shot text) returns jsonb language sql as $$
  select app.record_listing_upload(test.id('w2p_admin'), p_intake, jsonb_build_object('shot_type', p_shot,
         'original_path', 'vehicles/original/w2p/' || p_shot || '-' || md5(random()::text) || '.jpg', 'width', 3000, 'height', 2000,
         'byte_size', 900000, 'mime_type', 'image/jpeg')) $$;

-- ---------------------------------------------------------------- 1. 30 photos, the 31st refused
create temp table w2pa as select test.w2p_intake('w2p_a') as i;
select test.w2p_up((select i from w2pa), case when g % 3 = 0 then 'exterior_more' else 'other' end) from generate_series(1, 29) g;
select test.eq('the 30th photo is taken and the answer says 30 of 30',
  (select r ->> 'photo_count' || '/' || (r ->> 'max_photos') from (select test.w2p_up((select i from w2pa), 'other') r) x), '30/30');
select test.throws('the 31st photo is refused with a clear message', format('select test.w2p_up(%L, %L)', (select i from w2pa), 'other'),
  '%30 photos, the most a car takes. Remove a photo before you add another.%');
select test.eq('the refused photo left no row', (select count(*)::text from vehicle_photos where vehicle_id = test.id('vehicle:w2p_a')), '30');
select test.eq('the capture says the count and the most (the drop zone shows 30 of 30)',
  (select c ->> 'photo_count' || '/' || (c ->> 'max_photos') from (select app.listing_capture(test.id('w2p_admin'), (select i from w2pa)) c) x), '30/30');
update vehicle_photos set status = 'rejected' where id = (select id from vehicle_photos where vehicle_id = test.id('vehicle:w2p_a') order by sort_order limit 1);
select test.ok('a removed (rejected) photo makes room for one more', (select (test.w2p_up((select i from w2pa), 'other') ->> 'photo_count') = '30'));
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, ai_generated, r48)
values (test.id('vehicle:w2p_a'), 'front_left', 'front_left', 'vehicles/original/w2p/r48.jpg', 'vehicles/w2p/r48.jpg', 'approved', true, true, true);
select test.eq('a studio view is not counted', app.listing_photo_count(test.id('vehicle:w2p_a'))::text, '30');
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, status)
values (test.id('vehicle:w2p_a'), 'other', null, 'vehicles/original/w2p/no-shot.jpg', 'uploaded');
select test.eq('a photo with no shot type is counted', app.listing_photo_count(test.id('vehicle:w2p_a'))::text, '31');
delete from vehicle_photos where original_path = 'vehicles/original/w2p/no-shot.jpg';
update program_settings set listing_max_photos = 31 where id = (select id from app.settings());
select test.ok('the most is a Program setting', (select (test.w2p_up((select i from w2pa), 'other') ->> 'max_photos') = '31'));
update program_settings set listing_max_photos = 30 where id = (select id from app.settings());

-- ---------------------------------------------------------------- 2. published at 10 approved with a cover
create temp table w2pb as select test.w2p_intake('w2p_b') as i;
select test.w2p_up((select i from w2pb), case when g = 1 then 'front_left' else 'other' end) from generate_series(1, 12) g;
-- the worker made 9 of them; three still wait
update vehicle_photos set status = 'processed', processed_path = replace(original_path, 'original/', '')
 where id in (select id from vehicle_photos where vehicle_id = test.id('vehicle:w2p_b') order by sort_order limit 9);
update listing_intakes set state = 'needs_review' where id = (select i from w2pb);
create temp table w2pr as select app.review_listing(test.id('w2p_admin'), (select i from w2pb), true) r;
select test.eq('Approve and publish with 9 approved photos approves and holds the publish',
  (select (r ->> 'publish_waiting') || '/' || (r ->> 'state') from w2pr) || '/' || (select state || '/' || publish_when_ready from listing_intakes where id = (select i from w2pb)),
  'true/approved/approved/true');
select test.eq('it says what is missing', (select r ->> 'message' from w2pr),
  'Approved. It goes on the site by itself once it has 1 more approved photo (9 of 10 photos approved now).');
select test.ok('the car is not on the site yet', not exists (select 1 from vehicle_listings where vehicle_id = test.id('vehicle:w2p_b') and status = 'published'));
-- a watermarked photo does not count
update vehicle_photos set status = 'approved', processed_path = 'vehicles/w2p/b10.jpg', is_public = true, quality_flags = '["watermark"]'::jsonb
 where id = (select id from vehicle_photos where vehicle_id = test.id('vehicle:w2p_b') and processed_path is null order by sort_order limit 1);
select test.ok('a photo with a watermark does not count toward the 10', not exists (select 1 from vehicle_listings where vehicle_id = test.id('vehicle:w2p_b') and status = 'published')
  and (app.listing_photos_ready(test.id('vehicle:w2p_b')) ->> 'approved') = '9');
-- the tenth clean photo
update vehicle_photos set status = 'approved', processed_path = 'vehicles/w2p/b11.jpg', is_public = true
 where id = (select id from vehicle_photos where vehicle_id = test.id('vehicle:w2p_b') and processed_path is null order by sort_order limit 1);
select test.eq('the tenth approved photo with a cover publishes the car by itself',
  (select status from vehicle_listings where vehicle_id = test.id('vehicle:w2p_b')) || '/' || (select state || '/' || publish_when_ready from listing_intakes where id = (select i from w2pb)),
  'published/published/false');
select test.eq('a car with no approved photo of its own is not ready, whatever its studio views',
  app.listing_photos_ready(test.id('vehicle:w2p_a')) ->> 'ready' || '/' || (app.listing_photos_ready(test.id('vehicle:w2p_a')) ->> 'missing'), 'false/10 more approved photos');

-- ---------------------------------------------------------------- 3. the gallery shows every approved photo
create or replace function test.w2p_photo(p_shot text, p_r48 boolean, p_extra jsonb default '{}'::jsonb) returns uuid language sql as $$
  insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, background_status, ai_generated, r48, sort_order, r45,
                              width, height, plate_status, provider, preset_version)
  values (test.id('vehicle:w2p_c'), case when p_shot in ('studio_extra', 'other', 'front_seats', 'wheel') then 'other' else p_shot end, p_shot,
          'vehicles/original/w2p/c-' || p_shot || '-' || md5(random()::text) || '.jpg', 'vehicles/w2p/c-' || p_shot || '-' || md5(random()::text) || '.jpg',
          'approved', true, 'done', p_r48, p_r48, coalesce((p_extra ->> 'sort')::integer, 0),
          case when p_r48 then jsonb_build_object('state', 'done', 'spec', 'r45.1', 'tries', 1, 'gate', jsonb_build_object('pass', true, 'spec', app.photo_r48_spec(), 'reasons', '[]'::jsonb, 'at', now())) end,
          1800, 1200, 'not_visible', coalesce(p_extra ->> 'provider', 'local'), p_extra ->> 'preset')
  returning id $$;
create temp table w2pc as select test.w2p_photo('front_left', true) as studio, test.w2p_photo('front_seats', false, '{"sort": 5}') as seats,
  test.w2p_photo('wheel', false, '{"sort": 6}') as wheel, test.w2p_photo('other', false, '{"sort": 7, "provider": "cloudflare-images", "preset": "studio_v5"}') as cf;
update vehicle_photos set processed_path = original_path where id = (select wheel from w2pc);  -- the original used, as it is
select test.ok('the car has a live studio view', app.photo_has_live_render(test.id('vehicle:w2p_c')));
create temp table w2pg as select app.public_listing_photos(test.id('vehicle:w2p_c')) g;
select test.ok('the inside photo follows the studio views (none skipped)',
  exists (select 1 from w2pg, jsonb_array_elements(g) e where e ->> 'path' = (select processed_path from vehicle_photos where id = (select seats from w2pc))));
select test.ok('a photo used as it is also shows',
  exists (select 1 from w2pg, jsonb_array_elements(g) e where e ->> 'path' = (select processed_path from vehicle_photos where id = (select wheel from w2pc))));
select test.ok('a photo still carrying an old Cloudflare edit is kept off until it is made again (REQ-001)',
  app.photo_cf_edited((select v from vehicle_photos v where id = (select cf from w2pc)))
  and not exists (select 1 from w2pg, jsonb_array_elements(g) e where e ->> 'path' = (select processed_path from vehicle_photos where id = (select cf from w2pc))));
select test.eq('no path twice', (select count(*) - count(distinct e ->> 'path') from w2pg, jsonb_array_elements(g) e)::text, '0');
select test.eq('the studio cut-outs of real photos default to 30 (every outside photo), at most 30',
  (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'listing_photo_r48_extras')
  || '/' || (select pg_get_constraintdef(oid) from pg_constraint where conname = 'program_settings_listing_photo_r48_extras_check'),
  '30/CHECK (((listing_photo_r48_extras >= 0) AND (listing_photo_r48_extras <= 30)))');

-- ---------------------------------------------------------------- 4. who may
select test.ok('the new functions are for the server only',
  not has_function_privilege('authenticated', 'app.listing_photos_ready(uuid)', 'execute') and not has_function_privilege('anon', 'app.listing_photo_count(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app.listing_publish_when_ready(uuid)', 'execute') and has_function_privilege('service_role', 'app.listing_photos_ready(uuid)', 'execute'));

update program_settings set listing_max_photos = (select mx from w2p_prev), listing_min_photos = (select mn from w2p_prev) where id = (select id from app.settings());
