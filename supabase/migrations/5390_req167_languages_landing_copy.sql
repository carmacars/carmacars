-- REQ-167 (Nov 28 20:01: "The sitemaps shouldn't include pages that we turned off, that's a bad look with Google."):
-- a landing page with no text answers 404 (0068 app.public_seo_page reads only rows with copy <> '{}'), but the
-- languages sitemap (2302 public.sitemap_languages) and the main sitemap rows (0068 app.public_sitemap_rows, stored by
-- 5321) listed every active landing page. The landing hub already skips them (0068 app.public_seo_pages). Both
-- sitemaps now skip them too. Otherwise the same as before.
create or replace function public.sitemap_languages() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with ready as (select x ->> 'code' code, x ->> 'hreflang' hreflang from jsonb_array_elements(public.seo_languages_state()) x where (x ->> 'ready')::boolean),
  pages as (select '/car-rental/' || slug path, content_updated_at lastmod from seo_pages
             where is_active and copy <> '{}'::jsonb and app.seo_page_indexable(seo_pages)
            union all select '/events/' || slug, updated_at from seo_events where is_active
            union all select '/airport-car-rental/' || lower(code), updated_at from airports where is_active
            union all select v.path, v.lastmod from app.vehicle_language_paths() v)
  select jsonb_build_object('languages', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'hreflang', hreflang)) from ready), '[]'::jsonb),
                            'pages', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'lastmod', lastmod)) from pages), '[]'::jsonb))
$$;

-- app.public_sitemap_rows: patched in place, as 3030 did (its car photo read is 3030's, not 0068's); only the landing
-- rows' filter changes
do $$
declare d text := pg_get_functiondef('app.public_sitemap_rows()'::regprocedure); n text;
begin
  n := replace(d, 'from seo_pages p where app.seo_page_indexable(p)', 'from seo_pages p where app.seo_page_indexable(p) and p.copy <> ''{}''::jsonb');
  if n = d then raise exception '5390: the landing filter of app.public_sitemap_rows was not found'; end if;
  execute n;
end $$;

-- the stored rows (5321): drop only the landing pages with no copy now (bounded); the 10-minute job rebuilds the rest.
-- A full app.sitemap_rows_refresh() here would rebuild about 9.6M rows inside the deploy's migration transaction.
delete from app.sitemap_rows_cache c
where c.kind = 'landing' and c.path in (select app.seo_page_path(p.slug) from seo_pages p where p.copy = '{}'::jsonb);
