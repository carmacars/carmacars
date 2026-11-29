-- 5430: the sitemap index reads stored lists, and app.place_origin reads the settings once a transaction (REQ-148,
-- REQ-167, Nov 29 04:11: "fix the sitemap timeout"; tests: supabase/tests/99_h65s_sitemap_index_fast.sql). SCHEMA_MARKER 5430.
-- Live after build a2ee8438 (5321, 5390): "canceling statement due to statement timeout" on /sitemap.xml and the index
-- parts (/sitemap-index-4, -324, -342, -428.xml). Every index part builds the site's own entries first
-- (web/src/features/seo/sitemap.ts siteEntries), and that reads public.sitemap_families. Its "cities" step calls
-- app.place_km on every Ontario city (10,667 places on production volume). app.place_km calls app.place_origin, and
-- place_origin read "(select (app.settings()).*)": one app.settings() call for each of the 1,026 settings columns, each
-- a cast of the cached settings text. That is 9 ms a place: sitemap_families passed the 8 s limit, and so did
-- public.tracker_install_places (the families file's install pages), 60 s and more. The 5321 test did not see it: its
-- catalog had no popular model in the last two years, so the cities step never ran.
-- Now:
-- 1. app.place_origin keeps its answer for the transaction (as app.settings does, same key: now() and app.settings_gen,
--    so a settings change in the same transaction shows at once). app.place_km: 9 ms to under 0.1 ms a place.
-- 2. The job that stores the sitemap rows every 10 minutes (app.sitemap_rows_refresh) also stores the lists the index
--    reads: sitemap_families, tracker_install_places(200), sitemap_languages, sitemap_hubs, place_sitemap_files.
--    public.sitemap_read(name) answers one stored list by its key (null before the first store). A list that fails to
--    build keeps its last stored value; the rows' state and ops-watch's sitemap_rows_stale To do are as in 5321.
--    The live families and tracker reads still take seconds (10,667 cities through app.place_enabled and app.place_km),
--    so only the job runs them: the index never does, and the families file answers 503 at once while nothing is stored.
-- A list that changes shows in the sitemaps within 10 minutes, as the rows of 5321 (the CDN keeps a sitemap 6 hours).
-- Re-run safe: create or replace, if not exists, on conflict.

-- 1. the origin, once a transaction (from the live definition of 0095: the same answer)
create or replace function app.place_origin() returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_tag text := now()::text || '|' || coalesce(current_setting('app.settings_gen', true), '') || '|';
  v_c text := current_setting('app.place_origin', true);
  v jsonb;
begin
  if v_c is not null and left(v_c, length(v_tag)) = v_tag then return substr(v_c, length(v_tag) + 1)::jsonb; end if;
  select case when s.company_latitude is not null and s.company_longitude is not null
              then jsonb_build_object('lat', s.company_latitude, 'lng', s.company_longitude, 'label', 'our location')
              else jsonb_build_object('lat', 43.6532, 'lng', -79.3832, 'label', 'central Toronto') end
    into v from app.settings() s;
  perform set_config('app.place_origin', v_tag || v::text, true);
  return v;
end $$;

-- 2. the stored lists, one row a list
create table if not exists app.sitemap_reads_cache (
  name text primary key,
  v jsonb not null,
  refreshed_at timestamptz not null
);
alter table app.sitemap_reads_cache enable row level security;
revoke all on app.sitemap_reads_cache from public, anon, authenticated;

-- the job (from the live definition of 5321): the rows as before, then each list; a list that fails keeps its last value
create or replace function app.sitemap_rows_refresh() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer; r record;
begin
  perform set_config('statement_timeout', '120s', true);
  create temp table if not exists _srs (path text primary key, kind text, lastmod timestamptz, images jsonb) on commit drop;
  truncate pg_temp._srs;
  insert into pg_temp._srs select s.path, s.kind, s.lastmod, s.images from public.sitemap_all() s on conflict (path) do nothing;
  delete from app.sitemap_rows_cache c where not exists (select 1 from pg_temp._srs x where x.path = c.path);
  insert into app.sitemap_rows_cache (path, kind, lastmod, images) select path, kind, lastmod, images from pg_temp._srs
    on conflict (path) do update set kind = excluded.kind, lastmod = excluded.lastmod, images = excluded.images
    where (app.sitemap_rows_cache.kind, app.sitemap_rows_cache.lastmod, app.sitemap_rows_cache.images)
          is distinct from (excluded.kind, excluded.lastmod, excluded.images);
  -- 5430: the lists the sitemap index reads
  for r in select * from (values ('sitemap_families', 'select public.sitemap_families()'),
                                 ('tracker_install_places', 'select public.tracker_install_places(200)'),
                                 ('sitemap_languages', 'select public.sitemap_languages()'),
                                 ('sitemap_hubs', 'select public.sitemap_hubs()'),
                                 ('place_sitemap_files', 'select public.place_sitemap_files()')) x(name, q) loop
    begin
      execute 'insert into app.sitemap_reads_cache (name, v, refreshed_at) select $1, v, now() from (' || r.q || ') x(v) where v is not null
               on conflict (name) do update set v = excluded.v, refreshed_at = excluded.refreshed_at' using r.name;
    exception when query_canceled or others then -- query_canceled: a statement_timeout is not caught by others
      raise warning '5430: the sitemap list % was not stored: %', r.name, sqlerrm;
    end;
  end loop;
  insert into app.sitemap_rows_cache_state (id, refreshed_at) values (true, now())
    on conflict (id) do update set refreshed_at = excluded.refreshed_at;
  select count(*) into n from app.sitemap_rows_cache;
  return n;
end $$;

-- what the sitemap routes read: one stored list by its key, null before the first store (the route then falls back)
create or replace function public.sitemap_read(p_name text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select c.v from app.sitemap_reads_cache c where c.name = p_name
$$;

revoke all on function app.sitemap_rows_refresh(), public.sitemap_read(text) from public, anon, authenticated;
grant execute on function app.sitemap_rows_refresh(), public.sitemap_read(text) to service_role;

-- no refresh here: a full refresh rebuilds about 9.6M rows inside the deploy transaction (5390). The 10-minute job fills the
-- lists within 10 minutes; until then the index lists its files without dates and /sitemap-families.xml answers 503.
