-- 99 h65s: the sitemap index reads stored lists, and the distance of a place reads the settings once (5430, REQ-148,
-- REQ-167). Live on Nov 29 after build a2ee8438: /sitemap.xml and the index parts passed the 8 s limit in
-- public.sitemap_families (every Ontario city's app.place_km, 9 ms each). The data is production sized: 80,000 places
-- (one in six in Ontario), 20,000 trims and popular models of the last two years, so the families' cities step runs (the
-- 5321 test had none, and did not see it). Fixtures start with "h65s"; they are removed at the end and the stores refreshed.
select test.suite('99 h65s sitemap index stored lists (5430)');

insert into places (parent_id, kind, region_id, lat, lng, population, slug, name, country)
select (select id from places where slug = 'ontario'), case when g % 10 = 0 then 6 else 5 end,
       (select id from place_regions where code = case g % 6 when 0 then 'CA-ON' when 1 then 'CA-QC' when 2 then 'CA-BC' when 3 then 'CA-AB' when 4 then 'CA-MB' else 'CA-NS' end),
       43 + (g % 100) / 100.0, -79 - (g % 100) / 100.0, 1000 + g, 'h65s-p' || g, 'H65s place ' || g, 'CA'
  from generate_series(1, 80000) g;
insert into vehicle_catalog_makes (slug, name) select 'h65smk' || m, 'H65s make ' || m from generate_series(1, 40) m;
insert into vehicle_catalog_models (make_slug, slug, name, key) select 'h65smk' || m, 'md' || d, 'Model ' || d, 'md' || d from generate_series(1, 40) m, generate_series(1, 25) d;
insert into vehicle_catalog_years (make_slug, model_slug, year, vclass)
select 'h65smk' || m, 'md' || d, extract(year from now())::integer - 10 + y, 'Compact Cars' from generate_series(1, 40) m, generate_series(1, 25) d, generate_series(1, 10) y;
insert into vehicle_catalog_trims (make_slug, model_slug, year, slug, name, rank, source, ord)
select 'h65smk' || m, 'md' || d, extract(year from now())::integer - 10 + y, 't' || t, 'T' || t, t, 'h65s', (select coalesce(max(ord), 0) from vehicle_catalog_trims) + row_number() over (order by m, d, y, t)
  from generate_series(1, 40) m, generate_series(1, 25) d, generate_series(1, 10) y, generate_series(1, 2) t;
insert into vehicle_catalog_popular (make_slug, model_slug) select 'h65smk' || m, 'md' || d from generate_series(1, 10) m, generate_series(1, 5) d;
analyze places; analyze vehicle_catalog_trims; analyze vehicle_catalog_years;
create temp table h65s_tracker as select id, tracker_product_enabled from program_settings;
update program_settings set tracker_product_enabled = true;
select app.vehicle_sitemap_files_refresh(), app.vehicle_sitemap_shape_refresh(), app.place_directory_refresh(), app.place_roots_refresh(), app.sitemap_rows_refresh();

select test.ok('the volume is production sized: over 80,000 places, 10,000 Ontario cities, 20,000 trims, popular models of the last two years',
  (select count(*) from places) > 80000 and (select count(*) from places p where p.kind = 5 and app.place_enabled(p)) > 10000
  and (select count(*) from vehicle_catalog_trims) >= 20000
  and exists (select 1 from vehicle_catalog_popular p join vehicle_catalog_years y using (make_slug, model_slug) where y.year >= extract(year from now())::integer - 2));

-- 1. the distance of a place: the settings once a transaction (it was one settings call per settings column, 9 ms a place)
create temp table h65s_ms (name text, ms numeric, err text);
create function pg_temp.h65s_time(p_name text, p_sql text) returns void language plpgsql as $$
declare t timestamptz := clock_timestamp();
begin
  perform set_config('statement_timeout', '8s', true);
  begin execute p_sql; exception when others then insert into h65s_ms values (p_name, null, sqlerrm); return; end;
  insert into h65s_ms values (p_name, extract(epoch from clock_timestamp() - t) * 1000, null);
