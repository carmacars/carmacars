-- 99 r50h2: the sitemaps answer under the statement timeout on production volume (5321, REQ-148). The data: 80,000 places
-- (one in six in Ontario), 20,000 trims, 75 published cars with 68 photos each. Every sitemap read runs with the live 8 s
-- limit; the sitemap files read the stored rows (no photo built per request), the same rows as sitemap_all. Fixtures
-- start with "h48s"; they are removed at the end and the stores refreshed again.
select test.suite('99 r50h2 sitemap stored rows (5321)');
-- 5491 (REQ-680) switched every region on; the fixtures below put places in other provinces, which production no longer
-- holds, so this suite runs from the Ontario-only state and switches every region on again at its end
update place_regions set is_enabled = (code = 'CA-ON') where is_enabled <> (code = 'CA-ON');

insert into places (parent_id, kind, region_id, lat, lng, population, slug, name, country)
select (select id from places where slug = 'ontario'), case when g % 10 = 0 then 6 else 5 end,
       (select id from place_regions where code = case g % 6 when 0 then 'CA-ON' when 1 then 'CA-QC' when 2 then 'CA-BC' when 3 then 'CA-AB' when 4 then 'CA-MB' else 'CA-NS' end),
       43 + (g % 100) / 100.0, -79 - (g % 100) / 100.0, 1000 + g, 'h48s-p' || g, 'H48s place ' || g, 'CA'
  from generate_series(1, 80000) g;
insert into vehicle_catalog_makes (slug, name) select 'h48smk' || m, 'H48s make ' || m from generate_series(1, 40) m;
insert into vehicle_catalog_models (make_slug, slug, name, key) select 'h48smk' || m, 'md' || d, 'Model ' || d, 'md' || d from generate_series(1, 40) m, generate_series(1, 25) d;
insert into vehicle_catalog_years (make_slug, model_slug, year, vclass) select 'h48smk' || m, 'md' || d, y, 'Compact Cars' from generate_series(1, 40) m, generate_series(1, 25) d, generate_series(2015, 2024) y;
insert into vehicle_catalog_trims (make_slug, model_slug, year, slug, name, rank, source, ord)
select 'h48smk' || m, 'md' || d, y, 't' || t, 'T' || t, t, 'h48s', (select coalesce(max(ord), 0) from vehicle_catalog_trims) + row_number() over (order by m, d, y, t)
  from generate_series(1, 40) m, generate_series(1, 25) d, generate_series(2015, 2024) y, generate_series(1, 2) t;
select app.vehicle_sitemap_files_refresh(), app.vehicle_sitemap_shape_refresh(), app.sitemap_priority_refresh(), app.place_directory_refresh(), app.place_roots_refresh();

-- the stored rows before the cars: a car published after the last refresh is not in them yet
select app.sitemap_rows_refresh();
select test.mk_owner('h48s_own');
insert into vehicles (id, owner_id, year, make, model, trim, colour, plate, class, status, management_mode, onboarding_method, body_type)
select gen_random_uuid(), test.id('owner:h48s_own'), 2015 + g % 10, 'H48smk' || (1 + g % 40), 'Md' || (1 + g % 25), 'T1', 'Grey', 'HSQ' || lpad(g::text, 4, '0'),
       'standard', 'available', 'managed', 'transfer', 'Sedan' from generate_series(1, 75) g;
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at, seats, transmission, body_style)
select v.id, app.listing_slug(v.id), 'x', 'published', now(), 5, 'Automatic', 'Sedan' from vehicles v where v.plate like 'HSQ%';
insert into vehicle_photos (vehicle_id, angle, original_path, processed_path, status, is_public, approved_at, shot_type, background_status, replaced_at)
select v.id, 'other', 'h48s/o/' || v.id || st.code || r, 'h48s/p/' || v.id || '/' || st.code || r || '.webp', 'approved', true, now() - r * interval '1 day', st.code, 'done',
       case when r > 0 then now() end
  from vehicles v cross join listing_shot_types st cross join generate_series(0, 3) r where v.plate like 'HSQ%';
analyze places; analyze vehicle_catalog_trims; analyze vehicle_photos;
select test.ok('the stored rows wait for the job: a car published since the last refresh is not in them yet',
  exists (select 1 from public.sitemap_all() s join vehicle_listings l on '/cars/' || l.slug = s.path join vehicles v on v.id = l.vehicle_id where v.plate like 'HSQ%')
  and not exists (select 1 from public.sitemap_all_stored() s join vehicle_listings l on '/cars/' || l.slug = s.path join vehicles v on v.id = l.vehicle_id where v.plate like 'HSQ%'));
select test.ok('the job stores them', app.sitemap_rows_refresh() >= 75);

