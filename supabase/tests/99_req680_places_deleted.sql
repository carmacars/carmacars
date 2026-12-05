-- 99 REQ-680: every place outside Ontario is deleted but the countries and the Canadian provinces (5491). Fixtures start
-- with "r680"; the function is run again on them, as the migration ran it on production.
select test.suite('99 REQ-680 places outside Ontario deleted (5491)');

select test.ok('the migration recorded the delete', exists (select 1 from audit_log where action = 'places_off_market_deleted'));
update place_regions set is_enabled = true where not is_enabled;

insert into places (parent_id, kind, region_id, lat, lng, population, slug, name, country) values
  ((select id from places where slug = 'canada'), 2, (select id from place_regions where code = 'CA-QC'), 52.0, -72.0, null, 'r680-quebec', 'Quebec', 'CA'),
  (null, 5, (select id from place_regions where code = 'CA-QC'), 45.48, -75.70, 291041, 'r680-gatineau-qc', 'Gatineau', 'CA'),
  (null, 6, (select id from place_regions where code = 'CA-BC'), 49.28, -123.12, 5000, 'r680-kitsilano-vancouver-bc', 'Kitsilano', 'CA'),
  ((select id from places where slug = 'united-states'), 2, (select id from place_regions where code = 'US-NY'), 43.0, -75.0, null, 'r680-new-york', 'New York', 'US'),
  (null, 5, (select id from place_regions where code = 'US-NY'), 42.5, -74.9, 300, 'r680-toddsville-ny', 'Toddsville', 'US'),
  (null, 5, (select id from place_regions where code = 'MX-CAM'), 18.6, -91.8, 2000, 'r680-villa-del-mar-cam', 'Villa del Mar', 'MX'),
  (null, 5, (select id from place_regions where code = 'CA-ON'), 43.85, -79.33, 300000, 'r680-markham-on', 'Markham', 'CA');
insert into places_staging (src_id, kind, region_code, country, slug, name) values
  (-68001, 5, 'US-NY', 'US', 'r680-staged-ny', 'Staged NY'), (-68002, 5, 'CA-ON', 'CA', 'r680-staged-on', 'Staged ON');

select test.ok('the delete removes the US state and every place outside Ontario under a province or country', app.places_off_market_delete() >= 4);
select test.eq('kept: the province and the Ontario place',
  (select string_agg(slug, ',' order by slug) from places where slug like 'r680-%'), 'r680-markham-on,r680-quebec');
select test.ok('the countries are kept', (select count(*) from places where kind = 1 and slug in ('canada', 'united-states', 'mexico')) = 3);
select test.eq('the staging rows outside Ontario go', (select string_agg(slug, ',') from places_staging where src_id in (-68001, -68002)), 'r680-staged-on');
select test.eq('each region counts what is left', (select places from place_regions where code = 'US-NY'), 0);
select test.ok('the province page answers', app.public_place_hub('rental', 'car-rental', 'r680-quebec') is not null);
select test.ok('a deleted place answers nothing', app.public_place_hub('rental', 'car-rental', 'r680-gatineau-qc') is null);
select test.eq('a country page says we operate in Ontario only',
  (select string_agg(e ->> 'slug', ',') from jsonb_array_elements(app.public_place_hub('rental', 'car-rental', 'canada') -> 'operating') e), 'ontario');
select test.eq('only service_role runs the delete', has_function_privilege('anon', 'app.places_off_market_delete()', 'execute'), false);

delete from places where slug like 'r680-%';
delete from places_staging where src_id in (-68001, -68002);
update place_regions r set places = (select count(*) from places p where p.region_id = r.id);
