-- 99: migration 6145 (REQ-823): the listing row always carries 'rendered', the number of real photos a car card may show,
-- so a car without a live studio render (5064's fallback) still gets its hover scroll, swipe and dots.
-- Fixtures start with "cpc"; no real names or plates.
select test.suite('99 req823 card photo count (6145)');

select test.mk_owner('cpc_olive');
select test.mk_vehicle('cpc_car', 'cpc_olive');
create or replace function test.cpc_path(p_name text) returns text language sql as $$ select 'vehicles/' || test.id('vehicle:cpc_car') || '/' || p_name $$;

-- three of the car's own outside photos, plates covered (a photo with a plate showing is never public), no studio render
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, is_public, ai_generated, r48, is_cover, sort_order, width, height, plate_status)
select test.id('vehicle:cpc_car'), s, s, test.cpc_path('original/' || s || '.jpg'), test.cpc_path(s || '.jpg'), 'approved', true, false, false, s = 'front_left', n, 1800, 1200, 'covered'
  from unnest(array['front_left', 'rear_left', 'front']) with ordinality u(s, n);

select test.eq('the gallery holds the three real photos', (select jsonb_array_length(app.public_listing_photos(test.id('vehicle:cpc_car'))))::text, '3');
select test.eq('a fallback row without a count gets the gallery count',
  app.photo_row_cover(test.id('vehicle:cpc_car'), jsonb_build_object('cover', jsonb_build_object('path', test.cpc_path('front_left.jpg')))) ->> 'rendered', '3');
select test.eq('a row that has its count keeps it',
  app.photo_row_cover(test.id('vehicle:cpc_car'), jsonb_build_object('cover', jsonb_build_object('path', test.cpc_path('front_left.jpg')), 'rendered', 2)) ->> 'rendered', '2');
select test.eq('a sample cover counts 0',
  app.photo_row_cover(test.id('vehicle:cpc_car'), jsonb_build_object('cover', jsonb_build_object('path', 'samples/x.jpg', 'sample', true))) ->> 'rendered', '0');
select test.ok('a null row stays null', app.photo_row_cover(test.id('vehicle:cpc_car'), null) is null);
select test.throws('a client cannot call it', format('set local role anon; select app.photo_row_cover(%L, %L)', test.id('vehicle:cpc_car'), '{}'));

