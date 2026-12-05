-- REQ-678 (migration 5853): the vehicle pages are the matrix service x model year (2005 and newer) x make x model x Ontario
-- place. Trim pages are deleted (their address answers 301 with the year page), no page below 2005 exists, the place files
-- of the sitemaps list (model year, Ontario place) pairs, and the page's own data (our cars, tires, oil changes, trips, events
-- nearby, add-ons, payments) comes from public.vehicle_page_extras.

-- ---------------------------------------------------------------- no page below 2005
select test.throws('the first model year cannot be set below 2005', $$update program_settings set vpage_min_year = 2004 where id = (app.settings()).id$$, 'program_settings_vpage_min_year_check');
insert into vehicle_catalog_years (make_slug, model_slug, year, vclass, powertrains) values ('volkswagen', 'jetta', 2004, 'Compact Cars', 1);
select test.ok('a 2004 model year has no page, alone or in a place', public.vehicle_year_page('volkswagen', 'jetta', 2004) is null
  and public.vehicle_year_place_page('volkswagen', 'jetta', 2004, (select slug from app.vpage_matrix_places(1, app.vpage_place_max()) limit 1)) is null);
select test.ok('no address below 2005 in the level sitemaps or the place files', not exists (select 1 from app.vpage_all() where path ~ '/(19[0-9]{2}|200[0-4])(/|$)')
  and not exists (select 1 from app.vpage_year_indexed(0, 1000000) where year < 2005));

-- ---------------------------------------------------------------- trim pages are deleted
select test.eq('a trim address answers with its year page (the route sends 301)', public.vehicle_year_place_page('volkswagen', 'jetta', 2020, 'sportline') ->> 'redirect', '/cars/volkswagen/jetta/2020');
select test.ok('an unknown slug below a year is no page', public.vehicle_year_place_page('volkswagen', 'jetta', 2020, 'no-such-place-or-trim') is null);
select test.ok('no trim page in any sitemap', not exists (select 1 from app.vpage_all() where level = 'trim') and not exists (select 1 from app.vehicle_sitemap_files() where file like '%-trims%'));

-- ---------------------------------------------------------------- the year in an Ontario place
create temp table w8_place as select slug from app.vpage_matrix_places(1, app.vpage_place_max()) p
  where (select kind from places where id = p.ord) in (5, 6) limit 1;
select test.ok('an Ontario city or neighbourhood to test with', (select count(*) from w8_place) = 1);
select test.ok('the year in an Ontario place: its address, its place in Ontario, self-canonical, the year page under it',
  (select public.vehicle_year_place_page('volkswagen', 'jetta', 2020, slug) ->> 'path' = '/cars/volkswagen/jetta/2020/' || slug
      and public.vehicle_year_place_page('volkswagen', 'jetta', 2020, slug) ->> 'level' = 'year_place'
      and public.vehicle_year_place_page('volkswagen', 'jetta', 2020, slug) -> 'city' ->> 'region' = 'CA-ON'
      and public.vehicle_year_place_page('volkswagen', 'jetta', 2020, slug) ->> 'canonical' = '/cars/volkswagen/jetta/2020/' || slug
      and public.vehicle_year_place_page('volkswagen', 'jetta', 2020, slug) ->> 'year_path' = '/cars/volkswagen/jetta/2020'
      and (public.vehicle_year_place_page('volkswagen', 'jetta', 2020, slug) -> 'city' ->> 'lat') is not null from w8_place));

update place_regions set is_enabled = true where code = 'CA-QC';
insert into places (parent_id, kind, region_id, flags, lat, lng, population, slug, name, country)
values (null, 5, (select id from place_regions where code = 'CA-QC'), 0, 45.50, -73.57, 1000, 'w8-qc-town', 'W8 Quebec Town', 'CA');
select test.ok('a place outside Ontario has no vehicle page and is in no place file, even with its region on',
  public.vehicle_year_place_page('volkswagen', 'jetta', 2020, 'w8-qc-town') is null
  and not exists (select 1 from app.vpage_matrix_places(1, app.vpage_place_max()) where slug = 'w8-qc-town'));

-- ---------------------------------------------------------------- the place files: (model year, Ontario place)
create function pg_temp.w8_all_tiers() returns table (f integer, path text) language plpgsql as $f$
declare a bigint; k integer; r record;
begin
  for i in 1 .. public.vehicle_tier_files_count() loop
    a := -1;
    loop
      k := 0;
      for r in select * from app.vehicle_tier_sitemap(i, a, 4000) loop
        k := k + 1; a := greatest(a, r.g);
        if r.path is not null then f := i; path := r.path; return next; end if;
      end loop;
      exit when k = 0;
    end loop;
  end loop;
end $f$;
create temp table w8_tiers as select * from pg_temp.w8_all_tiers();
select test.ok('the place files list the year in each Ontario place', exists (select 1 from w8_tiers, w8_place where path = '/cars/volkswagen/jetta/2020/' || w8_place.slug)
  and not exists (select 1 from w8_tiers where path like '%/w8-qc-town'));
