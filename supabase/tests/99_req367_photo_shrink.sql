-- 99: migration 5813 (REQ-367): the listing photos' originals shrunk to 2000 px WebP and again after 90 days; the new file
-- replaces the old one on every row that points at it; a photo with a step waiting is left; the second shrink waits for its
-- size; the storage figures warn at 70%. Fixtures start with "w2s"; no real names or plates.
select test.suite('99 req367 photo shrink (5813)');

create temp table w2s_prev as select photo_shrink_old_px as px from app.settings();
update program_settings set photo_shrink_old_px = null where id = (select id from app.settings());
select test.mk_user('w2s_admin', 'admin');
select test.mk_user('w2s_cs', 'va', 'cs');
select test.mk_owner('w2s_olive');
select test.mk_vehicle('w2s_car', 'w2s_olive');
create temp table w2si as select (app.start_listing_intake(test.id('w2s_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:w2s_car'))) ->> 'intake_id')::uuid as i;

create or replace function test.w2s_orig(p_name text) returns text language sql as $$ select 'vehicles/' || test.id('vehicle:w2s_car') || '/original/' || p_name $$;
-- uploaded long ago, so the production batch (4) takes them before any other photo waiting
create temp table w2s as
with a as (insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, width, height, byte_size, mime_type, created_at, plate_status)
  values (test.id('vehicle:w2s_car'), 'front_left', 'front_left', test.w2s_orig('fl.jpg'), 'vehicles/w2s/fl.jpg', 'approved', true, 6000, 4000, 9000000, 'image/jpeg', '2020-01-01', 'not_visible') returning id),
     x as (insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, ai_generated, r48, r48_source, r45, created_at, plate_status)
  values (test.id('vehicle:w2s_car'), 'other', 'studio_extra', test.w2s_orig('fl.jpg'), 'vehicles/w2s/fl-extra.jpg', 'approved', true, true, true, (select id from a),
          jsonb_build_object('sources', jsonb_build_array(test.w2s_orig('fl.jpg'), 'vehicles/w2s/other.jpg')), '2020-01-01', 'not_visible') returning id),
     b as (insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, created_at, plate_status)
  values (test.id('vehicle:w2s_car'), 'rear', 'rear', test.w2s_orig('rear.jpg'), 'vehicles/w2s/rear.jpg', 'approved', true, '2020-01-02', 'not_visible') returning id),
     c as (insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, status, created_at, plate_status)
  values (test.id('vehicle:w2s_car'), 'left', 'left', test.w2s_orig('left.jpg'), 'uploaded', '2020-01-03', 'not_visible') returning id)
select (select id from a) fl, (select id from x) extra, (select id from b) rear, (select id from c) busy;
insert into listing_jobs (intake_id, vehicle_id, vehicle_photo_id, kind, status, max_attempts) values ((select i from w2si), test.id('vehicle:w2s_car'), (select busy from w2s), 'process_photo', 'queued', 3);

create temp table w2sd as select server_photo_shrink_due(4) d;
select test.eq('the batch of 4 starts with the oldest originals: one row a file, 2000 px at quality 82',
  (select string_agg(regexp_replace(e ->> 'path', '^.*/', '') || ':' || (e ->> 'level') || ':' || (e ->> 'px') || ':' || (e ->> 'quality'), ',' order by n)
     from w2sd, jsonb_array_elements(d) with ordinality q(e, n) where e ->> 'path' like '%' || test.id('vehicle:w2s_car') || '%'),
  'fl.jpg:1:2000:82,rear.jpg:1:2000:82');
select test.ok('a photo with a step waiting is left for a later run',
  not exists (select 1 from w2sd, jsonb_array_elements(d) e where e ->> 'photo' = (select busy from w2s)::text));

select test.throws('a file outside the car''s originals is refused', format('select server_photo_shrink_save(%L)',
  jsonb_build_object('photo', (select fl from w2s), 'level', 1, 'path', 'vehicles/other/original/fl.webp')), 'Unknown file');
select test.throws('only a WebP is taken', format('select server_photo_shrink_save(%L)',
  jsonb_build_object('photo', (select fl from w2s), 'level', 1, 'path', test.w2s_orig('fl.png'))), 'Unknown file');
create temp table w2ss as select server_photo_shrink_save(jsonb_build_object('photo', (select fl from w2s), 'level', 1, 'path', test.w2s_orig('fl.webp'),
  'bytes', 400000, 'width', 2000, 'height', 1333)) r;