-- the same rows as sitemap_all (path, kind, lastmod and the photos), none missing, none extra
create temp table h48s_live as select * from public.sitemap_all();
select test.ok('the stored rows are sitemap_all''s rows, photos included',
  not exists ((select path, kind, lastmod, images::text from h48s_live) except (select path, kind, lastmod, images::text from public.sitemap_all_stored()))
  and not exists ((select path, kind, lastmod, images::text from public.sitemap_all_stored()) except (select path, kind, lastmod, images::text from h48s_live))
  and (select count(*) from h48s_live) = (select count(*) from public.sitemap_all_stored()));
select test.ok('the cars keep their photos in the stored rows', (select bool_and(jsonb_array_length(images) > 0) from public.sitemap_all_stored() s
  join vehicle_listings l on '/cars/' || l.slug = s.path join vehicles v on v.id = l.vehicle_id where v.plate like 'HSQ%'));

-- reading the stored rows builds no photo gallery (counted before and after: the pending counts can hold earlier calls)
set track_functions = 'all';
create function pg_temp.h48s_photo_calls(p_sql text) returns text language plpgsql as $$
declare n0 bigint := coalesce((select calls from pg_stat_xact_user_functions where schemaname = 'app' and funcname = 'public_listing_photos'), 0); n bigint;
begin
  execute p_sql into n;
  return coalesce((select calls from pg_stat_xact_user_functions where schemaname = 'app' and funcname = 'public_listing_photos'), 0) - n0 || '|' || (n > 0);
end $$;
select test.ok('the count works: sitemap_all builds the photos', pg_temp.h48s_photo_calls('select count(*) from public.sitemap_all()') <> '0|true');
select test.eq('a sitemap request builds no photo gallery', pg_temp.h48s_photo_calls('select count(*) from public.sitemap_all_stored()'), '0|true');

-- every read the sitemap routes make (src/features/seo/sitemap.ts), on this volume, under the live 8 s limit
create temp table h48s_ms (name text, ms numeric, err text);
create function pg_temp.h48s_time(p_name text, p_sql text) returns void language plpgsql as $$
declare t timestamptz := clock_timestamp();
begin
  perform set_config('statement_timeout', '8s', true);
  begin execute p_sql; exception when others then insert into h48s_ms values (p_name, null, sqlerrm); return; end;
  insert into h48s_ms values (p_name, extract(epoch from clock_timestamp() - t) * 1000, null);
end $$;
select pg_temp.h48s_time('sitemap_all_stored', 'select count(*) from public.sitemap_all_stored()');
select pg_temp.h48s_time('sitemap_priority', 'select public.sitemap_priority()');
select pg_temp.h48s_time('sitemap_hubs', 'select public.sitemap_hubs()');
select pg_temp.h48s_time('sitemap_families', 'select public.sitemap_families()');
select pg_temp.h48s_time('sitemap_languages', 'select public.sitemap_languages()');
select pg_temp.h48s_time('place_sitemap_files', 'select public.place_sitemap_files()');
select pg_temp.h48s_time('place_sitemap', 'select public.place_sitemap(''rental'', ''car-hire'', 1)');
select pg_temp.h48s_time('vehicle_sitemap_shape', 'select public.vehicle_sitemap_shape()');
select pg_temp.h48s_time('vehicle_tiers', 'select public.vehicle_tiers()');
select pg_temp.h48s_time('vehicle_sitemap_tree', 'select public.vehicle_sitemap_tree(''t-car-hire-'')');
select pg_temp.h48s_time('vehicle_tier_files_count', 'select public.vehicle_tier_files_count()');
select pg_temp.h48s_time('vehicle_tier_sitemap first', 'select public.vehicle_tier_sitemap(1, -1, 600)');
select pg_temp.h48s_time('vehicle_tier_sitemap last', 'select public.vehicle_tier_sitemap(public.vehicle_tier_files_count(), -1, 600)');
select pg_temp.h48s_time('vehicle_sitemap makes', 'select public.vehicle_sitemap(''makes'')');
select pg_temp.h48s_time('vehicle_sitemap years', 'select public.vehicle_sitemap(''h48smk1-years'')');
select pg_temp.h48s_time('seo_content_epoch', 'select public.seo_content_epoch()');
select pg_temp.h48s_time('hiring_roles_public', 'select public.hiring_roles_public()');
select pg_temp.h48s_time('search_scope', 'select public.search_scope()');
select pg_temp.h48s_time('crawler_guard', 'select public.crawler_guard()');
-- REQ-678 (5992): the place files are (model year, Ontario place) pairs now, 10,000 model years here
select test.ok('the volume is production sized: over 80,000 places, 10,000 model years, 15,000 place files, 75 cars with photos',
  (select count(*) from places) > 80000 and (select count(*) from vehicle_catalog_years) >= 10000 and public.vehicle_tier_files_count() > 15000
  and (select count(*) from vehicle_photos ph join vehicles v on v.id = ph.vehicle_id where v.plate like 'HSQ%') > 5000);