end $$;
select pg_temp.h65s_time('place_km x 2000', 'select sum(app.place_km(p)) from (select * from places where slug like ''h65s-p%'' and kind = 5 limit 2000) p');
select test.ok('2,000 place distances take under 1 s (18 s before 5430)', (select ms < 1000 from h65s_ms where name = 'place_km x 2000'),
  (select coalesce(round(ms) || ' ms', err) from h65s_ms where name = 'place_km x 2000'));
select test.eq('the origin is the company''s place, as before',
  app.place_origin(), (select case when s.company_latitude is not null and s.company_longitude is not null
    then jsonb_build_object('lat', s.company_latitude, 'lng', s.company_longitude, 'label', 'our location')
    else jsonb_build_object('lat', 43.6532, 'lng', -79.3832, 'label', 'central Toronto') end from app.settings() s));
create temp table h65s_settings as select id, company_latitude, company_longitude, tracker_product_enabled from program_settings;
create function pg_temp.h65s_origin_follows() returns text language plpgsql as $$
declare a jsonb := app.place_origin();
begin
  update program_settings set company_latitude = 44.1, company_longitude = -79.9;
  return ((app.place_origin() ->> 'lat')::numeric = 44.1 and (app.place_origin() ->> 'lng')::numeric = -79.9 and a <> app.place_origin())::text;
end $$;
select test.eq('a settings change shows in the origin at once, in the same transaction', pg_temp.h65s_origin_follows(), 'true');
update program_settings p set company_latitude = s.company_latitude, company_longitude = s.company_longitude from h65s_settings s where s.id = p.id;

-- 2. the stored lists: what the index reads, the same as the live reads
select app.sitemap_rows_refresh();
select test.ok('the job stores the five lists the index reads',
  (select count(*) from app.sitemap_reads_cache where name in ('sitemap_families', 'tracker_install_places', 'sitemap_languages', 'sitemap_hubs', 'place_sitemap_files')) = 5);
select test.ok('the stored families are the live families, in any order (the cities step ran: rent vs own pages with a city)',
  jsonb_array_length(public.sitemap_read('sitemap_families')) = jsonb_array_length(public.sitemap_families())
  and not exists (select f from jsonb_array_elements(public.sitemap_read('sitemap_families')) f except select f from jsonb_array_elements(public.sitemap_families()) f)
  and exists (select 1 from jsonb_array_elements(public.sitemap_read('sitemap_families')) f where f ->> 'path' ~ '^/rent-vs-own/h65smk[0-9]+/md[0-9]+/[0-9]{4}/'));
select test.ok('the stored tracker install places, languages, hubs and place files are the live ones',
  public.sitemap_read('tracker_install_places') = public.tracker_install_places(200)
  and jsonb_array_length(public.sitemap_read('tracker_install_places')) = 200
  and public.sitemap_read('sitemap_languages') = public.sitemap_languages()
  and public.sitemap_read('sitemap_hubs') = public.sitemap_hubs()
  and public.sitemap_read('place_sitemap_files') = public.place_sitemap_files());
select test.eq('a list never stored answers null (the route falls back)', public.sitemap_read('h65s-none'), null::jsonb);

