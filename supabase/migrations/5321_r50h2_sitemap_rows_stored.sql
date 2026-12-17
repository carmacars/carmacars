-- 5321: the sitemaps read stored rows (REQ-148, Nov 28; tests: supabase/tests/99_r50h2_sitemap_stored.sql). SCHEMA_MARKER 5321.
-- Live after 5290 (build 6f0fed88): "GET sitemap /sitemap: timeout: canceling statement due to statement timeout", 14 times
-- from 00:12 to 00:41 UTC Nov 29, right after the deploy (every Worker starts with no kept copy). Every sitemap file except
-- the vehicle and place files (the index, each index part, each priority part, pages, cars, landing, guides, hubs,
-- families, languages) reads public.sitemap_all first, and sitemap_all builds every published car's photo gallery
-- (app.public_listing_photos) on each call. Measured on a database with production volume (80,000 places, 20,000 trims,
-- 75 published cars with 5,100 photos): sitemap_all 1.5 s; every other sitemap read 300 ms or less (vehicle_tiers 33 ms, a
-- tier slice 31 ms, place_sitemap_files 300 ms, sitemap_priority 121 ms, sitemap_hubs 226 ms). On the base test database it
-- took 3.1 s (5233), and many cold Workers at once take it past the 8 s limit.
-- Now the job stores sitemap_all's rows every 10 minutes (app.sitemap_rows_refresh) and public.sitemap_all_stored reads
-- them: a few milliseconds, the same rows. Before the first refresh, or when the last refresh is over an hour old (the job
-- failing), it reads them live, and ops-watch raises an Admin To do (sitemap_rows_stale) until the job stores them again.
-- A page that changes shows in the sitemaps within 10 minutes (the CDN keeps a sitemap for 6 hours anyway).
-- Re-run safe: if not exists, create or replace, unschedule before schedule, the ops-watch patch skips when applied.

create table if not exists app.sitemap_rows_cache (
  path text primary key,
  kind text not null,
  lastmod timestamptz,
  images jsonb
);
alter table app.sitemap_rows_cache enable row level security;
revoke all on app.sitemap_rows_cache from public, anon, authenticated;

create table if not exists app.sitemap_rows_cache_state (
  id boolean primary key default true check (id),
  refreshed_at timestamptz not null
);
alter table app.sitemap_rows_cache_state enable row level security;
revoke all on app.sitemap_rows_cache_state from public, anon, authenticated;

-- the job: the live rows into the store; only changed rows are written
create or replace function app.sitemap_rows_refresh() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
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
  insert into app.sitemap_rows_cache_state (id, refreshed_at) values (true, now())
    on conflict (id) do update set refreshed_at = excluded.refreshed_at;
  select count(*) into n from app.sitemap_rows_cache;
  return n;
end $$;

-- the stored rows are fresh: refreshed within the hour (the job runs every 10 minutes)
create or replace function app.sitemap_rows_fresh(p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from app.sitemap_rows_cache_state st where st.refreshed_at > p_now - interval '1 hour')
$$;

-- what the sitemap files read: the stored rows, in kind and path order; live when they are missing or stale
create or replace function public.sitemap_all_stored() returns table (path text, kind text, lastmod timestamptz, images jsonb)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.sitemap_rows_fresh() then
    return query select s.path, s.kind, s.lastmod, s.images from public.sitemap_all() s;
    return;
  end if;
  return query select c.path, c.kind, c.lastmod, c.images from app.sitemap_rows_cache c order by c.kind, c.path;
end $$;

revoke all on function app.sitemap_rows_refresh(), app.sitemap_rows_fresh(timestamptz), public.sitemap_all_stored() from public, anon, authenticated;
grant execute on function app.sitemap_rows_refresh(), app.sitemap_rows_fresh(timestamptz), public.sitemap_all_stored() to service_role;