select test.eq('the new file replaces the old one on both rows that point at it', (select (r ->> 'rows') || '/' || (r ->> 'old') from w2ss), '2/' || test.w2s_orig('fl.jpg'));
select test.eq('the photo says its new size and type', (select original_path || '/' || shrink_level || '/' || width || 'x' || height || '/' || byte_size || '/' || mime_type from vehicle_photos where id = (select fl from w2s)),
  test.w2s_orig('fl.webp') || '/1/2000x1333/400000/image/webp');
select test.eq('the studio extra''s Gemini sources point at the new file', (select r45 -> 'sources' ->> 0 from vehicle_photos where id = (select extra from w2s)), test.w2s_orig('fl.webp'));
select test.eq('the shown file is not touched', (select processed_path from vehicle_photos where id = (select fl from w2s)), 'vehicles/w2s/fl.jpg');
select test.eq('saved twice: nothing more', (server_photo_shrink_save(jsonb_build_object('photo', (select fl from w2s), 'level', 1, 'path', test.w2s_orig('fl.webp'))) ->> 'saved'), 'false');

-- the second shrink after 90 days waits for its size. Read with every other waiting original set aside (rolled back after):
-- the first shrink of every photo comes before any second one
begin;
update vehicle_photos set shrink_level = 2 where vehicle_id <> test.id('vehicle:w2s_car');
select server_photo_shrink_due(20)::text as w2s_due_empty \gset
update program_settings set photo_shrink_old_px = 1400 where id = (select id from app.settings());
select server_photo_shrink_due(20)::text as w2s_due_set \gset
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, status, created_at, plate_status)
values (test.id('vehicle:w2s_car'), 'rear', 'rear', test.w2s_orig('rear.jpg'), 'rejected', '2020-01-02', 'not_visible');
select server_photo_shrink_skip(jsonb_build_object('photo', (select rear from w2s), 'path', test.w2s_orig('stale.jpg')))::text as w2s_skip_stale \gset
select server_photo_shrink_skip(jsonb_build_object('photo', (select rear from w2s), 'path', test.w2s_orig('rear.jpg')))::text as w2s_skip_rows \gset
select server_photo_shrink_due(20)::text as w2s_due_skip \gset
rollback;
select test.eq('a not-found for a path the photo no longer has marks nothing', :'w2s_skip_stale', '0');
select test.eq('a not-found marks every row that points at that file', :'w2s_skip_rows', '2');
select test.eq('an old photo is not shrunk again while the size is empty',
  (select count(*)::text from jsonb_array_elements(:'w2s_due_empty'::jsonb) e where e ->> 'photo' = (select fl from w2s)::text), '0');
select test.ok('and Usage says so', app.photo_shrink_state() ->> 'old_blocked' like 'Photos older than 90 days are not shrunk again%');
select test.eq('with the size set, a photo over 90 days old is shrunk again at it',
  (select (e ->> 'level') || ':' || (e ->> 'px') from jsonb_array_elements(:'w2s_due_set'::jsonb) e where e ->> 'photo' = (select fl from w2s)::text), '2:1400');
select test.eq('an original no longer in storage is not asked for again, by either shrink (it was before)',
  (select count(*) filter (where e ->> 'photo' = (select rear from w2s)::text) || '/' ||
          (select count(*) from jsonb_array_elements(:'w2s_due_skip'::jsonb) f where f ->> 'photo' = (select rear from w2s)::text)
     from jsonb_array_elements(:'w2s_due_set'::jsonb) e), '1/0');

select test.ok('Settings > Usage reads it (Admins only)', public.door(test.id('w2s_admin'), null, 'admin_read', 'photo_shrink', '{}'::jsonb) ? 'waiting');
select test.throws('staff do not', format($$select public.door(%L, null, 'admin_read', 'photo_shrink', '{}'::jsonb)$$, test.id('w2s_cs')));

-- ---------------------------------------------------------------- the 70% warning
select test.eq('the storage figures warn at 70%', (select string_agg(service || ':' || warn_bps, ',' order by service) from usage_services where service in ('supabase_storage', 'r2_storage') and enabled),
  (select string_agg(service || ':7000', ',' order by service) from usage_services where service in ('supabase_storage', 'r2_storage') and enabled));

select test.ok('the new functions are for the server only', not has_function_privilege('authenticated', 'server_photo_shrink_save(jsonb)', 'execute')
  and not has_function_privilege('anon', 'server_photo_shrink_due(integer)', 'execute') and has_function_privilege('service_role', 'server_photo_shrink_due(integer)', 'execute'));

update listing_jobs set status = 'succeeded', finished_at = now() where vehicle_id = test.id('vehicle:w2s_car') and status = 'queued';
update program_settings set photo_shrink_old_px = (select px from w2s_prev) where id = (select id from app.settings());
