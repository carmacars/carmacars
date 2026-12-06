-- 99 REQ-666, 700, 705, 706 (migration 5700): partner inventory in Sales. Fixtures start with "r666".
--   666  every car says where it comes from (ours, 01 Motors, other partner); the offer screen's cars carry it
--   700  an offer is sent on a partner car whose year is not confirmed; the offer, the request and the agreement leave the year out
--   705  a 01 Motors car asks Sales to check availability until its partner ID is on file
--   706  Sauga City Rentals is on file as a partner
select test.suite('99 req666 partner inventory');
select test.mk_user('r666_admin', 'admin');

create temp table r666 as select null::text as k, null::jsonb as v limit 0;
insert into r666 select 'ours', app.vehicle_add(test.id('r666_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1R666MM0000000001', 'plate', 'R666A1', 'year', 2024,
  'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
select app.partner_fleet_import_0093('{"partner":{"business_name":"R666 Other Rentals","commission_bps":2000,"markup_bps":1000,"notes":"test"},"cars":[{"sheet":"R666 Corolla","make":"Toyota","model":"Corolla","trim":"LE","colour":null,"body":"Sedan","seats":5,"doors":4,"drive":"Front-wheel drive","transmission":"Automatic","class":"economy","year":2025,"included":false,"base":9000,"multi":8000,"long":7000}],"rentals":[]}'::jsonb);

create function pg_temp.o1() returns uuid language sql as $$
  select v.id from vehicles v join partners p on p.id = v.partner_id where lower(p.business_name) = '01 motors' and v.year_approximate and v.plate is null order by v.created_at limit 1 $$;
create function pg_temp.other() returns uuid language sql as $$
  select v.id from vehicles v where v.partner_sheet_name = 'R666 Corolla' $$;

-- 666: where a car comes from
select test.eq('group: our own car', app.vehicle_supply_group(((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid), 'ours');
select test.eq('group: a 01 Motors car', app.vehicle_supply_group(pg_temp.o1()), 'o1_motors');
select test.eq('group: another partner''s car', app.vehicle_supply_group(pg_temp.other()), 'partner');
select test.eq('the offer screen''s cars carry the group',
  (select count(distinct c ->> 'supply_group') from jsonb_array_elements(app.staff_offer_form(test.id('r666_admin'), '{}'::jsonb) -> 'cars') c
    where (c ->> 'id')::uuid in (pg_temp.o1(), pg_temp.other(), ((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid)), 3::bigint);

-- 700: an offer on a car whose year is not confirmed
insert into r666 select 'offer', app.staff_offer_create(test.id('r666_admin'), jsonb_build_object('vehicle_id', pg_temp.o1(),
  'pickup_at', (now() + interval '20 days')::text, 'return_at', (now() + interval '23 days')::text,
  'renter', jsonb_build_object('full_name', 'R666 Renter', 'email', 'r666@example.test', 'mobile', '4165550166', 'date_of_birth', '1990-01-01'),
  'km_per_day', 200, 'sales_choice', 'for_carmacars', 'notify', false));
select test.eq('offer: sent on a 01 Motors car whose year is not confirmed', (select v ->> 'status' from r666 where k = 'offer'), 'offered');
select test.ok('offer: the offer names the car without a year',
  (select o.terms -> 'vehicle' -> 'year' = 'null'::jsonb and o.terms -> 'vehicle' ->> 'make' is not null
     from booking_offers o where o.booking_id = ((select v from r666 where k = 'offer') ->> 'booking_id')::uuid order by o.version desc limit 1));
-- BR-464: the 01 Motors BMW M440i Gran Coupe (no year, plate or VIN) takes an offer, and the offer can be sent again
insert into r666 select 'm440', app.staff_offer_create(test.id('r666_admin'), jsonb_build_object('vehicle_id',
  (select v.id from vehicles v join partners p on p.id = v.partner_id where lower(p.business_name) = '01 motors' and v.partner_sheet_name ilike '%M440%' and v.plate is null order by v.created_at limit 1),
  'pickup_at', (now() + interval '30 days')::text, 'return_at', (now() + interval '33 days')::text,
  'renter', jsonb_build_object('full_name', 'R666 Renter Two', 'email', 'r666b@example.test', 'mobile', '4165550167', 'date_of_birth', '1990-01-01'),
  'km_per_day', 200, 'sales_choice', 'for_carmacars', 'notify', false));
select test.eq('BR-464: the M440i offer is sent', (select v ->> 'status' from r666 where k = 'm440'), 'offered');
select test.ok('agreement: the car JSON leaves the year out', app.agreement_vehicle(pg_temp.o1()) -> 'year' = 'null'::jsonb);
select test.ok('a car with a confirmed year still names it', (select (app.agreement_vehicle(((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid) ->> 'year')::int = 2024));

-- 705: the partner check (the connection's location id is whatever the base files left: set it empty, then restore it)
create temp table r666_loc as select c.id, c.location_id from partner_crm_connections c where c.partner_id = (select partner_id from vehicles where id = pg_temp.o1());
update partner_crm_connections set location_id = null where id in (select id from r666_loc);
select test.eq('check: a 01 Motors car without a partner ID asks Sales to check',
  app.vehicle_partner_check(pg_temp.o1()) ->> 'has_partner_id', 'false');
select test.eq('check: the booking carries it', app.admin_booking_json(((select v from r666 where k = 'offer') ->> 'booking_id')::uuid) -> 'partner_check' ->> 'group', 'o1_motors');
select test.ok('check: our own car needs none', app.vehicle_partner_check(((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid) is null);
update partner_crm_connections set location_id = 'r666-location'
 where partner_id = (select partner_id from vehicles where id = pg_temp.o1());
select test.eq('check: with a partner ID on file the steps stop', app.vehicle_partner_check(pg_temp.o1()) ->> 'has_partner_id', 'true');
update partner_crm_connections c set location_id = l.location_id from r666_loc l where c.id = l.id;

-- 706: Sauga City Rentals
select test.ok('Sauga City Rentals is on file as a partner', exists (select 1 from partners where business_name = 'Sauga City Rentals' and status = 'active'));

-- 706, 737 (5701): the 29 cars of Sauga City's site are Sauga City's own cars (matched only against its own cars on file, never 01 Motors')
create function pg_temp.sauga() returns uuid language sql as $$ select id from partners where business_name = 'Sauga City Rentals' $$;
create function pg_temp.site(p_sheet text) returns uuid language sql as $$ select vehicle_id from partner_site_cars where partner_id = pg_temp.sauga() and sheet = p_sheet $$;
select test.eq('Sauga City: all 29 cars of its site are mapped to a car on file', (select count(*) from partner_site_cars where partner_id = pg_temp.sauga()), 29::bigint);
select test.eq('Sauga City: it had no cars before, so all 29 were added and none matched a car of 01 Motors', (select count(*) from partner_site_cars where partner_id = pg_temp.sauga() and not matched), 29::bigint);
select test.eq('Sauga City: 29 cars of its own', (select count(*) from vehicles where partner_id = pg_temp.sauga()), 29::bigint);
select test.eq('Sauga City: no two site cars are one car on file', (select count(*) - count(distinct vehicle_id) from partner_site_cars), 0::bigint);
select test.eq('Sauga City: a second run adds nothing', (select count(*) from (select app.partner_site_car_add('Sauga City Rentals',
  '{"sheet":"Lamborghini Urus","make":"Lamborghini","model":"Urus","trim":null,"colour":null,"body":"SUV","class":"exotic","year":2024,"year_known":false,"base":170000,"multi":170000,"long":170000}'::jsonb)) x), 1::bigint);
select test.eq('Sauga City: still 29 cars of its own', (select count(*) from vehicles where partner_id = pg_temp.sauga()), 29::bigint);
select test.eq('Sauga City: its Urus is its own car, not the 01 Motors Urus',
  (select p.business_name from partner_site_cars m join vehicles v on v.id = m.vehicle_id join partners p on p.id = v.partner_id where m.partner_id = pg_temp.sauga() and m.sheet = 'Lamborghini Urus'), 'Sauga City Rentals');
select test.eq('Sauga City: the Urus daily rate is its published $1,700 (no markup)',
  (select rc.daily_rate_cents from rate_cards rc where rc.vehicle_id = pg_temp.site('Lamborghini Urus') and rc.effective_to is null order by rc.effective_from desc limit 1), 170000::bigint);
select test.eq('Sauga City: the Urus in grey is another car of its own',
  (select v.colour || ':' || (pg_temp.site('Lamborghini Urus (Grey)') <> pg_temp.site('Lamborghini Urus'))::text from vehicles v where v.id = pg_temp.site('Lamborghini Urus (Grey)')), 'Grey:true');
select test.eq('Sauga City: the BMW X4 is a 2022 with a confirmed year',
  (select v.year::text || '/' || v.year_approximate::text from vehicles v where v.id = pg_temp.site('BMW X4')), '2022/false');
select test.eq('Sauga City: the Audi R8 is its own car',
  (select p.business_name from vehicles v join partners p on p.id = v.partner_id where v.id = pg_temp.site('Audi R8')), 'Sauga City Rentals');
select test.eq('Sauga City: the Z06 daily rate is its published $600 (no markup)',
  (select rc.daily_rate_cents from rate_cards rc where rc.vehicle_id = pg_temp.site('Chevrolet Corvette Z06') and rc.effective_to is null order by rc.effective_from desc limit 1), 60000::bigint);
-- 737: a vehicle with no daily price on its site is "price on request", never on the public site
select test.eq('price on request: the sprinter, the Suburban, the S63 and the Maybach', (select count(*) from vehicles where price_on_request), 4::bigint);
select test.eq('price on request: none is on the public site', (select count(*) from vehicles v join vehicle_listings l on l.vehicle_id = v.id where v.price_on_request and l.status = 'published'), 0::bigint);
select test.eq('price on request: Sales sees the flag and the Maybach''s hourly price',
  (select string_agg((c ->> 'price_on_request') || ':' || coalesce(c ->> 'price_note', ''), ';')
     from jsonb_array_elements(app.staff_offer_form(test.id('r666_admin'), '{}'::jsonb) -> 'cars') c
    where (c ->> 'id')::uuid = pg_temp.site('maybach')), 'true:$300 an hour (chauffeur).');
select test.eq('price on request: our own cars are not flagged',
  (select count(*) from jsonb_array_elements(app.staff_offer_form(test.id('r666_admin'), '{}'::jsonb) -> 'cars') c where (c ->> 'price_on_request')::boolean and (c ->> 'supply_group') = 'ours'), 0::bigint);
select test.eq('Sauga City: its cars are in the Other partners group', app.vehicle_supply_group(pg_temp.site('Audi R8')), 'partner');

-- 737 (5702): partner websites, cars and photos
update partners set site_synced_at = null where business_name in ('01 Motors', 'Sauga City Rentals');   -- whatever the base files left
select test.eq('sites: 01 Motors reads its Shopify store, Sauga City lists photos',
  (select string_agg(business_name || ':' || site_kind, ',' order by business_name) from partners where business_name in ('01 Motors', 'Sauga City Rentals')),
  '01 Motors:shopify,Sauga City Rentals:static');
select test.ok('sites: both are due until read', (select count(*) from jsonb_array_elements(public.server_partner_sites_due()) e where e ->> 'name' in ('01 Motors', 'Sauga City Rentals')) = 2);
select test.ok('jobs due: the CRM job runs while a site is due', (app.server_jobs_due() ->> 'crm')::boolean);

-- a car from the site: added once with its rates, source and approximate year
create temp table r666_site as select public.server_partner_site_add(jsonb_build_object('partner', (select id from partners where business_name = '01 Motors'),
  'cars', jsonb_build_array(jsonb_build_object('sheet', 'R666 Site Coupe', 'make', 'Dodge', 'model', 'Challenger', 'trim', null, 'colour', null, 'body', 'Coupe', 'seats', null,
    'doors', null, 'drive', null, 'transmission', null, 'class', 'premium', 'year', 2025, 'included', false, 'base', 18000, 'multi', 18000, 'long', 18000)))) j;
select test.eq('site car: added and returned', (select j -> 0 ->> 'sheet' from r666_site), 'R666 Site Coupe');
select test.eq('site car: its price and flags', (select format('%s/%s/%s', r.base_cents, v.year_approximate, r.source like '%5702%')
  from vehicles v join partner_rates r on r.vehicle_id = v.id where v.partner_sheet_name = 'R666 Site Coupe'), '18000/t/t');
select public.server_partner_site_add(jsonb_build_object('partner', (select id from partners where business_name = '01 Motors'),
  'cars', jsonb_build_array(jsonb_build_object('sheet', 'R666 Site Coupe', 'make', 'Dodge', 'model', 'Challenger', 'class', 'premium', 'year', 2025, 'base', 18000, 'multi', 18000, 'long', 18000))));
select test.eq('site car: a second run adds nothing', (select count(*) from vehicles where partner_sheet_name = 'R666 Site Coupe'), 1::bigint);
select test.throws('site add: only a partner with a site', format('select public.server_partner_site_add(%L::jsonb)', jsonb_build_object('partner', (select id from partners where business_name = 'R666 Other Rentals'), 'cars', '[]'::jsonb)), 'Not a partner with a website');

-- the photos still to copy: the staff-listed addresses of Sauga City, then the site's own
select test.eq('photo todo: the site''s 29 cars, 217 listed photos, at most 8 a car', (select sum(jsonb_array_length(e -> 'urls')) from jsonb_array_elements(public.server_partner_photo_todo('[]'::jsonb)) e
  join partner_site_cars m on m.vehicle_id = (e ->> 'vehicle_id')::uuid where m.partner_id = pg_temp.sauga()), 190::bigint);
select public.server_partner_crm_photo(jsonb_build_object('vehicle_id', v.id, 'url', s.url, 'path', 'partners/r666/' || md5(s.url) || '.jpg', 'mime', 'image/jpeg', 'bytes', 1000))
  from partner_photo_sources s join vehicles v on v.id = s.vehicle_id where v.id = pg_temp.site('GLE 63') limit 1;
-- 737 (5703): a partner car's photo is marked plate not_visible as it is stored, so it shows at once
select test.eq('copied photo: plate not visible and public',
  (select ph.plate_status || ':' || ph.is_public from vehicle_photos ph join partner_crm_photos x on x.photo_id = ph.id where x.vehicle_id = pg_temp.site('GLE 63') limit 1), 'not_visible:true');
insert into vehicle_photos (vehicle_id, angle, shot_type, original_path, processed_path, status, sort_order, is_cover, alt_text, mime_type, variants, background_status, is_public, approved_at)
values (pg_temp.site('GLE 63'), 'other', 'other', 'staff/r666.jpg', 'staff/r666.jpg', 'approved', 99, false, 'r666', 'image/jpeg', '[]'::jsonb, 'done', true, now());
select test.eq('partner photo: a photo added to a partner car by staff has no plate check either (the owner)',
  (select plate_status from vehicle_photos where original_path = 'staff/r666.jpg'), 'not_visible');
select test.eq('partner photo: our own cars keep the plate check',
  (select count(*) from vehicle_photos ph join vehicles v on v.id = ph.vehicle_id where v.supply_type <> 'partner' and ph.plate_status = 'not_visible' and ph.original_path = 'staff/r666.jpg'), 0::bigint);
delete from vehicle_photos where original_path = 'staff/r666.jpg';   -- a car with a photo of its own leaves the copy list: put it back as it was
select test.eq('photo todo: a copied address is not asked for again', (select count(*) from jsonb_array_elements(public.server_partner_photo_todo('[]'::jsonb)) e
  join partner_site_cars m on m.vehicle_id = (e ->> 'vehicle_id')::uuid where m.partner_id = pg_temp.sauga()), 29::bigint);
select test.eq('photo todo: the site''s addresses for a car, in order, at most 8',
  (select jsonb_array_length(e -> 'urls') from jsonb_array_elements(public.server_partner_photo_todo(jsonb_build_array(jsonb_build_object('vehicle_id',
     (select id from vehicles where partner_sheet_name = 'R666 Site Coupe'), 'urls', (select jsonb_agg('https://cdn.example.test/p' || n || '.jpg') from generate_series(1, 12) n))))) e
    where (e ->> 'vehicle_id')::uuid = (select id from vehicles where partner_sheet_name = 'R666 Site Coupe')), 8);
select test.ok('photo todo: only partner cars', (select count(*) from jsonb_array_elements(public.server_partner_photo_todo(jsonb_build_array(jsonb_build_object('vehicle_id',
     ((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid, 'urls', jsonb_build_array('https://cdn.example.test/ours.jpg'))))) e
    where (e ->> 'vehicle_id')::uuid = ((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid) = 0);
select public.server_partner_site_done((select id from partners where business_name = 'Sauga City Rentals'));
select test.ok('site done: it is not due again for a day', (select count(*) from jsonb_array_elements(public.server_partner_sites_due()) e where e ->> 'name' = 'Sauga City Rentals') = 0);