select test.ok('no trim or colour address in the place files', not exists (select 1 from w8_tiers where path ~ '/colour/' or path like '/cars/volkswagen/jetta/2020/sportline%'));

-- ---------------------------------------------------------------- our own data for the sections
select test.mk_owner('w8_own');
select test.mk_vehicle('w8car', 'w8_own');
update vehicles set make = 'Volkswagen', model = 'Jetta', year = 2020, trim = 'Comfortline', colour = 'Grey', fuel_tank_litres = 50, body_type = 'Sedan' where id = test.id('vehicle:w8car');
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at, seats, transmission, body_style)
values (test.id('vehicle:w8car'), app.listing_slug(test.id('vehicle:w8car')), 'x', 'published', now(), 5, 'Automatic', 'Sedan');
insert into vehicle_tire_sets (vehicle_id, season, size, brand, on_car) values (test.id('vehicle:w8car'), 'all_season', '205/55R16', 'Example', true);
insert into vehicle_service_records (id, vehicle_id, done_on, cost_cents, payer, billing_status) values
  (test.id('svc:w8oil'), test.id('vehicle:w8car'), current_date - 30, 9000, 'company', 'no_charge'),
  (test.id('svc:w8tires'), test.id('vehicle:w8car'), current_date - 20, 80000, 'company', 'no_charge');
insert into vehicle_service_record_items (record_id, item_code) values (test.id('svc:w8oil'), 'oil_filter'), (test.id('svc:w8tires'), 'tires');
select test.mk_renter('w8_rita');
select test.mk_booking('W8-1', 'w8car', 'w8_rita', '2026-09-01 10:00', '2026-09-03 10:00', 'closed');
select test.mk_booking('W8-2', 'w8car', 'w8_rita', '2026-09-10 10:00', '2026-09-17 10:00', 'closed');
select test.mk_booking('W8-3', 'w8car', 'w8_rita', '2026-09-20 10:00', '2026-10-20 10:00', 'returned');
update bookings set odometer_out_km = 10000, odometer_in_km = 10600 where booking_number = 'W8-2';

create temp table w8_x as select public.vehicle_page_extras('volkswagen', 'jetta', 2020, (select slug from w8_place)) x;
select test.ok('our cars of the model: count, colours, seats, the tank of the year''s car', (select (x -> 'fleet' ->> 'cars')::integer >= 1 and x -> 'fleet' -> 'colours' ? 'Grey'
  and (x -> 'fleet' ->> 'seats')::integer >= 5 and (x -> 'fleet' ->> 'tank_l')::numeric = 50 from w8_x));
select test.ok('our tires and what a set cost us', (select x -> 'tires' -> 'sets' -> 0 ->> 'size' = '205/55R16' and (x -> 'tires' -> 'cost' ->> 'avg_cents')::integer = 80000 from w8_x));
select test.ok('oil: our schedule and what a change cost us', (select (x -> 'oil' ->> 'interval_km')::integer = 8000 and (x -> 'oil' -> 'cost' ->> 'avg_cents')::integer = 9000 from w8_x));
select test.ok('our trips: count, length bands, km a day, none claimed', (select (x -> 'trips' ->> 'n')::integer = 3 and (x -> 'trips' ->> 'short')::integer = 1
  and (x -> 'trips' ->> 'week')::integer = 1 and (x -> 'trips' ->> 'month')::integer = 1 and (x -> 'trips' ->> 'avg_km_day')::integer = 86 and (x -> 'trips' ->> 'no_claim')::integer = 3 from w8_x));
select test.ok('the add-ons we offer every car and the payments we take', (select jsonb_array_length(x -> 'addons') = (select count(*) from addons where active and coalesce(cardinality(vehicle_ids), 0) = 0 and price_cents is not null)
  and x -> 'payments' ->> 'card_types' = (app.settings()).card_types_accepted from w8_x));
select test.ok('events within 30 km of the place, each with its source', (select coalesce(bool_and(e ? 'source_url' and (e ->> 'km')::numeric <= 30), true) from w8_x, jsonb_array_elements(x -> 'events') e));
select test.ok('no car, plate or renter in the extras', (select x::text !~* 'plate|renter|vin|w8_rita' from w8_x));
select test.throws('the extras are the server''s read only', $$set local role anon; select public.vehicle_page_extras('volkswagen', 'jetta', 2020, null)$$, 'permission denied');

-- clean up what would change other pages (no 99_ file leaves data another depends on)
delete from vehicle_service_records where vehicle_id = test.id('vehicle:w8car');
delete from vehicle_tire_sets where vehicle_id = test.id('vehicle:w8car');
update vehicle_listings set status = 'unpublished' where vehicle_id = test.id('vehicle:w8car');
delete from places where slug = 'w8-qc-town';
update place_regions set is_enabled = false where code = 'CA-QC';
delete from vehicle_catalog_years where make_slug = 'volkswagen' and model_slug = 'jetta' and year = 2004;
