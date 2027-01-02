-- REQ-079: Search Console holds old answers (server error, not found, blocked by robots.txt) for pages that answer now, and
-- drops them only when Google reads them again. /sitemap-recrawl.xml lists those pages, with the day the site first saw
-- each answer after Google's last read as its lastmod, and the gsc workflow submits it on every run.

-- the blocked pages are asked again too (on the site and at Google)
create or replace function app.gsc_missing_paths() returns jsonb
    language sql stable security definer
    set search_path to 'public', 'app', 'pg_temp'
    as $$
  select coalesce(jsonb_agg(x.path order by x.inspected_at), '[]'::jsonb)
    from (select path, inspected_at from app.gsc_url_inspection where state ~* '^(not found|server error|blocked by robots)' order by inspected_at limit 300) x
$$;

-- live_ok_at is kept while Google has not read the page since: a lastmod that moved with every run would say nothing
create or replace function app.gsc_live_store(p_ok jsonb, p_now timestamp with time zone default now()) returns jsonb
    language plpgsql security definer
    set search_path to 'public', 'app', 'pg_temp'
    as $$
declare v_gone integer; v_ok integer;
begin
  delete from app.gsc_url_inspection u where u.state ~* '^(not found|server error).*seen by the site check' and coalesce(p_ok, '[]'::jsonb) ? u.path;
  get diagnostics v_gone = row_count;
  update app.gsc_url_inspection u set live_ok_at = case when u.live_ok_at is null or u.last_crawl > u.live_ok_at then p_now else u.live_ok_at end
   where u.state ~* '^(not found|server error|blocked by robots)' and coalesce(p_ok, '[]'::jsonb) ? u.path;
  get diagnostics v_ok = row_count;
  return jsonb_build_object('removed', v_gone, 'answering', v_ok);
end $$;

create or replace function public.sitemap_recrawl() returns jsonb
    language sql stable security definer
    set search_path to 'public', 'app', 'pg_temp'
    as $$
  select coalesce(jsonb_agg(jsonb_build_object('path', x.path, 'lastmod', x.live_ok_at) order by x.path), '[]'::jsonb)
    from (select path, live_ok_at from app.gsc_url_inspection
           where state ~* '^(not found|server error|blocked by robots)' and live_ok_at is not null and (last_crawl is null or last_crawl <= live_ok_at)
           order by path limit 10000) x
$$;
revoke all on function public.sitemap_recrawl() from public, anon, authenticated;
grant execute on function public.sitemap_recrawl() to service_role;
