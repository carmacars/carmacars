-- 99: REQ-624: a listing partner's key reads prices and availability only; every write call with it is refused.
-- Fixtures "r624"; addresses are example.test.
select test.suite('99 req624 listing partner key is read only');
select test.mk_user('r624_admin', 'admin');
select test.mk_owner('r624_olive');
select test.mk_vehicle('r624_car', 'r624_olive');
insert into vehicle_listings (vehicle_id) values (test.id('vehicle:r624_car')) on conflict (vehicle_id) do nothing;
update vehicle_listings set status = 'published', slug = 'r624-car-' || left(vehicle_id::text, 6), seats = 5 where vehicle_id = test.id('vehicle:r624_car');
update vehicles set vin = '3R624CHANNEL00001' where id = test.id('vehicle:r624_car');
create function pg_temp.adm(p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id('r624_admin'), 'aal2', 'admin_do', p_name, p) $$;
select pg_temp.adm('channel_partner_save', jsonb_build_object('id', test.id('partner:L'), 'name', 'Listing site'));
create temp table r624k as select pg_temp.adm('channel_key_create', jsonb_build_object('partner', test.id('partner:L'))) ->> 'new_key' k;

select test.eq('the key made with no choice has the two read scopes only', (select scopes from channel_keys where partner_id = test.id('partner:L')), array['availability:read', 'rates:read']);
select test.ok('it reads the cars', (select (public.channel_api(k, 'vehicles', '{}') ->> 'ok')::boolean from r624k));
select test.ok('it reads prices and availability', (select (public.channel_api(k, 'availability', jsonb_build_object('pickup_at', now() + interval '10 days', 'return_at', now() + interval '12 days', 'ref', 'r624-car-' || left(test.id('vehicle:r624_car')::text, 6))) ->> 'ok')::boolean from r624k));
select test.eq('it cannot send a booking request', (select public.channel_api(k, 'booking_create', '{}') ->> 'code' from r624k), 'scope');
select test.eq('it cannot cancel a booking', (select public.channel_api(k, 'booking_cancel', '{"booking_number": "CC-1"}') ->> 'code' from r624k), 'scope');
select test.eq('a refused write is HTTP 403', (select (public.channel_api(k, 'booking_create', '{}') ->> 'status')::int from r624k), 403);

-- 99: migration 6142: two reads that every Admin page pays for, with less work and the same answers. app.required_settings
-- (the Admin To do and Overview) reads each of its 14 settings straight from the row; app.listing_basics_missing (once a car
-- on the To do) reads the settings row only for a car with a confirmed blocking duplicate flag. Fixtures start with "dhr_".

select test.mk_user('dhr_admin', 'admin');
select test.mk_owner('dhr_owner');
select test.mk_vehicle('dhr_a', 'dhr_owner');
select test.mk_vehicle('dhr_b', 'dhr_owner');
create temp table dhr_prev as select id, company_legal_name n, company_address a, company_email e, company_phone p, company_latitude lat,
  company_longitude lon, listing_similarity_enabled sim from program_settings where id = (select id from app.settings());

-- ================================================================ 1. required_settings: set, blank, spaces, null, numbers
update program_settings set company_legal_name = ' Acme ', company_address = '   ', company_email = '', company_phone = null,
  company_latitude = 43.65, company_longitude = 0 where id = (select id from dhr_prev);
select test.eq('14 rows, in key order', (select count(*) from app.required_settings()), 14::bigint);
select test.eq('a name with spaces around it is set', (select is_set from app.required_settings() where setting_key = 'company_legal_name'), true);
select test.eq('only spaces is not set', (select is_set from app.required_settings() where setting_key = 'company_address'), false);
select test.eq('empty is not set', (select is_set from app.required_settings() where setting_key = 'company_email'), false);
select test.eq('null is not set', (select is_set from app.required_settings() where setting_key = 'company_phone'), false);
select test.eq('a latitude is set', (select is_set from app.required_settings() where setting_key = 'company_latitude'), true);
select test.eq('a longitude of 0 is set', (select is_set from app.required_settings() where setting_key = 'company_longitude'), true);
select test.eq('label and link kept', (select label || '|' || href from app.required_settings() where setting_key = 'delivery_origin_address'),
  'The delivery origin and pickup address|/admin/settings/airports');

-- ================================================================ 2. listing_basics_missing: the duplicate line follows the flag and the switch
insert into listing_similarity_flags (vehicle_id, other_vehicle_id, kind, blocking, detail, status, decided_by, decided_at)
values (test.id('vehicle:dhr_a'), test.id('vehicle:dhr_b'), 'photo', true, 'dhr', 'confirmed', test.id('dhr_admin'), now());
update program_settings set listing_similarity_enabled = true where id = (select id from dhr_prev);
select test.ok('a confirmed blocking flag with the check on lists the duplicate',
  app.listing_basics_missing(test.id('vehicle:dhr_a')) @> '[{"code": "duplicate"}]'::jsonb);
select test.ok('the other car has no such line', not (app.listing_basics_missing(test.id('vehicle:dhr_b')) @> '[{"code": "duplicate"}]'::jsonb));
update program_settings set listing_similarity_enabled = false where id = (select id from dhr_prev);
select test.ok('the check off: no duplicate line', not (app.listing_basics_missing(test.id('vehicle:dhr_a')) @> '[{"code": "duplicate"}]'::jsonb));
select test.eq('an unknown car: car not found', app.listing_basics_missing(gen_random_uuid()) -> 0 ->> 'code', 'missing');

-- ================================================================ 3. through the door, as the Admin's To do reads them
select test.ok('the Admin To do still answers', app.door(test.id('dhr_admin'), 'aal2', 'ops_read', 'admin_todo', '{}'::jsonb) is not null);

delete from listing_similarity_flags where detail = 'dhr';
update program_settings s set company_legal_name = p.n, company_address = p.a, company_email = p.e, company_phone = p.p,
  company_latitude = p.lat, company_longitude = p.lon, listing_similarity_enabled = p.sim from dhr_prev p where s.id = p.id;

-- 99: migration 6145 (REQ-823): the listing row always carries 'rendered', the number of real photos a car card may show,
-- so a car without a live studio render (5064's fallback) still gets its hover scroll, swipe and dots.
-- Fixtures start with "cpc"; no real names or plates.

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

