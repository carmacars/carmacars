-- 5233: the sitemaps answer fast (REQ-148, Nov 28: the live /sitemap.xml answered 503 and the deploy self-check failed on
-- it; tests: supabase/tests/99_ops_alerts_tasks_ads.sql). SCHEMA_MARKER 5233.
-- /sitemap.xml reads sitemap_all and sitemap_hubs, and sitemap_hubs read sitemap_all again only for its model page rows:
-- every car's photo gallery was built twice for one index (the car rows carry their photos). Measured on the test database
-- with 5232's photo step: sitemap_all 10.5 s before 5232, 3.1 s after; sitemap_hubs 14.2 s, 4.5 s with 5232, 2.2 s now.
-- The model page rows come from app.public_sitemap(), where sitemap_all takes them (no photos): the same output.
-- Re-run safe: create or replace.
set local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.sitemap_hubs()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $$
  with h as materialized (select s.path, s.lastmod from app.public_sitemap() s where s.kind = 'model_hub'),
       on_ as materialized (select public.vehicle_sitemap_tree('') v),
       listed as materialized (
         select x.path from (select distinct split_part(h.path, '/', 3) make from h) m
          cross join lateral app.vehicle_sitemap_stored(m.make || '-models') x
          where (select v from on_)),
       mk as materialized (select f.path, app.vehicle_make_page(f.slug) pg from app.vpage_fleet_makes() f)
  select coalesce(jsonb_agg(jsonb_build_object('path', r.path, 'lastmod', r.lastmod) order by r.o, r.path), '[]'::jsonb)
    from (select h.path, h.lastmod, 0 o from h where not exists (select 1 from listed l where l.path = h.path)
          union all
          select mk.path, (mk.pg ->> 'lastmod')::timestamptz, 1 from mk where coalesce((mk.pg ->> 'indexable')::boolean, false)) r
$$
;

revoke all on function public.sitemap_hubs() from public, anon, authenticated;
grant execute on function public.sitemap_hubs() to service_role;