-- 3. every read the index and its parts make (web/src/features/seo/sitemap.ts siteEntries, sitemapIndex) under the 8 s limit
select pg_temp.h65s_time('sitemap_all_stored', 'select count(*) from public.sitemap_all_stored()');
select pg_temp.h65s_time('sitemap_priority', 'select public.sitemap_priority()');
select pg_temp.h65s_time('stored families', 'select public.sitemap_read(''sitemap_families'')');
select pg_temp.h65s_time('stored tracker places', 'select public.sitemap_read(''tracker_install_places'')');
select pg_temp.h65s_time('stored languages', 'select public.sitemap_read(''sitemap_languages'')');
select pg_temp.h65s_time('stored hubs', 'select public.sitemap_read(''sitemap_hubs'')');
select pg_temp.h65s_time('stored place files', 'select public.sitemap_read(''place_sitemap_files'')');
select pg_temp.h65s_time('vehicle_sitemap_shape', 'select public.vehicle_sitemap_shape()');
select pg_temp.h65s_time('search_scope', 'select public.search_scope()');
select pg_temp.h65s_time('seo_content_epoch', 'select public.seo_content_epoch()');
select pg_temp.h65s_time('hiring_roles_public', 'select public.hiring_roles_public()');
select test.eq('every index read answers under the 8 s limit', (select string_agg(name || ': ' || err, '; ') from h65s_ms where err is not null), null::text);
select test.ok('every stored list reads in under 50 ms', (select bool_and(ms < 50) from h65s_ms where name like 'stored %'),
  (select string_agg(name || ' ' || round(ms, 1) || ' ms', ', ' order by ms desc) from h65s_ms where name like 'stored %'));
select test.ok('every read the index makes takes under 500 ms', (select bool_and(ms < 500) from h65s_ms where name not like 'place_km%'),
  (select string_agg(name || ' ' || round(ms) || ' ms', ', ' order by ms desc) from h65s_ms where name not like 'place_km%'));
select test.ok('the stored lists are for the server only',
  not has_function_privilege('anon', 'public.sitemap_read(text)', 'execute') and not has_function_privilege('authenticated', 'public.sitemap_read(text)', 'execute')
  and has_function_privilege('service_role', 'public.sitemap_read(text)', 'execute'));
select test.ok('the 5430 functions keep pg_temp last on their search path',
  (select bool_and(proconfig @> array['search_path=public, app, pg_temp']) from pg_proc
    where oid in ('app.sitemap_rows_refresh()'::regprocedure, 'public.sitemap_read(text)'::regprocedure, 'app.place_origin()'::regprocedure)));

-- 4. a list that fails to build keeps its last stored value, and the rows are still stored
create temp table h65s_before as select name, v, refreshed_at from app.sitemap_reads_cache;
alter function public.sitemap_hubs() rename to sitemap_hubs_h65s;
create function public.sitemap_hubs() returns jsonb language plpgsql as $$ begin raise exception 'h65s: a list that fails'; end $$;
select app.sitemap_rows_refresh();
drop function public.sitemap_hubs();
alter function public.sitemap_hubs_h65s() rename to sitemap_hubs;
select test.ok('a failed list keeps its last value; the others and the rows are stored again',
  (select c.v = b.v and c.refreshed_at = b.refreshed_at from app.sitemap_reads_cache c join h65s_before b using (name) where name = 'sitemap_hubs')
  and (select c.refreshed_at > b.refreshed_at from app.sitemap_reads_cache c join h65s_before b using (name) where name = 'sitemap_families')
  and app.sitemap_rows_fresh());

-- the fixtures go, and the stores follow
delete from vehicle_catalog_popular where make_slug like 'h65smk%';
delete from vehicle_catalog_trims where source = 'h65s';
delete from vehicle_catalog_years where make_slug like 'h65smk%';
delete from vehicle_catalog_models where make_slug like 'h65smk%';
delete from vehicle_catalog_makes where slug like 'h65smk%';
delete from places where slug like 'h65s-p%';
-- the place ids go back too: other files read place files 1 and 2 (primary key ranges of places)
select setval(pg_get_serial_sequence('places', 'id'), greatest((select max(id) from places), 1));
update program_settings p set tracker_product_enabled = s.tracker_product_enabled from h65s_tracker s where s.id = p.id;
select app.vehicle_sitemap_files_refresh(), app.vehicle_sitemap_shape_refresh(), app.sitemap_priority_refresh(), app.place_directory_refresh(), app.place_roots_refresh(), app.sitemap_rows_refresh();
select test.ok('the stored families follow the fixtures out', not exists (select 1 from jsonb_array_elements(public.sitemap_read('sitemap_families')) f where f ->> 'path' like '%h65s%'));
