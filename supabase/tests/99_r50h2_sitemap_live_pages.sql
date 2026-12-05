-- 99 r50h2: the sitemaps list only pages that answer 200 and are indexed (REQ-167, 5321). Every sitemap source the site
-- reads (src/features/seo/sitemap.ts) is generated and each address is checked with the read its page makes: a car, a
-- make, model, year, trim or city page, a landing page, a place page, a guide, an event, an airport, rent vs own, a search
-- term's twin. Fixtures start with "h48l": a town in Quebec (off), a town in Ontario, a 2001 trim (before vpage_min_year),
-- an unpublished car, a landing page switched off.
select test.suite('99 r50h2 sitemaps list live pages only (REQ-167)');
-- 5491 (REQ-680) switched every region on; the fixtures below put places in other provinces, which production no longer
-- holds, so this suite runs from the Ontario-only state and switches every region on again at its end
update place_regions set is_enabled = (code = 'CA-ON') where is_enabled <> (code = 'CA-ON');

-- the checker: null when the page answers 200 and is indexed, else why not
create function pg_temp.h48l_place_ok(p_vertical text, p_term text, p_place text) returns text language sql stable as $$
  select case when p.id is null then 'no such place' when t.slug is null then 'no such term' when t.canonical_slug is not null then 'synonym (301)'
              when not app.place_hub_indexable(p, t, null, 0) then 'place page off'
              when t.vertical = 'rental' and t.slug = 'car-rental' and p.landing_slug is not null then 'answers with the landing page (301)' end
    from (select 1) one
    left join places p on p.slug = p_place and p.kind <> 8
    left join place_terms t on t.vertical = p_vertical and t.slug = p_term
$$;
create function pg_temp.h48l_bad(p text, p_full boolean default false) returns text language plpgsql as $$
declare s text[] := string_to_array(trim(both '/' from p), '/'); n int := cardinality(string_to_array(trim(both '/' from p), '/')); j jsonb; v text;
begin
  if s[1] = 't' and n >= 3 then
    if not exists (select 1 from app.vpage_terms() t where t.slug = s[2]) then return 'no such term tree'; end if;
    return pg_temp.h48l_bad('/cars/' || array_to_string(s[3:], '/'), p_full);
  elsif s[1] = 'cars' and n = 2 then
    j := public.car_page(s[2]);
    if j is not null then return case when j ? 'redirect' then 'car redirects' when not coalesce((j ->> 'indexable')::boolean, true) then 'car noindex' end; end if;
    j := public.vehicle_make_page(s[2]);
    return case when j is null then '404' when not coalesce((j ->> 'indexable')::boolean, false) then 'noindex' end;
  elsif s[1] in ('cars', 'rent-vs-own') and n between 3 and 7 then
    if n > 3 and s[4] !~ '^(19|20)\d\d$' then return 'bad year'; end if;
    if s[1] = 'rent-vs-own' then
      return case when n in (4, 5) and public.rent_vs_own_page(s[2], s[3], s[4]::int, s[5]) is not null then null else '404' end;
    end if;
    j := case n when 3 then public.vehicle_model_page(s[2], s[3]) when 4 then public.vehicle_year_page(s[2], s[3], s[4]::int)
               -- REQ-678 (5992): /cars/make/model/year/place is the year in an Ontario place; deeper addresses redirect
               when 5 then public.vehicle_year_place_page(s[2], s[3], s[4]::int, s[5])
               else '{"redirect": true}'::jsonb end;
    return case when j is null then '404' when j ? 'redirect' then 'redirect' when not coalesce((j ->> 'indexable')::boolean, false) then 'noindex' end;
  elsif s[1] = 'car-rental' and n = 2 and exists (select 1 from seo_pages where slug = s[2]) then
    j := public.seo_page(s[2]);
    return case when j is null then '404' when not coalesce((j ->> 'indexable')::boolean, true) then 'noindex' end;
  elsif s[1] in ('car-rental', 'buy', 'body-shop', 'detailing') and n in (2, 3) then
    v := case s[1] when 'car-rental' then 'rental' when 'buy' then 'sale' when 'body-shop' then 'bodyshop' else 'detailing' end;
    if not p_full then return pg_temp.h48l_place_ok(v, case when n = 2 then 'car-rental' else s[2] end, s[n]); end if;
    j := public.place_hub(v, case when n = 2 then 'car-rental' else s[2] end, s[n]);
    return case when j is null then '404' when j ? 'redirect' then 'redirect' when not coalesce((j ->> 'indexable')::boolean, true) then 'noindex' end;
  elsif s[1] = 'guides' and n = 2 then return case when public.article(s[2]) is null then '404' end;
  elsif s[1] = 'events' and n = 2 then return case when public.seo_event(s[2]) is null then '404' end;
  elsif s[1] = 'airport-car-rental' and n = 2 then
    return case when exists (select 1 from jsonb_array_elements(public.airport_pages()) a where lower(a ->> 'code') = s[2]) then null else '404' end;
  elsif s[1] = 'deals' and n = 2 then   -- REQ-669 (5823): a live promo page
    return case when public.promo_deal(s[2]) is null then '404' end;
  elsif n = 1 and s[1] in ('events', 'airport-car-rental', 'rent-vs-own', 'trackers', 'deals') then return null;   -- fixed pages
  end if;
  return 'no rule for this address';
