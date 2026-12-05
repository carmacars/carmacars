-- 99: migration 5814 (REQ-108): the every-page photo check lists the published pages and cars with no real or approved photo,
-- the model pages with no licensed photo and the kinds of place and service page with no generic photo. Fixtures start with
-- "w2c"; no real names or plates.
select test.suite('99 req108 photo check (5814)');

select test.mk_user('w2c_admin', 'admin');
select test.mk_user('w2c_cs', 'va', 'cs');
select test.mk_owner('w2c_olive');
select test.mk_vehicle('w2c_real', 'w2c_olive');   -- its own approved photos
select test.mk_vehicle('w2c_bare', 'w2c_olive');   -- published with no photo of its own

create or replace function test.w2c_publish(p_car text) returns jsonb language sql as $$
  select app.start_listing_intake(test.id('w2c_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:' || p_car)));
  select app.publish_listing(test.id('vehicle:' || p_car), test.id('w2c_admin')) $$;
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, is_cover, width, height, plate_status, sort_order)
select test.id('vehicle:w2c_real'), s, s, 'vehicles/original/w2c/' || s || '.jpg', 'vehicles/w2c/' || s || '.jpg', 'approved', true, s = 'front_left', 1800, 1200, 'not_visible', n
  from unnest(array['front_left', 'front', 'left', 'rear', 'right', 'rear_left', 'front_right', 'rear_right', 'front_seats', 'rear_seats', 'dashboard', 'trunk']) with ordinality u(s, n);
select test.w2c_publish('w2c_real');
select test.w2c_publish('w2c_bare');
select test.eq('both cars are published', (select string_agg(status, ',') from vehicle_listings where vehicle_id in (test.id('vehicle:w2c_real'), test.id('vehicle:w2c_bare'))), 'published,published');

create temp table w2cc as select public.door(test.id('w2c_admin'), null, 'admin_read', 'photo_pages', '{}'::jsonb) c;
select test.ok('a car with no photo of its own is listed, as sample photos or the built-in picture',
  exists (select 1 from w2cc, jsonb_array_elements(c -> 'cars_list') e where e ->> 'vehicle_id' = test.id('vehicle:w2c_bare')::text and e ->> 'state' in ('sample', 'none')));
select test.ok('a car with its own approved photos is not', not exists (select 1 from w2cc, jsonb_array_elements(c -> 'cars_list') e where e ->> 'vehicle_id' = test.id('vehicle:w2c_real')::text));
select test.ok('the counts agree with the list', (select (c ->> 'cars_without')::integer + (c ->> 'cars_sample')::integer = jsonb_array_length(c -> 'cars_list') from w2cc));
select test.ok('the pages of the sitemaps are counted, those with no image listed',
  (select (c ->> 'pages')::integer = (select count(*) from app.sitemap_rows_cache) and (c ->> 'pages_without')::integer = (select count(*) from app.sitemap_rows_cache r
      where not coalesce(jsonb_typeof(r.images) = 'array' and jsonb_array_length(r.images) > 0, false)) from w2cc));
select test.ok('the model pages and the kinds of place and service page are checked',
  (select (c ->> 'models')::integer >= 0 and (c ->> 'models_without')::integer <= (c ->> 'models')::integer and jsonb_typeof(c -> 'slots_without') = 'array' from w2cc));
select test.throws('staff do not read it', format($$select public.door(%L, null, 'admin_read', 'photo_pages', '{}'::jsonb)$$, test.id('w2c_cs')));
select test.ok('for the server only', not has_function_privilege('authenticated', 'app.photo_page_check()', 'execute') and has_function_privilege('service_role', 'app.photo_page_check()', 'execute'));
