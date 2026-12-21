-- 6021_req785_gsc_gone_on_purpose.sql
-- REQ-785, after train 3 (Dec 6): the Search Console incidents kept escalating for pages the site removed on purpose, and for
-- server errors Google met weeks ago on pages that answer now.
--   * #490 "Google reports not found (410)": every 410 is the site's own "Gone" (REQ-680 places outside Ontario, REQ-678 model
--     years before 2005). Not a problem: no 410 row raises an incident.
--   * #457 "not found (404)": deleted places outside Ontario whose bare hub (/car-rental/<place>-nm) answers 404. The site
--     check stops storing them (web/src/features/seo/coverage.ts goneOnPurpose); the rows already stored are removed here.
--   * #465 "server errors (5xx)": Google's URL inspection keeps the state of its last crawl (Nov 6 to Dec 1, the busy 503s
--     REQ-667 fixed; every example answers 200 on Dec 6). A Google 5xx counts only when Google crawled it in the last 3 days;
--     a 5xx the site check saw itself (twice in a row) always counts. A new Search Console validation was started on Dec 6.
-- Live errors Googlebot meets now are counted by the server itself (6020, crawler_minutes).
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- the stored site-check rows of pages gone on purpose (a region code other than Ontario's ends the last part of the path)
delete from app.gsc_url_inspection
 where state ~* 'seen by the site check'
   and (state ~ '410'
        or (state ~ '404' and path ~ '^(/[a-z]{2}(-[a-z]{2})?)?/(car-rental|t|body-shop|buy|detailing|rent-vs-own|in|accident-help)/[^/]+' and path ~ ('-(qc|bc|ab|mb|sk|ns|nb|nl|pe|yt|nt|nu|ny|mi|oh|pa|vt|nh|me|ma|ct|ri|nj|de|md|dc|va|wv|nc|sc|ga|fl|al|ms|tn|ky|in|il|wi|mn|ia|mo|ar|la|tx|ok|ks|ne|sd|nd|mt|wy|co|nm|az|ut|id|nv|ca|or|wa|ak|hi|pr|vi|gu|as|mp'
                                       || '|agu|bcn|bcs|cam|chp|chh|coa|col|cmx|dur|gua|gro|hid|jal|mex|mic|mor|nay|nle|oax|pue|que|roo|slp|sin|son|tab|tam|tla|ver|yuc|zac)(-[0-9]+)?/?$')));

alter function app.heal_signals(timestamptz) rename to heal_signals_pre6021;
create function app.heal_signals(p_now timestamptz default now())
returns table (source text, key text, fingerprint text, title text, detail text, state text, path text, evidence jsonb)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select * from app.heal_signals_pre6021(p_now) x
   where not (x.source = 'gsc' and (x.key = 'server_error' or (x.key in ('car_page', 'other_page') and x.state ~ '410')))
  union all
  select 'gsc'::text, 'server_error'::text, 'gsc:server_error'::text, 'Google reports server errors (5xx)'::text,
         format('%s pages, for example %s', count(*), min(g.path)), '5xx'::text, min(g.path),
         jsonb_build_object('count', count(*), 'paths', (array_agg(g.path order by g.inspected_at desc))[1:50])
    from app.gsc_url_inspection g
   where g.state ~* '(5xx|server error)' and g.inspected_at > p_now - interval '3 days'
     and (g.state ~* 'seen by the site check' or g.last_crawl > p_now - interval '3 days')
  having count(*) > 0
$$;
select pg_temp.copy_grants('app.heal_signals(timestamptz)'::regprocedure, 'app.heal_signals_pre6021(timestamptz)'::regprocedure);
revoke all on function app.heal_signals_pre6021(timestamptz) from public, anon, authenticated;