end $$;

-- the fixtures
insert into places (parent_id, kind, region_id, lat, lng, population, slug, name, country) values
  ((select id from places where slug = 'canada'), 5, (select id from place_regions where code = 'CA-QC'), 45.5, -73.6, 50000, 'h48l-qc-town', 'H48l Quebec Town', 'CA'),
  ((select id from places where slug = 'ontario'), 5, (select id from place_regions where code = 'CA-ON'), 43.7, -79.4, 50000, 'h48l-on-town', 'H48l Ontario Town', 'CA');
insert into vehicle_catalog_makes (slug, name) values ('h48lmk', 'H48l Make');
insert into vehicle_catalog_models (make_slug, slug, name, key) values ('h48lmk', 'md', 'Md', 'md');
insert into vehicle_catalog_years (make_slug, model_slug, year, vclass) values ('h48lmk', 'md', 2001, 'Compact Cars'), ('h48lmk', 'md', 2020, 'Compact Cars');
insert into vehicle_catalog_trims (make_slug, model_slug, year, slug, name, rank, source, ord)
  select 'h48lmk', 'md', y, 'base', 'Base', 1, 'h48l', (select coalesce(max(ord), 0) from vehicle_catalog_trims) + row_number() over (order by y) from (values (2001), (2020)) x(y);
create temp table h48l_car as
  select l.vehicle_id, '/cars/' || l.slug path from vehicle_listings l join vehicles v on v.id = l.vehicle_id
   where l.status = 'published' and not v.is_sample and v.management_mode <> 'turo_only' and l.slug is not null and l.canonical_vehicle_id is null limit 1;
update vehicle_listings set status = 'unpublished' where vehicle_id = (select vehicle_id from h48l_car);
create temp table h48l_landing as select slug, '/car-rental/' || slug path from seo_pages where is_active order by slug limit 1;
update seo_pages set is_active = false where slug = (select slug from h48l_landing);
-- an active landing page with no text yet (its page answers 404: app.public_seo_page needs copy)
insert into seo_pages (slug, kind, name, is_active) values ('h48l-no-copy', 'location', 'H48l No Copy', true);
-- a paused car (5432): its own page answers 200 and is listed; its model is not in the catalog and has no published car, so the model page answers 404 and is not
select test.mk_owner('h48l_pz_o');
select test.mk_vehicle('h48lpz', 'h48l_pz_o');
insert into vehicle_listings (vehicle_id, slug, headline, status, published_at) values (test.id('vehicle:h48lpz'), 'h48l-paused-car', 'Test car h48lpz', 'paused', now());
select app.place_roots_refresh(), app.place_directory_refresh(), app.vehicle_sitemap_files_refresh(), app.vehicle_sitemap_shape_refresh(), app.sitemap_priority_refresh(), app.sitemap_rows_refresh();

-- every sitemap source, generated
create temp table h48l_urls (src text, path text);
insert into h48l_urls select 'rows:' || kind, path from public.sitemap_all_stored();
insert into h48l_urls select 'priority', e ->> 'path' from jsonb_array_elements(public.sitemap_priority()) e;
insert into h48l_urls select 'hubs', e ->> 'path' from jsonb_array_elements(public.sitemap_hubs()) e;
insert into h48l_urls select 'families', e ->> 'path' from jsonb_array_elements(public.sitemap_families()) e;
insert into h48l_urls select 'languages', e ->> 'path' from jsonb_array_elements(public.sitemap_languages() -> 'pages') e;
insert into h48l_urls select 'place:' || (f ->> 'file'), e ->> 'path'
  from jsonb_array_elements(public.place_sitemap_files()) f, jsonb_array_elements(public.place_sitemap(f ->> 'vertical', f ->> 'term', (f ->> 'page')::int)) e;