select test.eq('every sitemap read answers under the 8 s limit', (select string_agg(name || ': ' || err, '; ') from h48s_ms where err is not null), null::text);
select test.ok('every sitemap read takes under 2 s', (select bool_and(ms < 2000) from h48s_ms),
  (select string_agg(name || ' ' || round(ms) || ' ms', ', ' order by ms desc) from h48s_ms));
select test.ok('the stored rows read in under 300 ms', (select ms < 300 from h48s_ms where name = 'sitemap_all_stored'),
  (select round(ms) || ' ms' from h48s_ms where name = 'sitemap_all_stored'));
select test.ok('the stored rows are for the server only',
  not has_function_privilege('anon', 'public.sitemap_all_stored()', 'execute') and not has_function_privilege('authenticated', 'public.sitemap_all_stored()', 'execute')
  and not has_function_privilege('anon', 'app.sitemap_rows_refresh()', 'execute') and has_function_privilege('service_role', 'public.sitemap_all_stored()', 'execute'));

-- stale stored rows (the job stopped): the files read the live rows, and ops-watch raises one Admin To do until the job runs
update vehicle_listings set status = 'unpublished' where vehicle_id = (select v.id from vehicles v where v.plate = 'HSQ0001');
update app.sitemap_rows_cache_state set refreshed_at = now() - interval '61 minutes';
select test.ok('stale: the stored rows are not fresh', not app.sitemap_rows_fresh());
select test.ok('stale: the files read the live rows (the car unpublished since the last refresh is gone)',
  not exists (select 1 from public.sitemap_all_stored() s join vehicle_listings l on '/cars/' || l.slug = s.path join vehicles v on v.id = l.vehicle_id where v.plate = 'HSQ0001')
  and exists (select 1 from app.sitemap_rows_cache c join vehicle_listings l on '/cars/' || l.slug = c.path join vehicles v on v.id = l.vehicle_id where v.plate = 'HSQ0001')
  and (select count(*) from public.sitemap_all_stored()) = (select count(*) from public.sitemap_all()));
select app.job_ops_watch(now());
select app.job_ops_watch(now());
select test.eq('stale: ops-watch raises one Admin To do', (select count(*) || '|' || min(queue) from tasks where task_type = 'sitemap_rows_stale' and status = 'open'), '1|admin');
select app.sitemap_rows_refresh();
select app.job_ops_watch(now());
select test.ok('fresh again: the stored rows are read and the To do closes by itself', app.sitemap_rows_fresh()
  and not exists (select 1 from tasks where task_type = 'sitemap_rows_stale' and status = 'open')
  and exists (select 1 from tasks where task_type = 'sitemap_rows_stale' and status = 'done'));
delete from app.sitemap_rows_cache_state;
select test.ok('never refreshed: the files read the live rows', (select count(*) from public.sitemap_all_stored()) = (select count(*) from public.sitemap_all()));
select test.ok('the stored-row functions keep pg_temp last on their search path',
  (select bool_and(proconfig @> array['search_path=public, app, pg_temp']) from pg_proc
    where oid in ('app.sitemap_rows_refresh()'::regprocedure, 'public.sitemap_all_stored()'::regprocedure, 'app.vehicle_language_paths()'::regprocedure, 'app.sitemap_rows_fresh(timestamptz)'::regprocedure)));

-- the fixtures go, and the stores follow
delete from vehicle_photos where vehicle_id in (select id from vehicles where plate like 'HSQ%');
delete from vehicle_listings where vehicle_id in (select id from vehicles where plate like 'HSQ%');
delete from vehicles where plate like 'HSQ%';
delete from vehicle_catalog_trims where source = 'h48s';
delete from vehicle_catalog_years where make_slug like 'h48smk%';
delete from vehicle_catalog_models where make_slug like 'h48smk%';
delete from vehicle_catalog_makes where slug like 'h48smk%';
delete from places where slug like 'h48s-p%';
select app.vehicle_sitemap_files_refresh(), app.vehicle_sitemap_shape_refresh(), app.sitemap_priority_refresh(), app.place_directory_refresh(), app.place_roots_refresh(), app.sitemap_rows_refresh();
delete from tasks where task_type = 'sitemap_rows_stale';
select test.ok('the job drops a car that left the site', not exists (select 1 from app.sitemap_rows_cache where path like '/cars/%' and path not in (select path from public.sitemap_all())));

update place_regions set is_enabled = true where not is_enabled;