-- ops-watch (every 15 minutes): an Admin To do while the stored rows are stale, closed by itself once they are fresh
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description)
values ('sitemap_rows_stale', 'admin', 'Sitemap rows not refreshed', 'high', 'none', null, null, null,
        'The job carmacars-sitemap-rows has not stored the sitemap rows for over an hour: the sitemaps read them live (slow, up to the 8 s limit). Tell your developer; it closes by itself once the job runs again')
on conflict (task_type) do nothing;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5321: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $f$;
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure,
  '  select count(*) - v_before into v_made from tasks;',
  '  -- 5321: the stored sitemap rows (REQ-148)
  if exists (select 1 from app.sitemap_rows_cache_state) and not app.sitemap_rows_fresh(p_now) then
    perform app.raise_task(p_type => ''sitemap_rows_stale'', p_title => ''Sitemap rows not refreshed for over an hour'',
        p_detail => format(''Last stored %s (Toronto). The sitemaps read them live until the job carmacars-sitemap-rows runs again.'',
                           (select to_char(refreshed_at at time zone ''America/Toronto'', ''YYYY-MM-DD HH24:MI'') from app.sitemap_rows_cache_state)),
        p_due_at => p_now, p_dedupe => ''sitemap_rows_stale'', p_queue => ''admin'');
  elsif app.sitemap_rows_fresh(p_now) then
    update tasks set status = ''done'', completed_at = p_now, completion_note = ''Closed by itself: the sitemap rows are stored again''
     where task_type = ''sitemap_rows_stale'' and status in (''open'', ''in_progress'', ''waiting'');
  end if;

  select count(*) - v_before into v_made from tasks;');

do $$
begin
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job where jobname = 'carmacars-sitemap-rows') then perform cron.unschedule('carmacars-sitemap-rows'); end if;
    perform cron.schedule('carmacars-sitemap-rows', '3,13,23,33,43,53 * * * *', 'select app.sitemap_rows_refresh()');
  end if;
end $$;

select app.sitemap_rows_refresh();

-- REQ-167 (Nov 28 20:01: "The sitemaps shouldn't include pages that we turned off"): the language sitemap listed the city
-- pages of each car for the landing pages' places (app.vpage_landing_places), also where the place is not a place of the
-- site or its region is off, and the city page answers 404 for those (app.vehicle_tier_page reads app.vpage_place). On
-- the test database: 10 of 123 language addresses answered 404. The places are now the ones app.vpage_place finds, as
-- the page does. Otherwise the same as before.
create or replace function app.vehicle_language_paths() returns table (path text, lastmod timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select * from app.settings()),
  cars as (select c.make_slug, c.model_slug, c.year, c.trim_slug, vc.slug colour, coalesce(c.content_updated_at, c.first_published_at) m
             from app.vpage_cars() c join vehicles v on v.id = c.vehicle_id
             left join vehicle_colours vc on vc.slug = lower(btrim(coalesce(v.colour, '')))
            where not c.is_sample and c.trim_slug is not null and c.model_slug is not null and c.year is not null and c.year >= (select vpage_min_year from s)),
  base as (select app.vpage_path(make_slug, model_slug, year, trim_slug) p, colour, max(m) m from cars group by 1, 2),
  places as (select l.slug from app.vpage_landing_places() l, s where s.vpage_place_index and app.vpage_place(l.slug) is not null
              order by nullif(l.facts ->> 'population', '')::numeric desc nulls last, l.slug limit (select seo_i18n_vehicle_places from s)),
  terms as (select t.slug from place_terms t, s where s.vpage_term_index and t.is_active and t.canonical_slug is null and t.served = 'yes'
               and (t.vertical = 'detailing' or t.slug ~ '(^|-)(dui|suspend|suspended|suspension|bad-driv|driving-record|bad-record)'))
  select x.path, max(x.m) from (
    select b.p path, b.m from base b
    union all select b.p || '/' || pl.slug, b.m from base b cross join places pl
    union all select b.p || '/' || pl.slug || '/' || b.colour, b.m from base b cross join places pl, s where b.colour is not null and s.vpage_colour_index
    union all select '/t/' || t.slug || substr(b.p, 6), b.m from base b cross join terms t) x
  group by x.path
$$;