insert into h48l_urls select 'vehicle:' || c.file, e ->> 'path' from app.vehicle_sitemap_files_cache c, jsonb_array_elements(public.vehicle_sitemap(c.file)) e;
insert into h48l_urls select 'tier:' || f, e ->> 'path' from generate_series(1, least(public.vehicle_tier_files_count(), 3)) f, jsonb_array_elements(public.vehicle_tier_sitemap(f, -1, 4000)) e
 where e ->> 'path' is not null;
select test.ok('every source is generated', (select count(distinct split_part(src, ':', 1)) from h48l_urls) = 8 and (select count(*) from h48l_urls) > 1000,
  (select string_agg(s || ' ' || n, ', ') from (select split_part(src, ':', 1) s, count(*) n from h48l_urls group by 1) x));

-- the owner's cases, one by one
select test.ok('a region that is off: its place is in no sitemap', not exists (select 1 from h48l_urls where path ~ '(^|/)h48l-qc-town(/|$)'));
select test.ok('a region that is on: its place is listed', exists (select 1 from h48l_urls where src like 'place:%' and path ~ '/h48l-on-town$'));
select test.ok('a model year before vpage_min_year is in no sitemap; a year after it is',
  not exists (select 1 from h48l_urls where path like '/cars/h48lmk/md/2001%') and exists (select 1 from h48l_urls where path = '/cars/h48lmk/md/2020'));
select test.ok('a synonym term (it answers 301 to its group) is in no sitemap',
  not exists (select 1 from h48l_urls u join place_terms t on t.canonical_slug is not null
               and (u.path like app.place_hub_path(t.vertical, t.slug, '') || '%' or u.path like '/t/' || t.slug || '/%')));
select test.ok('a paused car is listed, its model page (404: no published car, not in the catalog) is not',
  exists (select 1 from h48l_urls where path = '/cars/h48l-paused-car') and not exists (select 1 from h48l_urls where path = '/cars/mercedes-benz/c-300-h48lpz'));
select test.ok('an unpublished car is in no sitemap', not exists (select 1 from h48l_urls u join h48l_car c on c.path = u.path));
select test.ok('a landing page switched off is in no sitemap', not exists (select 1 from h48l_urls u join h48l_landing l on l.path = u.path));
select test.ok('an active landing page with no text (it answers 404) is in no sitemap', not exists (select 1 from h48l_urls where path ~ '(^|/)h48l-no-copy(/|$)'));

-- and every address against its page's own read (the place pages by the hub's own rule, 25 of them by the full page)
select test.eq('every listed address answers 200 and is indexed',
  (select string_agg(x.path || ' (' || x.src || '): ' || x.bad, '; ') from (
     select u.src, u.path, pg_temp.h48l_bad(u.path) bad from (select distinct on (path) src, path from h48l_urls order by path, src) u) x where x.bad is not null), null::text);
select test.eq('the place pages read in full answer 200 and are indexed',
  (select string_agg(x.path || ': ' || x.bad, '; ') from (
     select u.path, pg_temp.h48l_bad(u.path, true) bad from (select distinct path from h48l_urls where src like 'place:%' order by path limit 25) u) x where x.bad is not null), null::text);
select test.ok('the language versions list no city page of a place the site does not serve (they answered 404)',
  not exists (select 1 from jsonb_array_elements(public.sitemap_languages() -> 'pages') e where e ->> 'path' ~ '^/cars/' and pg_temp.h48l_bad(e ->> 'path') is not null));

-- the fixtures go, and the stores follow
update vehicle_listings set status = 'published' where vehicle_id = (select vehicle_id from h48l_car);
update seo_pages set is_active = true where slug = (select slug from h48l_landing);
delete from vehicle_catalog_trims where source = 'h48l';
delete from vehicle_catalog_years where make_slug = 'h48lmk';
delete from vehicle_catalog_models where make_slug = 'h48lmk';
delete from vehicle_catalog_makes where slug = 'h48lmk';
delete from places where slug like 'h48l-%';
delete from seo_pages where slug = 'h48l-no-copy';
select app.place_roots_refresh(), app.place_directory_refresh(), app.vehicle_sitemap_files_refresh(), app.vehicle_sitemap_shape_refresh(), app.sitemap_priority_refresh(), app.sitemap_rows_refresh();

update place_regions set is_enabled = true where not is_enabled;
