-- 99_req785_crawler_errors: what Google and Bing met on the website (6020). The heal agent hands the server's per-minute counts
-- to app.heal_agent_crawl; the problems it answers go into the agent's report, and the self-healing engine runs the fixes.
-- Every minute here is relative to now() and the file clears crawler_minutes first, so no other file decides the results.
-- Section 9: REQ-910 (6599), the error log's noise kinds and the site_errors read. Section 10: REQ-701 (7090) the rank report by
-- offering. Section 11: REQ-599 (7092) the reel ideas on the web presence work list.
select test.suite('99 REQ-785 crawler errors');
select test.mk_user('crawl_admin', 'admin');
select test.mk_user('crawl_sales', 'va', 'sales');
delete from crawler_minutes;

create or replace function test.crawl_m(p_ago integer) returns text
language sql stable as $$ select to_char(date_trunc('minute', now()) at time zone 'UTC' - make_interval(mins => p_ago), 'YYYY-MM-DD"T"HH24:MI:00"Z"') $$;
create or replace function test.crawl_row(p_ago integer, p_engine text, p jsonb) returns jsonb
language sql stable as $$ select jsonb_build_object('m', test.crawl_m(p_ago), 'e', p_engine, 'hits', 10, 'e5xx', 0, 'busy', 0, 'down', 0, 'app', 0,
  'aborted', 0, 'slow', 0, 'copies', 0, 'ms_sum', 2000, 'ms_max', 400, 'paths', '[]'::jsonb) || p $$;
create or replace function test.crawl_keys(p jsonb) returns text
language sql stable as $$ select coalesce(string_agg(x ->> 'key', ',' order by x ->> 'key'), '') from jsonb_array_elements(app.heal_agent_crawl(p) -> 'problems') x $$;

-- the sections before 16 read the site with every page offered (REQ-1422)
update program_settings set search_scope = 'full';

-- ================================================================ 1. storing the minutes
select test.eq('1 clean minutes are stored and raise no problem',
  (select format('%s|%s', r ->> 'stored', jsonb_array_length(r -> 'problems')) from app.heal_agent_crawl(jsonb_build_array(test.crawl_row(2, 'google', '{}'), test.crawl_row(2, 'bing', '{}'))) r),
  '2|0');
select app.heal_agent_crawl(jsonb_build_array(test.crawl_row(2, 'google', '{"hits": 12}')));
select test.eq('1 the same minute read again replaces itself (the agent reads 3 minutes of log)',
  (select format('%s|%s', count(*), sum(hits)) from crawler_minutes where engine = 'google'), '1|12');
select test.eq('1 a bad minute, an old minute, an unknown engine and a non-number are skipped',
  (app.heal_agent_crawl(jsonb_build_array(
     test.crawl_row(1, 'google', '{"m": "yesterday"}'), test.crawl_row(300, 'google', '{}'), test.crawl_row(1, 'yandex', '{}'),
     test.crawl_row(1, 'google', '{"hits": "1; drop table users"}'))) ->> 'stored'), '0');
select test.eq('1 an impossible minute (month 13, hour 25) is skipped and the rest of the batch is kept',
  (app.heal_agent_crawl(jsonb_build_array(test.crawl_row(1, 'google', '{"m": "2026-13-01T25:00:00Z"}'), test.crawl_row(1, 'bing', '{}'))) ->> 'stored'), '1');
select app.heal_agent_crawl(jsonb_build_array(test.crawl_row(3, 'google', '{"e5xx": 1, "app": 1, "paths": [["/rent/a", 500, 1], ["javascript:x", 500, 1], ["/rent/b", "x", 1]]}')));
select test.eq('1 only paths that start with / and have a numeric status are kept',
  (select paths::text from crawler_minutes where minute = test.crawl_m(3)::timestamptz and engine = 'google'), '[["/rent/a", 500, 1]]');
insert into crawler_minutes (minute, engine, hits) values (now() - interval '40 days', 'google', 5);
select app.heal_agent_crawl('[]'::jsonb);
select test.eq('1 minutes older than 35 days are removed', (select count(*) from crawler_minutes where minute < now() - interval '35 days'), 0::bigint);

-- ================================================================ 2. the problems of the last 10 minutes
delete from crawler_minutes;
select test.eq('2 one busy answer is a problem (the owner: never)', test.crawl_keys(jsonb_build_array(test.crawl_row(1, 'google', '{"e5xx": 1, "busy": 1, "paths": [["/rent/x", 503, 1]]}'))), 'crawler_busy');
delete from crawler_minutes;
select test.eq('2 two "app not answering" answers are not yet a problem (a deploy restart)', test.crawl_keys(jsonb_build_array(test.crawl_row(1, 'google', '{"e5xx": 2, "down": 2}'))), '');
select test.eq('2 three are', test.crawl_keys(jsonb_build_array(test.crawl_row(1, 'google', '{"e5xx": 3, "down": 3}'))), 'crawler_down');
delete from crawler_minutes;
select test.eq('2 a page''s own 5xx is a problem', test.crawl_keys(jsonb_build_array(test.crawl_row(1, 'bing', '{"e5xx": 1, "app": 1}'))), 'crawler_app_error');
delete from crawler_minutes;
select test.eq('2 five slow answers or hang-ups are a problem', test.crawl_keys(jsonb_build_array(test.crawl_row(1, 'google', '{"slow": 3, "aborted": 2}'))), 'crawler_slow');
delete from crawler_minutes;
select test.eq('2 an average over 3 s on 20 pages is a problem', test.crawl_keys(jsonb_build_array(test.crawl_row(1, 'google', '{"hits": 20, "ms_sum": 70000}'))), 'crawler_slow');
delete from crawler_minutes;
select test.eq('2 a failure 11 minutes ago is out of the window', test.crawl_keys(jsonb_build_array(test.crawl_row(11, 'google', '{"e5xx": 1, "busy": 1}'))), '');
select test.ok('2 the problem names the pages for the escalation',
  (select x ->> 'detail' like '%/rent/x (503)%' and x -> 'paths' -> 0 ->> 'path' = '/rent/x'
     from jsonb_array_elements(app.heal_agent_crawl(jsonb_build_array(test.crawl_row(1, 'google', '{"e5xx": 1, "busy": 1, "paths": [["/rent/x", 503, 1]]}'))) -> 'problems') x));

-- ================================================================ 3. the engine runs the fix
select app.heal_agent_tick(jsonb_build_object('web_tag', 'crawl01', 'web_health', 'healthy', 'disk_pct', '40',
  'problems', app.heal_agent_crawl(jsonb_build_array(test.crawl_row(1, 'google', '{"e5xx": 1, "busy": 1, "paths": [["/rent/x", 503, 1]]}'))) -> 'problems'));
select app.job_heal(now());
select test.eq('3 a busy crawler answer opens one server incident and queues its fix for the heal agent',
  (select format('%s|%s', i.status, (select p.key || ':' || a.action from heal_attempts a join heal_playbooks p on p.id = a.playbook_id where a.incident_id = i.id order by a.started_at limit 1))
     from heal_incidents i where i.fingerprint = 'server:crawler_busy' and i.status <> 'healed'), 'healing|server.crawler-busy:reset_db_connections');
select test.ok('3 the heal agent gets the action',
  (select bool_or(x ->> 'action' = 'reset_db_connections') from jsonb_array_elements(app.heal_agent_tick(jsonb_build_object('web_tag', 'crawl01', 'problems', '[]'::jsonb)) -> 'actions') x));
select test.ok('3 the fixes of the library are builtin and use whitelisted actions',
  (select count(*) = 3 and bool_and(builtin) from heal_playbooks p join heal_actions a on a.key = p.action where p.key in ('server.crawler-busy', 'server.crawler-slow', 'server.crawler-down')));

-- ================================================================ 4. Admin > Self-healing and the connector
select test.ok('4 heal_status carries the crawlers: 24 hours by engine, the days and the failing pages',
  (select jsonb_typeof(s -> 'crawlers' -> 'day') = 'array' and (s -> 'crawlers' -> 'day' -> 0 ->> 'engine') = 'google'
          and (s -> 'crawlers' -> 'failing' -> 0 ->> 'path') = '/rent/x' and jsonb_array_length(s -> 'crawlers' -> 'days') >= 1
          and s ? 'incidents' and s ? 'playbooks'
     from app.heal_status(test.id('crawl_admin')) s));
select test.throws('4 only an Admin reads it', $$select app.heal_status(test.id('crawl_sales'))$$, 'Only an Admin');

-- ================================================================ 5. who may call what
select test.ok('5 the heal agent may hand over minutes but not read them or anything else',
  has_function_privilege('heal_agent', 'app.heal_agent_crawl(jsonb, timestamptz)', 'execute')
  and not has_table_privilege('heal_agent', 'crawler_minutes', 'select'));
select test.ok('5 no visitor or signed-in user can write or read the minutes',
  not has_function_privilege('anon', 'app.heal_agent_crawl(jsonb, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app.heal_agent_crawl(jsonb, timestamptz)', 'execute')
  and not has_table_privilege('anon', 'crawler_minutes', 'select') and not has_table_privilege('authenticated', 'crawler_minutes', 'select')
  and not has_function_privilege('authenticated', 'app.heal_status_pre_req785(uuid, jsonb)', 'execute'));

-- ================================================================ 6. Search Console: pages gone on purpose, old crawls (6021)
delete from app.gsc_url_inspection where path like '/req785/%';
insert into app.gsc_url_inspection (path, state, bucket, last_crawl, inspected_at) values
  ('/req785/gone-pa', 'Not found (410), seen by the site check', 'other', null, now()),
  ('/req785/old-5xx', 'Server error (5xx)', 'other', now() - interval '20 days', now()),
  ('/req785/new-5xx', 'Server error (5xx)', 'other', now() - interval '1 day', now()),
  ('/req785/seen-5xx', 'Server error (5xx), seen by the site check', 'other', null, now());
select test.eq('6 a 410 (the site''s own "Gone") raises no Search Console incident',
  (select count(*) from app.heal_signals(now()) x where x.source = 'gsc' and x.state ~ '410'), 0::bigint);
select test.eq('6 a 5xx counts only from a crawl in the last 3 days or from the site check itself',
  (select x.evidence -> 'paths' @> '["/req785/new-5xx", "/req785/seen-5xx"]'::jsonb and not x.evidence -> 'paths' @> '["/req785/old-5xx"]'::jsonb
     from app.heal_signals(now()) x where x.source = 'gsc' and x.key = 'server_error'), true);
delete from app.gsc_url_inspection where path like '/req785/%';

-- ================================================================ 7. nearby cities in one pass (6022): same list as the old per-row rule
insert into places (kind, slug, name, country, is_active, region_id, lat, lng)
select 5, 'req785-c' || g, 'Req785 ' || g, 'CA', g % 7 <> 0, case when g % 11 = 0 then null else (select min(id) from place_regions where is_enabled) end,
       case when g % 13 = 0 then null else 43.3 + (g % 40) * 0.02 end, -79.8 + (g % 17) * 0.04
  from generate_series(1, 120) g;
select test.eq('7 app.near_cities gives the old per-row list (active, region on, within reach, nearest first)',
  (select jsonb_agg(slug order by km, slug) from app.near_cities(100000)),
  (select jsonb_agg(slug order by km, slug) from (select p.slug, app.place_km(p) km from places p
     where p.kind = 5 and app.place_enabled(p) and app.place_km(p) <= (app.settings()).place_delivery_reach_km) x));
select test.eq('7 an active place in an enabled region within reach is listed', exists (select 1 from app.near_cities(100000) where slug = 'req785-c1'), true);
select test.eq('7 anon and signed-in users cannot call app.near_cities',
  has_function_privilege('anon', 'app.near_cities(integer)', 'execute') or has_function_privilege('authenticated', 'app.near_cities(integer)', 'execute'), false);
delete from places where slug like 'req785-c%';

-- ================================================================ 8. a model plus a body word answers 301 to the model (6025)
insert into vehicle_catalog_makes (slug, name) values ('req785make', 'Req785 Make');
insert into vehicle_catalog_models (make_slug, slug, name, key) values ('req785make', 'hummer-ev', 'Hummer EV', 'hummerev');
insert into vehicle_catalog_years (make_slug, model_slug, year) values ('req785make', 'hummer-ev', 2024);
select test.eq('8 hummer-ev-pickup answers 301 to the hummer-ev page', app.vehicle_model_page('req785make', 'hummer-ev-pickup') ->> 'redirect', '/cars/req785make/hummer-ev');
select test.eq('8 a model that is not in the catalog with or without body words stays 404', app.vehicle_model_page('req785make', 'nothing-pickup'), null::jsonb);
delete from vehicle_catalog_makes where slug = 'req785make';

-- ================================================================ 9. REQ-910 (6599): the error log keeps real errors only
select test.eq('9 a skipped page change is transition, the Outlook link scanner is foreign, a real error stays a crash',
  concat_ws('|', app.client_error_kind('Transition was skipped. Navigation aborted'), app.client_error_kind('Object Not Found Matching Id:5, MethodName:update, ParamCount:4'),
            app.client_error_kind('Minified React error #418'), app.client_error_kind('Promise was rejected because the browsing context is going away')), 'transition|foreign|crash|transition');
-- REQ-1059 (7218): a #418 on a page a translator rewrote (its hints count <font> elements) is translation, not a crash
select test.eq('9b a #418 with translator hints is translation; with clean hints it stays a crash',
  concat_ws('|', app.client_error_kind('Minified React error #418', 'hints html[lang class] body[] foreign[div#goog-gt-tt] font=50 tel=2 rJ@x'),
            app.client_error_kind('Minified React error #418', 'hints html[lang class] body[] foreign[div next-route-announcer] font=0 tel=2 rJ@x')), 'translation|crash');
-- REQ-542 (8049): a page another script changed before it woke is foreign, in the words the site puts first (noise.ts BY_OTHERS); any other #418, or other error, stays a crash
select test.eq('9f a page another script changed is foreign, our own mismatch is a crash',
  concat_ws('|', app.client_error_kind('Another script changed the page before it woke: Minified React error #418 at body: only on the server div[x]', 'hints html[lang] body[] foreign[] font=0 tel=2'),
            app.client_error_kind('Minified React error #418 at body: only on the server div[x]', 'hints html[lang] body[] foreign[] font=0 tel=2'),
            app.client_error_kind('Another script changed the page before it woke: x is not a function')), 'foreign|crash|crash');
delete from client_errors where path = '/req1059/lens';
select public.server_error_log(jsonb_build_object('path', '/req1059/lens', 'message', 'POST route /api/lens: aborted'));
select test.eq('9c a device that cannot read a file or the camera is foreign', app.client_error_kind('NotReadableError: The I/O read operation failed.') || '|' || app.client_error_kind('The I/O read operation failed.'), 'foreign|foreign');
select test.eq('9b an upload the phone stopped sending (": aborted") is network', (select kind from client_errors where path = '/req1059/lens'), 'network');
delete from client_errors where path = '/req1059/lens';
delete from client_errors where path like '/req910/%';
select public.server_error_log(jsonb_build_object('path', '/req910/sitemap.xml', 'message', 'GET route /sitemap-files/vehicles/[file]: failed to pipe response'));
select public.server_error_log(jsonb_build_object('path', '/req910/a', 'message', 'GET render /req910: boom for ana@example.com'));
select public.server_error_log(jsonb_build_object('path', '/req910/a', 'message', 'GET render /req910: boom for bo@example.com', 'user_id', test.id('crawl_sales')));
select public.server_error_log(jsonb_build_object('path', '/req910/Config', 'message', 'POST render /_not-found/page: Failed to parse body as FormData.'));
select test.eq('9 a client that hung up is network, a scanner''s broken form is foreign (REQ-1514), a page that failed is server',
  (select string_agg(kind, ',' order by kind) from client_errors where path like '/req910/%'), 'foreign,network,server,server');
select test.eq('9 site_errors groups after masking: one group, two people, both roles, emails hidden',
  (select format('%s|%s|%s|%s', x ->> 'count', x ->> 'people', x -> 'roles', x ->> 'message')
     from jsonb_array_elements(app.site_errors(test.id('crawl_admin'), '{"path": "/req910/a", "hours": 1}') -> 'items') x),
  '2|2|["staff:sales", "visitor"]|GET render /req910: boom for [email]');
-- REQ-1059 (7667): the time no longer grows with the square of the different errors (8,000 did not finish in 5 s)
insert into client_errors (path, message, ua, kind) select '/req910/many/' || md5(i::text), 'boom', 'u', 'server' from generate_series(1, 10) i;
insert into client_errors (path, message, ua, kind)
  select '/req910/many-' || translate(i::text, '0123456789', 'abcdefghij'), 'boom', 'u', 'server' from generate_series(1, 8000) i;
set statement_timeout = '5s';
select test.eq('9 site_errors reads 8,000 different errors well inside the limit', app.site_errors(test.id('crawl_admin'), '{"path": "/req910/many", "hours": 1}') ->> 'groups', '8001');
reset statement_timeout;
select test.throws('9 only an Admin reads the site errors', $$select app.site_errors(test.id('crawl_sales'), '{}')$$, 'Only an Admin');
delete from client_errors where path like '/req910/%';
-- REQ-542 (7600): a closed card window, a card the bank declined and another origin's frame are not a broken page; a card window that fails stays one
select test.eq('9d a closed card window, a declined card and a foreign frame are foreign',
  concat_ws('|', app.client_error_kind('card form: window closed by the renter'),
            app.client_error_kind('card form: Drop-in error event: {"type":"dropIn","error":{"code":"issuer_declined","message":"Please try a different card"}}'),
            app.client_error_kind('Blocked a frame with origin "https://carmacars.ca" from accessing a cross-origin frame. Protocols, domains, and ports must match.')), 'foreign|foreign|foreign');
select test.eq('9e any other card window failure, and a frame error from our own code, stay a crash',
  concat_ws('|', app.client_error_kind('card form: script blocked or offline'), app.client_error_kind('card form: Drop-in error event: {"error":{"code":"unauthorized"}}'),
            app.client_error_kind('Blocked a frame with origin "https://carmacars.ca" from accessing a cross-origin frame.', 'at x (https://carmacars.ca/_next/static/chunks/a.js:1:1)')), 'crash|crash|crash');

-- ================================================================ 10. REQ-285 (7080): the sitemaps Google holds, on the Search Console card
delete from app.gsc_sitemap_log where path like '/req285-%';
insert into app.gsc_sitemap_log (at, path, is_index, is_pending, errors, warnings, submitted, indexed) values
  ((date '2030-03-10' + time '10:00') at time zone 'America/Toronto', '/req285-a.xml', false, false, 0, 0, 1200, 0),
  ((date '2030-03-10' + time '10:00') at time zone 'America/Toronto', '/req285-b.xml', false, true, 2, 1, 300, 0),
  ((date '2030-03-09' + time '10:00') at time zone 'America/Toronto', '/req285-old.xml', false, false, 5, 0, 10, 0);
select test.eq('10 the card counts the last run only: files, addresses read, errors, warnings, pending, and names the file with a problem',
  (select format('%s|%s|%s|%s|%s|%s', x ->> 'files', x ->> 'read', x ->> 'errors', x ->> 'warnings', x ->> 'pending', x -> 'problems' -> 0 ->> 'path')
     from (select app.gsc_card(true) -> 'sitemap_files' x) t),
  '2|1500|1|1|1|/req285-b.xml');
delete from app.gsc_sitemap_log where path like '/req285-%';
select test.eq('10 no stored run: no sitemap line', app.gsc_card(true) -> 'sitemap_files' = 'null'::jsonb or (app.gsc_card(true) -> 'sitemap_files') is null, true);
-- ================================================================ 10. REQ-701 (7090): the rank report by offering
delete from app.gsc_page_totals;
insert into app.gsc_page_totals (path, clicks, impressions, position, window_start, window_end) values
  ('/chauffeur/airport-chauffeur', 5, 100, 4, date '2030-01-01', date '2030-01-28'), ('/fr/chauffeur', 1, 100, 8, date '2030-01-01', date '2030-01-28'),
  ('/list-your-car', 2, 50, 3, date '2030-01-01', date '2030-01-28'), ('/car-rental/toronto', 10, 200, 6, date '2030-01-01', date '2030-01-28'),
  ('/trackers/kill-switch', 0, 0, null, date '2030-01-01', date '2030-01-28');
select test.eq('10 every offering is listed in order with its pages, clicks, impressions and impression weighted position; none shown is 0',
  (select string_agg(format('%s:%s/%s/%s/%s', x ->> 'offering', x ->> 'pages', x ->> 'clicks', x ->> 'impressions', coalesce(x ->> 'position', '-')), ' ')
     from jsonb_array_elements(app.gsc_card(true) -> 'by_offering') x),
  'rental:1/10/200/6.0 chauffeur:2/6/200/6.0 owner:1/2/50/3.0 trackers:0/0/0/- accident:0/0/0/- partners:0/0/0/-');
insert into app.gsc_sitemap_log (at, path, is_index, is_pending, errors, warnings, submitted, indexed) values
  ((date '2030-03-10' + time '10:00') at time zone 'America/Toronto', '/req701-a.xml', false, false, 0, 0, 10, 0);
select test.eq('10 the card keeps 7080''s sitemap files beside the report by offering (7090 wraps the card, never replaces it)',
  (select format('%s|%s', jsonb_array_length(c -> 'by_offering'), c #>> '{sitemap_files,files}') from (select app.gsc_card(true) c) x), '6|1');
delete from app.gsc_sitemap_log where path like '/req701-%';
delete from app.gsc_page_totals;

-- ================================================================ 11. REQ-599 (7092): the reel ideas on the web presence list
select test.eq('11 the AI visibility listings and the competitor gap are on the work list',
  (select string_agg(name, ',' order by name) from web_presence_targets where name in ('Wikidata item', 'Crunchbase profile', 'Competitor backlink gap')),
  'Competitor backlink gap,Crunchbase profile,Wikidata item');
delete from web_presence_runs where week_of >= date '2030-01-01';
update web_presence_targets set status = 'live', live_url = 'https://example.test/links' where name = 'Competitor backlink gap';
select app.job_web_presence((date '2030-03-05' + time '10:00') at time zone 'America/Toronto');
select test.eq('11 the first run of a month puts the competitor gap back on the work list',
  (select status from web_presence_targets where name = 'Competitor backlink gap'), 'todo');
update web_presence_targets set status = 'live', live_url = 'https://example.test/links' where name = 'Competitor backlink gap';
select app.job_web_presence((date '2030-03-12' + time '10:00') at time zone 'America/Toronto');
select test.eq('11 a later run in the same month leaves it as it is',
  (select status from web_presence_targets where name = 'Competitor backlink gap'), 'live');
delete from web_presence_runs where week_of >= date '2030-01-01';
delete from web_presence_log where week_of >= date '2030-01-01';
delete from tasks where dedupe_key like 'web_presence_work:2030-%';

-- leave nothing for later files
delete from crawler_minutes;

-- ================================================================ REQ-851 (6580): the share by family, the place ring and the ring job

delete from app.gsc_coverage_log;
insert into app.gsc_coverage_log (inspected, by_state, by_kind) values
  (100, '{}', '{"place": {"indexed": 30, "crawled": 10, "discovered": 40, "unknown": 20, "other": 0}, "car": {"indexed": 5, "crawled": 0, "discovered": 0, "unknown": 0, "other": 0}}'),
  (100, '{}', '{"place": {"indexed": 30, "crawled": 10, "discovered": 40, "unknown": 20, "other": 0}}');
select test.eq('the family share adds the runs of the last days',
  (select format('%s/%s/%s', f -> 'place' ->> 'indexed', f -> 'place' ->> 'known', f -> 'place' ->> 'indexed_of_known') from (select app.gsc_family_shares(7) f) x), '60/160/0.3750');
select test.eq('a family with no unknown has its share of all too', (select app.gsc_family_shares(7) -> 'car' ->> 'indexed_of_all'), '1.0000');

-- the ring: the biggest places by population, countries and provinces always
update program_settings set sitemap_place_ring = 500;
select test.ok('a fresh ring is kept in its own table', (select count(*) from app.sitemap_ring_place) <= 500);
insert into places (kind, region_id, slug, name, country, population, is_active, lat, lng)
select 5, (select id from place_regions where code = 'CA-ON'), 'ring-t-' || g, 'Ring T ' || g, 'CA', 1000 + g, true, 43.65, -79.38 from generate_series(1, 600) g;
update program_settings set sitemap_place_ring = 100;
select test.eq('the ring has the setting''s count of places', (select count(*) from app.sitemap_ring_place), 100::bigint);
select test.ok('the biggest place is inside it and the smallest of the fixtures is not',
  exists (select 1 from app.sitemap_ring_place r join places p on p.id = r.place_id where p.slug = 'ring-t-600')
  and not exists (select 1 from app.sitemap_ring_place r join places p on p.id = r.place_id where p.slug = 'ring-t-1'));
select test.ok('the place sitemap lists the ring''s places and leaves the others out',
  exists (select 1 from jsonb_array_elements(public.place_sitemap('rental', 'car-rental', 1)) e where e ->> 'path' like '%/ring-t-600')
  and not exists (select 1 from jsonb_array_elements(public.place_sitemap('rental', 'car-rental', 1)) e where e ->> 'path' like '%/ring-t-1'));
-- REQ-1422: no ring is every place, a place added later joins at once, and none is told noindex
update program_settings set sitemap_place_ring = null;
insert into places (kind, region_id, slug, name, country, population, is_active, lat, lng)
select 6, (select id from place_regions where code = 'CA-ON'), 'ring-t-late', 'Ring T Late', 'CA', null, true, 43.65, -79.38;
select test.eq('REQ-1422: with no ring every place is indexable and in the place sitemap',
  (select format('%s|%s', bool_and(app.place_hub_indexable(p, t, false, 0)), count(*) filter (where s.path is not null)) from places p
     join place_terms t on t.vertical = 'rental' and t.slug = 'car-rental'
     left join (select e ->> 'path' path from jsonb_array_elements(public.place_sitemap('rental', 'car-rental', 1)) e) s on s.path like '%/' || p.slug
    where p.slug like 'ring-t-%'), 't|601');
update program_settings set sitemap_place_ring = 200;
select test.eq('the trigger refreshes the ring when the setting changes', (select count(*) from app.sitemap_ring_place), 200::bigint);

-- the ring job
select test.eq('under half indexed: the ring stays', (app.sitemap_ring_tick(now()) ->> 'changed'), 'false');
delete from app.gsc_coverage_log;
insert into app.gsc_coverage_log (inspected, by_state, by_kind) values (150, '{}', '{"place": {"indexed": 90, "crawled": 10, "discovered": 40, "unknown": 10, "other": 0}}');
update program_settings set sitemap_place_ring = 200, sitemap_place_ring_step = 100, sitemap_place_ring_max = 250;
select test.eq('half indexed or more with 100 known: the ring grows by the step', (app.sitemap_ring_tick(now()) ->> 'to'), '250');
select test.eq('the ring is at 250 in the settings', (select sitemap_place_ring from app.settings()), 250);
update program_settings set sitemap_place_ring = 200;
select test.eq('it grows once a week', (app.sitemap_ring_tick(now() + interval '1 hour') ->> 'why'), 'grown in the last 7 days');
select test.eq('a week later it can grow again, never past the maximum', (app.sitemap_ring_tick(now() + interval '8 days') ->> 'to'), '250');
select test.eq('at the maximum it stops', (app.sitemap_ring_tick(now() + interval '20 days') ->> 'why'), 'at the maximum');
select test.eq('every growth is in the audit log', (select count(*) from audit_log where action = 'sitemap_ring_grown'), 2::bigint);

-- REQ-1045 (6581): a town outside the ring is noindex, inside it is indexable
select test.ok('a place page inside the ring is indexable and one outside it is not',
  app.place_hub_indexable((select p from places p where p.slug = 'ring-t-600'), (select t from place_terms t where t.vertical = 'rental' and t.slug = 'car-rental'), false, 0)
  and not app.place_hub_indexable((select p from places p where p.slug = 'ring-t-1'), (select t from place_terms t where t.vertical = 'rental' and t.slug = 'car-rental'), false, 0));


-- REQ-910 (7202): a browser #441 with the digest of a server error just logged is not stored again; without one it is a crash
select public.server_error_log(jsonb_build_object('message', 'GET render /t/x: Database call vehicle_year_page gave up: the database is busy', 'path', '/t/echo-7202', 'digest', 'echo-7202'));
select test.ok('a #441 report echoing a logged server error is dropped',
  public.server_client_error(jsonb_build_object('message', 'Minified React error #441; visit react.dev/errors/441', 'path', '/t/echo-7202', 'digest', 'echo-7202')) = 'server_echo'
  and not exists (select 1 from client_errors where digest = 'echo-7202' and kind = 'crash'));
select test.ok('a #441 report with no server error behind it is not dropped as an echo (kept as a crash, or cut by the hourly flood limit)',
  public.server_client_error(jsonb_build_object('message', 'Minified React error #441; visit react.dev/errors/441', 'path', '/t/echo-7202', 'digest', 'lone-7202')) <> 'server_echo');
delete from client_errors where path = '/t/echo-7202';

-- leave nothing for later files (REQ-851 fixtures)
delete from places where slug like 'ring-t-%';
delete from app.gsc_coverage_log;
update program_settings set sitemap_place_ring = null, sitemap_place_ring_step = 500, sitemap_place_ring_max = 20000;

-- ================================================================ 12. REQ-1176 (7404): the sitemaps list pages in search only; a stored 404 that answers again clears
insert into places (kind, slug, name, country, is_active, region_id, lat, lng, population)
  select 5, v.slug, v.name, 'CA', true, (select id from place_regions where code = 'CA-ON'), 43.7, -79.4, v.pop from (values ('req1176-in-on', 'Req1176 In', 1), ('req1176-out-on', 'Req1176 Out', 0)) v(slug, name, pop);
insert into app.sitemap_ring_place (place_id) select id from places where slug = 'req1176-in-on' on conflict do nothing;
delete from app.sitemap_ring_place where place_id = (select id from places where slug = 'req1176-out-on');
select app.sitemap_priority_refresh();
select test.eq('12 the priority sitemap lists a town inside the ring and not one outside it (its pages say noindex)',
  (select format('%s|%s', count(*) filter (where path like '%/req1176-in-on') > 0, count(*) filter (where path like '%/req1176-out-on')) from app.sitemap_priority_cache), 't|0');
-- REQ-1153 (7702): a page with a click in search is in search too, and only that page of the place; it stays after a quiet month
insert into app.gsc_page_query (kind, key, clicks, impressions, position, window_end) values
  ('page', '/car-rental/suv-rental/req1176-out-on', 1, 3, 30, date '2030-01-28'), ('page', '/car-rental/van-rental/req1176-out-on', 0, 4, 2, date '2030-01-28'),
  ('page', '/car-rental/moving-day-car-rental/req1176-out-on', 1, 2, 30, date '2030-01-28');  -- 7713: forwards to truck-rental
select app.sitemap_priority_refresh();
delete from app.gsc_page_query where key like '%req1176-out-on';
select app.sitemap_priority_refresh();
select test.eq('12 the clicked page of a town outside the ring, and the page a clicked synonym forwards to, is indexable and in both sitemaps; its other pages are not',
  (select string_agg(format('%s|%s|%s|%s', t.slug, app.place_hub_indexable(p, t, false, 0),
      exists (select 1 from app.sitemap_priority_cache c where c.path = '/car-rental/' || t.slug || '/' || p.slug),
      exists (select 1 from generate_series(1, 1 + p.id / (select place_sitemap_file_urls from app.settings())) g, jsonb_array_elements(public.place_sitemap('rental', t.slug, g)) x
               where x ->> 'path' = '/car-rental/' || t.slug || '/' || p.slug)), ' ' order by t.slug)
     from places p, place_terms t where p.slug = 'req1176-out-on' and t.vertical = 'rental' and t.slug in ('suv-rental', 'truck-rental', 'van-rental')),
  'suv-rental|t|t|t truck-rental|t|t|t van-rental|f|f|f');
create temp table _t1176 as select tracker_product_enabled v from program_settings limit 1;
update program_settings set tracker_product_enabled = true where not tracker_product_enabled;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
select test.eq('12 the tracker install pages in the sitemap follow the ring too',
  (select format('%s|%s', v @> '[{"slug": "req1176-in-on"}]', v @> '[{"slug": "req1176-out-on"}]') from (select public.tracker_install_places(300) v) x), 't|f');
update program_settings set tracker_product_enabled = (select v from _t1176) where true;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
delete from places where slug like 'req1176-%';
insert into app.gsc_url_inspection (path, state, bucket, last_crawl, inspected_at) values
  ('/req1176/site', 'Not found (404), seen by the site check', 'other', null, now()),
  ('/req1176/google', 'Not found (404)', 'other', now() - interval '20 days', now()),
  ('/req1176/still', 'Not found (404)', 'other', now() - interval '20 days', now());
select test.ok('12 the stored 404s are handed to the live check', app.gsc_missing_paths() @> '["/req1176/site", "/req1176/google", "/req1176/still"]');
select app.gsc_live_store('["/req1176/site", "/req1176/google"]');
select test.eq('12 a page that answers again raises no incident; one still missing does',
  (select string_agg(p, ',' order by p) from app.heal_signals(now()) x, jsonb_array_elements_text(x.evidence -> 'paths') p where x.source = 'gsc' and p like '/req1176/%'), '/req1176/still');
update app.gsc_url_inspection set last_crawl = now() + interval '1 hour' where path = '/req1176/google';
select test.ok('12 and it does again when Google meets it missing later',
  exists (select 1 from app.heal_signals(now()) x where x.source = 'gsc' and x.evidence -> 'paths' @> '["/req1176/google"]'));
insert into app.gsc_url_inspection (path, state, bucket, last_crawl, inspected_at) values ('/req1176/busy', 'Server error (5xx)', 'other', now() - interval '1 day', now());
create temp table _g079 as select coalesce(max(x.evidence ->> 'count')::int, 0) n from app.heal_signals(now()) x where x.source = 'gsc' and x.key = 'server_error';
select test.ok('12 REQ-079 a stored 5xx is handed to the live check too', app.gsc_missing_paths() @> '["/req1176/busy"]');
select app.gsc_live_store('["/req1176/busy"]');
select test.eq('12 REQ-079 a stored 5xx that answers again is no open incident',
  (select n from _g079) - coalesce((select max(x.evidence ->> 'count')::int from app.heal_signals(now()) x where x.source = 'gsc' and x.key = 'server_error'), 0), 1);
-- REQ-079 (8042): the recrawl list holds what Google still has as an error and that answers now, with a steady date
insert into app.gsc_url_inspection (path, state, bucket, last_crawl, inspected_at) values
  ('/req1176/blocked', 'Blocked by robots.txt', 'other', now() - interval '20 days', now()),
  ('/req1176/down', 'Server error (5xx)', 'other', now() - interval '20 days', now()),
  ('/req1176/fine', 'Submitted and indexed', 'indexed', now() - interval '20 days', now());
select test.ok('12 REQ-079 a blocked page is asked again too', app.gsc_missing_paths() @> '["/req1176/blocked"]');
update app.gsc_url_inspection set live_ok_at = null, last_crawl = now() - interval '20 days' where path = '/req1176/busy';
select app.gsc_live_store('["/req1176/blocked", "/req1176/busy", "/req1176/fine"]', now() - interval '2 days');
select app.gsc_live_store('["/req1176/blocked"]');
select test.eq('12 REQ-079 the recrawl list: the answering error pages only, dated when first seen answering',
  (select string_agg(format('%s|%s', x ->> 'path', (x ->> 'lastmod')::timestamptz < now() - interval '1 day'), ' ' order by x ->> 'path')
     from jsonb_array_elements(public.sitemap_recrawl()) x where x ->> 'path' like '/req1176/%'), '/req1176/blocked|t /req1176/busy|t');
update app.gsc_url_inspection set last_crawl = now() + interval '1 hour' where path = '/req1176/busy';
select test.ok('12 REQ-079 a page Google has read since is off the list', not public.sitemap_recrawl() @> '[{"path": "/req1176/busy"}]');
select test.ok('12 REQ-079 the recrawl list is the server''s only',
  not has_function_privilege('anon', 'public.sitemap_recrawl()', 'execute') and has_function_privilege('service_role', 'public.sitemap_recrawl()', 'execute'));
delete from app.gsc_url_inspection where path like '/req1176/%';

-- ================================================================ 13. REQ-1188, REQ-1182 (7430): the weekly AI answer check and the bot visits through the connector
select test.mk_user('req1188_adm', 'admin', null);
create function test.r1188(p_tool text, p jsonb default '{}') returns jsonb language sql as $$
  select app.api_call(encode(sha256(convert_to('cc_live_r1188_key', 'UTF8')), 'hex'), p_tool, p, 'test') $$;
select app.api_key_create(test.id('req1188_adm'), test.id('req1188_adm'), 'Agent', array['admin:read', 'admin:write'], encode(sha256(convert_to('cc_live_r1188_key', 'UTF8')), 'hex'), 'cc_live_r118_');
create temp table _pv1188 as select test.r1188('record_ai_answers', '{"engine": "brave", "day": "2026-12-23", "cited": [3, 7], "checked": 10}') r;
select test.eq('13 the preview records nothing', (select count(*)::int from app.ai_answer_checks where engine = 'brave' and checked_on = date '2026-12-23'), 0);
select test.eq('13 the confirmed run is taken',
  test.r1188('record_ai_answers', (select '{"engine": "brave", "day": "2026-12-23", "cited": [3, 7], "checked": 10, "confirm": true}'::jsonb || jsonb_build_object('preview_id', r #>> '{result,preview_id}') from _pv1188)) ->> 'ok', 'true');
select test.eq('13 and recorded, only the questions asked',
  (select count(*) || '|' || string_agg(prompt_no::text, ',' order by prompt_no) filter (where cited) from app.ai_answer_checks where engine = 'brave' and checked_on = date '2026-12-23'), '10|3,7');
select test.eq('13 a run that does not say what was asked is refused: no false "not cited" rows',
  (select string_agg(coalesce(test.r1188('record_ai_answers', a) ->> 'ok', 'null'), ',') from (values
    ('{"engine": "brave", "cited": []}'::jsonb), ('{"engine": "brave", "checked": 10}'), ('{"engine": "brave", "cited": [11], "checked": 10}'),
    ('{"engine": "brave", "cited": [], "checked": 31}'), ('{"engine": "brave", "cited": [], "checked": 3, "day": "2099-01-01"}')) v(a)), 'false,false,false,false,false');
insert into app.ai_bot_minutes (minute, bot, hits, e5xx, e4xx) values (now() - interval '1 hour', 'Req1188Bot', 5, 1, 1) on conflict do nothing;
select test.eq('13 ai_answers shows the visits of a bot and its good answers',
  (select x ->> 'ok' from jsonb_array_elements(test.r1188('ai_answers') #> '{result,bots_7_days}') x where x ->> 'bot' = 'Req1188Bot'), '3');
delete from app.ai_bot_minutes where bot = 'Req1188Bot';
delete from app.ai_answer_checks where checked_on = date '2026-12-23' and engine = 'brave';

-- ================================================================ 14. REQ-1348 (7553): a wrong field job cancelled or taken off its person through the connector, previewed first
select test.mk_user('r1348_fay', 'field');
select test.mk_owner('r1348_own');
select test.mk_renter('r1348_ren');
select test.mk_vehicle('R1348', 'r1348_own');
select test.mk_booking('CC-R1348', 'R1348', 'r1348_ren', '2031-03-02 10:00', '2031-03-05 10:00', 'confirmed');
create temp table _j1348 as select v.n, app.create_field_job(v.kind, test.id('vehicle:R1348'), (v.at || ' America/Toronto')::timestamptz, test.id('req1188_adm'), v.bk, null) id
  from (values ('off', 'handover', '2031-03-02 10:00', test.id('booking:CC-R1348')), ('cancel', 'detail', '2031-03-07 10:00', null), ('started', 'detail', '2031-03-08 10:00', null)) v(n, kind, at, bk);
create function test.j1348(p_n text) returns uuid language sql as $$ select id from _j1348 where n = p_n $$;
update field_jobs set assigned_to = test.id('r1348_fay'), shift_pinned = true where id in (select id from _j1348);
create function test.told1348(p_n text) returns bigint language sql as $$
  select count(*) from app_events where code = 'staff_field_job_changed' and entity_id = test.j1348(p_n) $$;
create temp table _pv1348 as select v.n, v.tool, v.a, test.r1188(v.tool, v.a) r from (values
  ('off', 'unassign_field_job', jsonb_build_object('id', test.j1348('off'), 'reason', 'Wrong person', 'tell', true)),
  ('cancel', 'cancel_field_job', jsonb_build_object('id', test.j1348('cancel'), 'reason', 'Booked twice')),
  ('quiet', 'unassign_field_job', jsonb_build_object('id', test.j1348('cancel')))) v(n, tool, a);
select test.ok('14 the preview names the job, the booking, the time, who holds it and who is told',
  (select r #>> '{result,before,booking_number}' = 'CC-R1348' and r #>> '{result,before,time}' = 'Sun, Mar 2 at 10:00 am' and r #>> '{result,before,held_by}' is not null
      and r #>> '{result,would_return,told}' = r #>> '{result,before,held_by}' and r #>> '{result,would_return,summary}' like 'Handover for booking CC-R1348, %' from _pv1348 where n = 'off'),
  (select r::text from _pv1348 where n = 'off'));
select test.eq('14 taken off without tell: the preview says nobody is told', (select r #>> '{result,would_return,told}' from _pv1348 where n = 'quiet'), 'nobody');
select test.eq('14 the previews change nothing', (select string_agg(status || ':' || (assigned_to = test.id('r1348_fay')), ',' order by scheduled_at) from field_jobs where id in (select id from _j1348))
  || ' ' || test.told1348('off') || test.told1348('cancel'), 'scheduled:true,scheduled:true,scheduled:true 00');
create temp table _do1348 as select n, test.r1188(tool, a || jsonb_build_object('confirm', true, 'preview_id', r #>> '{result,preview_id}')) r from _pv1348 where n <> 'quiet';
select test.eq('14 confirmed: one has nobody, the other is cancelled with its reason, and each person is told once',
  (select string_agg(coalesce(status || ':' || (assigned_to is null) || ':' || coalesce(cancel_reason, ''), ''), ',' order by scheduled_at) from field_jobs where id in (test.j1348('off'), test.j1348('cancel')))
  || ' ' || test.told1348('off') || test.told1348('cancel') || ' ' || (select string_agg(r ->> 'ok', ',') from _do1348), 'scheduled:true:,cancelled:false:Booked twice 11 true,true');
update field_jobs set status = 'in_progress', started_at = timestamptz '2031-03-08 10:00 America/Toronto' where id = test.j1348('started');
select test.ok('14 a started, a cancelled, an unheld and an unknown job, and a cancel with no reason, are refused in plain words',
  test.r1188('cancel_field_job', jsonb_build_object('id', test.j1348('started'), 'reason', 'x')) ->> 'error' like '%has started%'
  and test.r1188('unassign_field_job', jsonb_build_object('id', test.j1348('started'))) ->> 'error' like '%has started%'
  and test.r1188('cancel_field_job', jsonb_build_object('id', test.j1348('cancel'), 'reason', 'x')) ->> 'error' like '%already cancelled%'
  and test.r1188('unassign_field_job', jsonb_build_object('id', test.j1348('off'))) ->> 'error' like '%Nobody has this job%'
  and test.r1188('cancel_field_job', '{"id": "nope", "reason": "x"}') ->> 'error' like '%No field job has this id%'
  and test.r1188('cancel_field_job', jsonb_build_object('id', test.j1348('off'), 'reason', ' ')) ->> 'error' like '%Give the reason%');
update field_jobs set status = 'done', completed_at = timestamptz '2031-03-08 11:00 America/Toronto' where id = test.j1348('started');
select test.ok('14 a done job is refused', test.r1188('cancel_field_job', jsonb_build_object('id', test.j1348('started'), 'reason', 'x')) ->> 'error' like '%is done%');
select test.ok('14 the new functions are the server''s only', not has_function_privilege('authenticated', 'app.field_job_fix(uuid, text, jsonb)', 'execute') and not has_function_privilege('anon', 'app.field_job_fix(uuid, text, jsonb)', 'execute'));
-- ================================================================ 14. REQ-1331, REQ-1332, REQ-1334 (7545, 7546): listings, posts, checks and the monthly report
select test.eq('14 the owner''s platforms are listed, those that are not for us say so', (select count(*) || '|' || count(*) filter (where status = 'declined') from web_presence_targets
  where name in ('CarmaCars website', 'Google Business Profile', 'Google Reviews', 'Facebook Page', 'Instagram', 'LinkedIn company page', 'YouTube channel', 'Yelp for Business', 'Trustpilot', 'Tripadvisor for owners',
    'Better Business Bureau', 'Apple Business Connect', 'Bing Places for Business', 'Wikipedia', 'Reddit account', 'Threads', 'Angi', 'Thumbtack', 'Yellow Pages Canada', 'ChatGPT business profile')), '20|3');
select test.eq('14 20 searches with three posts each; every article is under 330 words and every answer says who we are',
  (select count(distinct phrase_no) || '|' || count(*) || '|' || count(*) filter (where channel = 'linkedin' and array_length(regexp_split_to_array(body, '\s+'), 1) >= 330) || '|' || count(*) filter (where channel = 'reddit' and body !~ 'work for CarmaCars')
     from web_presence_targets where kind = 'post'), '20|60|0|0');
insert into web_presence_targets (name, kind, steps, owner_step) values ('Req1334 page', 'directory', 'Test listing, ten letters', false);
create function test.wp(p jsonb) returns jsonb language sql as $$ select app.web_presence_save(test.id('req1188_adm'), p || jsonb_build_object('id', (select id from web_presence_targets where name = 'Req1334 page'))) $$;
select test.throws('14 a listing that is not live cannot be checked', $$select test.wp('{"outcome": "same"}')$$);
select test.wp('{"outcome": "live", "live_url": "https://example.test/carma"}');
select test.throws('14 a problem needs its reason', $$select test.wp('{"outcome": "differs"}')$$);
select test.wp('{"outcome": "differs", "note": "The old phone number"}');
select test.eq('14 a wrong listing is a To do on the website list', (select queue || '|' || status from tasks where dedupe_key = 'web_presence_fix:' || (select id from web_presence_targets where name = 'Req1334 page')), 'tech|open');
update web_presence_targets set checked_at = now() - interval '8 days' where name = 'Req1334 page';
select test.ok('14 the page is due again after a week', app.presence_check_due() -> 'pages' @> '[{"url": "https://example.test/carma"}]');
select app.presence_check_store(jsonb_build_array(jsonb_build_object('id', (select id from web_presence_targets where name = 'Req1334 page'), 'result', 'unreadable')));
select test.eq('14 a page nobody could read keeps its last result and is not asked again the same week',
  (select check_result || '|' || (app.presence_check_due() -> 'pages' @> '[{"url": "https://example.test/carma"}]') from web_presence_targets where name = 'Req1334 page'), 'differs|false');
select app.presence_check_store(jsonb_build_array(jsonb_build_object('id', (select id from web_presence_targets where name = 'Req1334 page'), 'result', 'same')));
select test.eq('14 the server''s read never overrules a person who found the details wrong', (select check_result from web_presence_targets where name = 'Req1334 page'), 'differs');
select test.wp('{"outcome": "same"}');
select test.eq('14 a later check that finds it right closes the To do', (select status from tasks where dedupe_key = 'web_presence_fix:' || (select id from web_presence_targets where name = 'Req1334 page')), 'done');
-- the monthly report: a link made, one lost, a site that sent a visitor (never a search engine or us)
update web_presence_log set created_at = '2031-02-10 15:00+00' where target_id = (select id from web_presence_targets where name = 'Req1334 page') and outcome = 'live';
insert into web_presence_log (week_of, target_id, outcome, created_at) select '2031-02-10', id, 'gone', '2031-02-20 15:00+00' from web_presence_targets where name = 'Req1334 page';
insert into visitor_sessions (id, visitor_id, started_at, referrer) select gen_random_uuid(), gen_random_uuid(), '2031-02-12 15:00+00', r from unnest(array['www.req1334-blog.test', 'www.google.ca', 'carmacars.ca']) r;
insert into app.gsc_image_daily (day, clicks, impressions) values ('2031-02-11', 2, 90) on conflict (day) do nothing;
select app.job_web_presence_month('2031-03-01 14:00+00');
select app.job_web_presence_month('2031-03-02 14:00+00');
select test.eq('14 the month''s report: made, lost, the sites that sent visitors, image search',
  (select concat_ws('|', report #>> '{made,0,name}', report #>> '{lost,0}', report ->> 'sites', report ->> 'image_impressions') from web_presence_months where month = '2031-02-01'), 'Req1334 page|Req1334 page|[["req1334-blog.test", 1]]|90');
select test.eq('14 one To do for the report', (select count(*)::int from tasks where dedupe_key = 'web_presence_month:2031-02-01'), 1);
-- the connector
select test.eq('14 the connector shows one search''s posts and the words to paste',
  (select jsonb_array_length(r #> '{result,posts}') || '|' || (r #>> '{result,details,0,0}') from test.r1188('web_presence', '{"phrase": 4}') r), '3|Name');
create temp table _wp as select jsonb_build_object('id', (select id from web_presence_targets where name = 'Req1334 page'), 'outcome', 'gone', 'note', 'Removed') a;
select test.eq('14 a check through the connector: the preview changes nothing, the confirmed call records it',
  (select (select check_result from web_presence_targets where name = 'Req1334 page') || '|' || (test.r1188('record_web_presence', a || jsonb_build_object('confirm', true, 'preview_id', test.r1188('record_web_presence', a) #>> '{result,preview_id}')) ->> 'ok') from _wp), 'same|true');
select test.eq('14 and it is recorded', (select check_result from web_presence_targets where name = 'Req1334 page'), 'gone');
select test.eq('14 the renter searches: a run with a number that was not asked is refused, a good one is kept',
  (select coalesce(test.r1188('record_phrase_answers', '{"engine": "google", "named": [12], "checked": 10}') ->> 'ok', 'null') || '|' ||
          (app.web_phrase_run(test.id('req1188_adm'), '{"engine": "google", "named": [2], "checked": 10, "day": "2026-12-23"}') ->> 'searches')), 'false|10');
select test.eq('14 the page shows it', (select e -> 'named' ->> 'google' from jsonb_array_elements(app.web_presence_read(test.id('req1188_adm')) -> 'phrases') e where e ->> 'no' = '2'), 'true');
delete from web_phrase_answers where checked_on = date '2026-12-23';
delete from web_presence_months where month = '2031-02-01';
delete from app.gsc_image_daily where day = '2031-02-11';
delete from visitor_sessions where started_at = '2031-02-12 15:00+00';
delete from tasks where dedupe_key = 'web_presence_month:2031-02-01' or dedupe_key = 'web_presence_fix:' || (select id from web_presence_targets where name = 'Req1334 page');
delete from web_presence_targets where name = 'Req1334 page';

-- folded here (test budget): REQ-1467, 7865: a milestone of visitors at once or of requests in a day is told to Admin once.
delete from milestone_hits where true;
select test.mk_user('ms_admin', 'admin');
-- a day of its own, far from any other test's sessions
create function pg_temp.t(p_after interval default '0') returns timestamptz language sql as $$ select timestamptz '2028-03-07 14:00 America/Toronto' + p_after $$;
create function pg_temp.visitors(p_n integer, p_tag text, p_exclude text default null) returns void language sql as $$
  insert into visitor_sessions (id, visitor_id, started_at, last_seen_at, exclude_reason)
  select gen_random_uuid(), test.id('vis:' || p_tag || g), pg_temp.t('-1 minute'), pg_temp.t(), p_exclude from generate_series(1, p_n) g $$;
create function pg_temp.told() returns text language sql as $$ select coalesce(string_agg(metric || ':' || step, ' ' order by metric, step), '') from milestone_hits where day = date '2028-03-07' $$;

select pg_temp.visitors(9, 'a'); select pg_temp.visitors(5, 'bot', 'bot');
select test.eq('bots are not visitors', (app.counts_now(pg_temp.t()) ->> 'live_now')::integer, 9);
select test.eq('below the first step nobody is told', app.job_milestones(pg_temp.t()), 0);
select pg_temp.visitors(1, 'b');
select test.eq('the tenth is told', app.job_milestones(pg_temp.t()), 1);
select test.eq('once', app.job_milestones(pg_temp.t('30 seconds')), 0);
select pg_temp.visitors(45, 'c');
select test.eq('a jump past 25 and 50 is one message', app.job_milestones(pg_temp.t('1 minute')), 1);
select test.eq('at the highest step', pg_temp.told(), 'live:10 live:50');
select test.ok('the words', exists (select 1 from app_events where payload ->> 'rule' = 'win_visitors_live' and payload ->> 'alert_title' = 'Milestone: 50 visitors on the site at once' and payload ->> 'alert_body' = '55 people are on the site now.'));
update visitor_sessions set ended_at = pg_temp.t() where visitor_id in (select test.id('vis:c' || g) from generate_series(1, 45) g);
select test.eq('a smaller crowd later the same day is not told again', app.job_milestones(pg_temp.t('2 minutes')), 0);

select test.mk_owner('ms_own'); select test.mk_vehicle('ms_car', 'ms_own'); select test.mk_renter('ms_ren');
do $$ begin
  for i in 1..10 loop
    perform test.mk_booking('CC-MS' || i, 'ms_car', 'ms_ren', '2028-04-' || lpad((i * 2)::text, 2, '0') || ' 10:00', '2028-04-' || lpad((i * 2 + 1)::text, 2, '0') || ' 10:00',
      'cancelled', null, 'standard', null, '2028-03-07 09:00');
  end loop;
end $$;
select test.eq('ten requests made today', (app.counts_now(pg_temp.t('3 minutes')) ->> 'requests_today')::integer, 10);
select test.eq('are told', app.job_milestones(pg_temp.t('3 minutes')), 1);
select test.eq('and yesterday''s do not count tomorrow', (app.counts_now(pg_temp.t('1 day')) ->> 'requests_today')::integer, 0);
select test.ok('signed-in people cannot call it', not has_function_privilege('authenticated', 'public.business_counts()', 'execute') and not has_function_privilege('anon', 'public.business_counts()', 'execute'));

-- ================================================================ 15. REQ-1512: one search has one page (7916), and the search week (7917)
insert into seo_pages (slug, kind, name, facts, copy) values ('r1512-pearson', 'location', 'R1512 Pearson (YZQ)', '{"airport_code": "YZQ"}', '{"h1": "x"}'), ('r1512-off', 'location', 'R1512 Off', '{}', '{"h1": "x"}') on conflict do nothing;
insert into seo_pages (slug, kind, name, copy) values ('toronto', 'location', 'Toronto', '{"h1": "x"}'), ('suv', 'use', 'SUV rental', '{"h1": "x"}'), ('monthly', 'use', 'Monthly', '{"h1": "x"}') on conflict (slug) do update set is_active = true, copy = excluded.copy;
insert into seo_pages (slug, kind, name, copy) values ('luxury', 'use', 'Luxury', '{}') on conflict (slug) do update set copy = '{}';
insert into places (kind, slug, name, country, is_active, region_id, lat, lng, population, iata)
  select v.k, v.slug, v.name, 'CA', true, (select id from place_regions where code = 'CA-ON'), 43.7, -79.4, v.pop, v.iata
    from (values (5, 'toronto-on', 'Toronto', 2700000, null), (6, 'toronto-small-on', 'Toronto', 10, null), (7, 'yzq-airport', 'R1512 Airport', null, 'YZQ'), (5, 'r1512-off-on', 'R1512 Off', 5, null),
                 (5, 'r1512-town-on', 'R1512 Town', 900000, null)) v(k, slug, name, pop, iata) on conflict do nothing;
select app.places_link_landings();
select test.eq('15 a place gets its landing page by its name or airport code, the larger place first, and keeps its own slug',
  (select string_agg(slug || '=' || landing_slug, ' ' order by slug) from places where landing_slug in ('toronto', 'r1512-pearson', 'r1512-off')), 'r1512-off-on=r1512-off toronto-on=toronto yzq-airport=r1512-pearson');
update seo_pages set is_active = false where slug = 'r1512-off';
select test.eq('15 a landing page switched off lets its place go at once (the trigger)', (select landing_slug from places where slug = 'r1512-off-on'), null);
create function test.hub_to(p_term text, p_place text) returns text language sql stable as $$
  select case when h is null then 'none' else coalesce('to ' || (h ->> 'redirect'), 'page ' || (h ->> 'path')) end from (select app.public_place_hub('rental', p_term, p_place) h) x $$;
select test.eq('15 the second address of a place, a term or an airport moves to the one page; the landing page still reads its place',
  concat_ws(' | ', test.hub_to('car-rental', 'toronto-on'), test.hub_to('rent-a-car', 'toronto-on'), test.hub_to('suv-rental', 'toronto-on'), test.hub_to('suv-rental', 'toronto'), test.hub_to('car-rental', 'yzq-airport'),
            test.hub_to('suv-rental', 'r1512-pearson'), test.hub_to('car-rental', 'toronto')),
  'to /car-rental/toronto | to /car-rental/toronto | to /car-rental/suv | to /car-rental/suv | to /car-rental/r1512-pearson | to /car-rental/suv-rental/yzq-airport | page /car-rental/toronto');
select test.eq('15 another search keeps its own page, and so does a place or term with no landing page or one not written yet',
  concat_ws(' | ', test.hub_to('car-subscription', 'toronto-on'), test.hub_to('suv-rental', 'yzq-airport'), test.hub_to('car-rental', 'r1512-off-on'), test.hub_to('car-rental', 'r1512-town-on'), test.hub_to('luxury-car-rental', 'toronto-on')),
  'page /car-rental/car-subscription/toronto-on | page /car-rental/suv-rental/yzq-airport | page /car-rental/r1512-off-on | page /car-rental/r1512-town-on | page /car-rental/luxury-car-rental/toronto-on');
-- 8044: the electric and rideshare pages take their search in Toronto; hybrid, another search, keeps its page, and so does any other town
insert into seo_pages (slug, kind, name, copy) values ('electric', 'use', 'Electric', '{"h1": "x"}'), ('rideshare', 'use', 'Rideshare', '{"h1": "x"}') on conflict (slug) do update set is_active = true, copy = excluded.copy;
select test.eq('15 electric and Uber rentals in Toronto have one page each',
  concat_ws(' | ', test.hub_to('electric-car-rental', 'toronto-on'), test.hub_to('uber-rental-car', 'toronto-on'), test.hub_to('hybrid-car-rental', 'toronto-on'), test.hub_to('electric-car-rental', 'r1512-town-on')),
  'to /car-rental/electric | to /car-rental/rideshare | page /car-rental/hybrid-car-rental/toronto-on | page /car-rental/electric-car-rental/r1512-town-on');
select test.ok('15 a landing page switched off: its address, still linked, answers with the place''s own page',
  test.hub_to('car-rental', 'r1512-off') = 'none' and app.place_hub_link('rental', 'car-rental', (select p from places p where slug = 'r1512-off-on')) = '/car-rental/r1512-off-on');
select test.eq('15 no page links to a second address: the related links and the places around name the one page',
  (select concat_ws(' | ', (select x ->> 'path' from jsonb_array_elements(h -> 'related_terms') x where x ->> 'slug' = 'suv-rental'), h -> 'term' ->> 'landing_path', h -> 'place' ->> 'landing_slug')
     from (select app.public_place_hub('rental', 'car-rental', 'toronto') h) y), '/car-rental/suv | /car-rental/toronto | toronto');
select test.eq('15 the base page of a place has its facts beside the redirect (the website before this release, the tracker install page)',
  (select format('%s|%s', h -> 'place' ->> 'name', h ->> 'redirect') from (select app.public_place_hub('rental', 'car-rental', 'toronto-on') h) y), 'Toronto|/car-rental/toronto');
select test.eq('15 the landing pages say which place they are', (select l ->> 'place_slug' from jsonb_array_elements(app.public_seo_links()) l where l ->> 'slug' = 'toronto'), 'toronto-on');
select app.sitemap_ring_refresh();
select app.sitemap_priority_refresh();
select test.eq('15 no sitemap lists a second address, and the other pages of the place stay in',
  (select string_agg(distinct path, ' ' order by path) from (select path from app.sitemap_priority_cache
     union select e ->> 'path' from generate_series(1, 1 + (select max(id) from places) / (select place_sitemap_file_urls from app.settings())) g, unnest(array['car-rental', 'suv-rental', 'car-subscription']) t,
       jsonb_array_elements(public.place_sitemap('rental', t, g)) e) x
    where path in ('/car-rental/toronto-on', '/car-rental/suv-rental/toronto-on', '/car-rental/yzq-airport', '/car-rental/car-subscription/toronto-on', '/car-rental/suv-rental/yzq-airport')),
  '/car-rental/car-subscription/toronto-on /car-rental/suv-rental/yzq-airport');
select test.eq('15 a place with no landing page keeps all its rental pages in both lists (7933)',
  (select string_agg(path, ' ' order by path) from app.sitemap_priority_cache where path in ('/car-rental/r1512-town-on', '/car-rental/suv-rental/r1512-town-on')) || ' | ' ||
  (select string_agg(distinct e ->> 'path', ' ' order by e ->> 'path') from generate_series(1, 1 + (select max(id) from places) / (select place_sitemap_file_urls from app.settings())) g, unnest(array['car-rental', 'suv-rental']) t,
     jsonb_array_elements(public.place_sitemap('rental', t, g)) e where e ->> 'path' like '%/r1512-town-on'),
  '/car-rental/r1512-town-on /car-rental/suv-rental/r1512-town-on | /car-rental/r1512-town-on /car-rental/suv-rental/r1512-town-on');

-- 7933: fewer pages offered to Google is one To do, told once
select app.sitemap_rows_refresh();
-- REQ-367 (8053): a second run with nothing new touches no row (a lock on a row also goes to the log: it shows as xmax)
select app.sitemap_priority_refresh(); select app.sitemap_priority_refresh(); select app.vehicle_sitemap_files_refresh(); select app.vehicle_sitemap_files_refresh(); select app.sitemap_rows_refresh();
select test.ok('REQ-367 the sitemap lists are filled, and an unchanged row is not touched again', (select count(*) > 0 and bool_and(xmax::text = '0') from app.sitemap_priority_cache)
  and (select count(*) > 0 and bool_and(xmax::text = '0') from app.sitemap_rows_cache) and not exists (select 1 from app.vehicle_sitemap_paths_cache where xmax::text <> '0'));
update app.sitemap_priority_cache set sort = -1 where path = '/car-rental/suv-rental/r1512-town-on'; delete from app.sitemap_rows_cache where path = (select min(path) from app.sitemap_rows_cache);
create temp table r367 as select count(*) n from app.sitemap_rows_cache; select app.sitemap_priority_refresh(); select app.sitemap_rows_refresh();
select test.ok('REQ-367 a changed row is put right and a missing one comes back', (select min(sort) > 0 from app.sitemap_priority_cache) and (select count(*) from app.sitemap_rows_cache) = (select n + 1 from r367));
select test.eq('15 every kind of list is counted', (select string_agg(family, ',' order by family) from app.sitemap_counts_now() where urls > 0 and family in ('main list', 'site pages: landing', 'place pages: rental', 'place pages: sale')),
  'main list,place pages: rental,place pages: sale,site pages: landing');
insert into app.sitemap_counts values ('2031-02-10', 'r1512 gone', 1000), ('2031-02-10', 'r1512 few', 9);
select test.eq('15 a kind of page gone from the lists is told, a few pages are not', app.job_sitemap_counts('2031-02-11 15:00+00'), 'fell: r1512 gone went from 1000 to 0.');
-- the better days stay in the window for a week: the same fall is not told again on any of them, nor after
select app.job_sitemap_counts('2031-02-11 15:00+00'::timestamptz + g * interval '6 hours') from generate_series(1, 40) g;
select test.eq('15 and it is one To do, however often it is checked', (select count(*) from tasks where dedupe_key like 'sitemap_fall:%'), 1::bigint);
insert into app.sitemap_counts values ('2031-02-24', 'r1512 gone', 500);
select test.eq('15 a new fall is told again', app.job_sitemap_counts('2031-02-25 15:00+00'), 'fell: r1512 gone went from 500 to 0.');

-- the week: no figures is a fault; then a good week, a fall, and a second run on the same Monday
delete from app.gsc_page_query; delete from app.gsc_url_inspection; delete from web_phrase_answers; delete from app.ai_answer_checks;
select app.job_seo_week('2031-03-03 14:40+00');
select test.eq('15 a week with no figures is a To do, not a calm week',
  (select format('%s|%s', cardinality(falls), (select count(*) from tasks where dedupe_key = 'seo_week:2031-03-03' and queue = 'admin')) from seo_weeks where week_of = '2031-03-03'), '3|1');
select app.gsc_pages_store(jsonb_build_object('window_end', '2031-03-07', 'rows', (select jsonb_agg(jsonb_build_object('kind', 'query', 'key', 'suv rental ' || g, 'clicks', 2, 'impressions', 20, 'position', 5)) from generate_series(1, 20) g)
  || '[{"kind": "query", "key": "carma cars toronto", "clicks": 90, "impressions": 200, "position": 1}]'));
select app.gsc_urls_store((select jsonb_agg(jsonb_build_object('path', '/car-rental/r1512-' || g, 'state', 'x', 'bucket', 'indexed', 'core', g <= 30)) from generate_series(1, 40) g));
update app.gsc_url_inspection set inspected_at = '2031-03-09' where true;
insert into web_phrase_answers (checked_on, engine, phrase_no, named) select date '2031-03-08', 'chatgpt', g, g <= 5 from generate_series(1, 20) g;
select app.job_seo_week('2031-03-10 14:40+00');
select test.eq('15 a good week: our name apart from other searches, main pages only, AI answers named and asked, and no To do',
  (select format('%s|%s|%s|%s of %s|%s|%s', name_clicks, other_clicks, other_page_one, main_indexed, main_checked, ai #>> '{renter chatgpt,named}', cardinality(falls)) from seo_weeks where week_of = '2031-03-10'), '90|40|20|30 of 30|5|0');
update app.gsc_page_query set window_end = '2031-03-14', clicks = 1, impressions = 5, position = 30 where key like 'suv%';
update app.gsc_url_inspection set inspected_at = '2031-03-16', bucket = case when path ~ '-[12]?[0-9]$' then bucket else 'crawled' end where core;
update app.gsc_url_inspection set bucket = 'crawled' where path in (select '/car-rental/r1512-' || g from generate_series(1, 8) g);
insert into web_phrase_answers (checked_on, engine, phrase_no, named) select date '2031-03-15', 'chatgpt', g, g <= 1 from generate_series(1, 20) g;
select app.job_seo_week('2031-03-17 14:40+00');
select test.eq('15 each figure that fell is named in one To do', (select format('%s|%s', cardinality(falls), falls[1]) from seo_weeks where week_of = '2031-03-17'), '5|Clicks from searches without our name went from 40 to 20 (28 days).');
insert into seo_weeks (week_of, window_end, other_clicks, main_checked) select date '2032-01-05' + 7 * g, date '2032-01-02' + 7 * g, 100 - 11 * g, 30 from generate_series(0, 4) g;
update app.gsc_page_query set window_end = '2032-02-06', clicks = 2 where key like 'suv%';
select app.job_seo_week('2032-02-09 14:40+00');
select test.ok('15 a slow fall is seen: each week is compared with the one four weeks before', (select 'Clicks from searches without our name went from 89 to 40 (28 days).' = any (falls) from seo_weeks where week_of = '2032-02-09'));
select test.eq('15 a second run on the same Monday adds nothing', app.job_seo_week('2031-03-17 20:00+00') || '|' || (select count(*) from tasks where dedupe_key = 'seo_week:2031-03-17'), 'already stored|1');
select test.throws('15 only an Admin reads the weeks', format('select public.server_seo_weeks(%L)', test.id('crawl_sales')));
-- REQ-1540 (7966): indexed and not, by kind of page with the reason
select test.eq('15 the week keeps what Google has and has not by kind of page', (select format('%s|%s|%s', pages -> 0 ->> 'kind', pages -> 0 ->> 'checked', (pages -> 0 ->> 'indexed')::int + (pages -> 0 ->> 'read_not_kept')::int) from seo_weeks where week_of = '2031-03-17'), 'Car rental by city|40|40');
select test.eq('15 each address has its kind', (select string_agg(app.page_type(p), '|' order by n) from unnest(array['/', '/cars/kia', '/cars/kia/soul', '/cars/kia/soul/2021', '/cars/kia/soul/2021/ajax-on', '/car-rental/suv-rental/barrie', '/buy/kia', '/t/suv-rental/kia', '/trackers/install/ajax']) with ordinality x(p, n)),
  'Site pages|Our cars and makes|Models|Model years|Trims, and cars by place and colour|Services by place|Buying and owning|Cars by search term|Partners and trackers');
select test.throws('15 only an Admin reads the kinds', format('select public.server_gsc_page_types(%L)', test.id('crawl_sales')));

-- ================================================================ 16. REQ-1522 (7936): only the strong pages, and back
insert into place_regions (code, country, name, is_enabled) values ('US-NY', 'US', 'New York', true), ('CA-ON', 'CA', 'Ontario', true) on conflict (code) do update set is_enabled = true;
insert into places (kind, slug, name, country, is_active, region_id, lat, lng, population)
  select v.k, 'r1522-' || v.slug, 'R1522 ' || v.slug, left(v.r, 2), true, (select id from place_regions where code = v.r), v.lat, v.lng, v.pop
    from (values (5, 'city', 'CA-ON', 43.6, -79.6, 800000), (5, 'village', 'CA-ON', 43.6, -79.6, 12), (5, 'near', 'CA-ON', 44.1, -79.4, 11), (5, 'far-city', 'CA-ON', 48.4, -89.2, 9000000), (5, 'new-york', 'US-NY', 40.7, -74.0, 8000000), (2, 'state', 'US-NY', 42.9, -75.5, 19000000),
                 (6, 'streets', 'CA-ON', 43.6, -79.6, 700000), (7, 'airport', 'CA-ON', 43.6, -79.6, null), (7, 'far-airport', 'CA-ON', 48.4, -89.2, null)) v(k, slug, r, lat, lng, pop);
select test.eq('16 REQ-1540 (7970): the make pages name the bigger towns we deliver to, never one out of reach, each with its page, distance and fee rule',
  (select format('%s|%s|%s', string_agg(substr(x ->> 'name', 7), ' ') filter (where x ->> 'name' ~ '^R1522'), bool_and(x ->> 'path' ~ '^/car-rental/' and (x ->> 'km')::numeric >= 0 and x ? 'fee_cents'), count(*) <= 40) from jsonb_array_elements(public.delivery_towns(40)) x), 'city village near|t|t');
-- the fee a place page names is the fee of a quote to the same point, near us (inside the km the base fee includes) and far
create temp table r1540_base as select pg_get_functiondef('app.place_base_delivery_cents()'::regprocedure) d;
create or replace function app.place_base_delivery_cents() returns bigint language sql stable security definer set search_path = public, app, pg_temp as $$ select 7500::bigint $$;
select test.eq('16 REQ-1540 (7970): a place page names the delivery fee a renter is quoted, near and far',
  (select string_agg(app.place_delivery(p) ->> 'fee_from_cents', '|' order by p.slug) from places p where p.slug in ('r1522-city', 'r1522-near')),
  (select string_agg((round(least(greatest(7500 + (app.delivery_fee(null, 'pickup', jsonb_build_object('kind', 'delivery', 'lat', p.lat, 'lng', p.lng)) ->> 'distance_cents')::bigint, coalesce(s.delivery_min_cents, 0)),
     coalesce(s.delivery_max_cents, 1000000000))::numeric / s.delivery_round_cents) * s.delivery_round_cents)::bigint::text, '|' order by p.slug) from places p, app.settings() s where p.slug in ('r1522-city', 'r1522-near')));
do $$ begin execute (select d from r1540_base); end $$;
-- a hundred towns bigger than the village fill the count of cities
insert into places (kind, slug, name, country, is_active, region_id, lat, lng, population)
  select 5, 'r1522-town-' || g, 'R1522 Town ' || g, 'CA', true, (select id from place_regions where code = 'CA-ON'), 43.6, -79.6, 1000 + g from generate_series(1, 100) g;
delete from app.gsc_page_query; delete from app.gsc_page_totals; delete from app.search_earned_path;
insert into app.gsc_page_query (kind, key, clicks, impressions, position, window_end) values
  ('page', '/cars/r1522/x/2021/r1522-village', 2, 9, 30, '2031-04-01'), ('page', '/rent-vs-own/r1522/x/2021', 0, 5, 20, '2031-04-01'), ('page', '/buy/r1522', 1, 1, 40, '2031-04-01'),
  ('page', '/rent-vs-own/r1522/y/2021', 0, 4, 2, '2031-04-01'), ('page', '/cars/r1522/x/2021/old-trim', 3, 9, 3, '2031-04-01'), ('page', '/cars/r1522/x', 9, 99, 3, '2031-04-01'),
  ('page', '/car-rental/suv-rental/r1522-new-york', 1, 2, 9, '2031-04-01');
create function test.r1522() returns text language sql stable as $$
  select string_agg(substr(p.slug, 7), ' ' order by p.slug) from places p join place_terms t on t.vertical = 'rental' and t.slug = 'suv-rental'
   where p.slug like 'r1522-%' and p.slug !~ 'town' and app.place_hub_indexable(p, t, false, 0)
     and exists (select 1 from generate_series(1, 1 + (select max(id) from places) / (select place_sitemap_file_urls from app.settings())) g, jsonb_array_elements(public.place_sitemap('rental', 'suv-rental', g)) e where e ->> 'path' like '%/' || p.slug) $$;
create function test.r1522_rest() returns text language sql stable as $$
  select string_agg(substr(p.slug, 7), ' ' order by p.slug) from places p join place_terms t on t.vertical = 'rental' and t.slug = 'suv-rental'
   where p.slug like 'r1522-%' and p.slug !~ 'town' and not app.place_hub_indexable(p, t, false, 0) $$;
update program_settings set search_scope = 'strong';
select app.sitemap_priority_refresh();
select test.eq('16 the strong places: the biggest cities we deliver to and their airports; and a page somebody clicked, wherever it is', test.r1522(), 'airport city new-york');
select test.eq('16 every other place says noindex: a page and its sitemap never differ', test.r1522_rest(), 'far-airport far-city near state streets village');
select test.eq('16 the count of cities is kept', (select count(*) from app.sitemap_ring_place r join places p on p.id = r.place_id where p.kind = 5), 100::bigint);
select test.eq('16 only the tree of cars for rent has files, with no file of cars in a place',
  (select format('%s|%s', v ->> 'trees', v ->> 'tiers') from (select app.vehicle_sitemap_shape_live() v) x), '[""]|0');
select test.eq('16 a page outside the list that people found stays and is listed; a page seen less, an old trim and a page of the list are not noted',
  (select string_agg(c.path, ' ' order by c.path) from app.sitemap_priority_cache c where c.sort >= 950000) || ' = ' || (select string_agg(e, ' ' order by e) from jsonb_array_elements_text(public.search_earned_paths()) e),
  '/buy/r1522 /cars/r1522/x/2021/r1522-village /rent-vs-own/r1522/x/2021 = /buy/r1522 /cars/r1522/x/2021/r1522-village /rent-vs-own/r1522/x/2021');
select test.ok('16 the website alone reads that list', not has_function_privilege('anon', 'public.search_earned_paths()', 'execute') and not has_function_privilege('authenticated', 'public.search_earned_paths()', 'execute'));
select test.eq('16 the list of places does not grow by itself', app.sitemap_ring_tick(now()) ->> 'changed', 'false');
-- the chosen fall makes no To do; a later one does; the decision is asked once, after 8 weeks
delete from app.sitemap_counts; delete from tasks where dedupe_key like 'sitemap_fall:%';
update program_settings set search_scope_since = '2031-05-01 15:00+00';
insert into app.sitemap_counts values ('2031-05-01', 'r1522 thin', 90000);
select test.eq('16 the fall of the switch itself is not told', app.job_sitemap_counts('2031-05-02 15:00+00'), 'no new fall');
insert into app.sitemap_counts values ('2031-05-03', 'r1522 strong', 500);
select test.eq('16 a fall after it is', app.job_sitemap_counts('2031-05-04 15:00+00'), 'fell: r1522 strong went from 500 to 0.');
select app.job_sitemap_counts('2031-06-25 15:00+00');
select test.eq('16 before 8 weeks nobody is asked to decide', (select count(*) from tasks where dedupe_key like 'search_scope_decide:%'), 0::bigint);
select app.job_sitemap_counts(t) from unnest(array['2031-06-26 15:00+00', '2031-06-26 21:00+00']::timestamptz[]) t;
select test.eq('16 after 8 weeks one To do asks for the decision', (select string_agg(dedupe_key || '|' || queue, ' ') from tasks where dedupe_key like 'search_scope_decide:%'), 'search_scope_decide:2031-05-01|admin');
update tasks set status = 'done', completed_at = now() where dedupe_key like 'search_scope_decide:%';
select app.job_sitemap_counts('2031-06-27 15:00+00');
select test.eq('16 a decision made is not asked again', (select count(*) from tasks where dedupe_key like 'search_scope_decide:%'), 1::bigint);
-- a language version of a thin page still opens, and is out of the languages file
select test.ok('16 the language versions of thin pages are still made, and the languages file lists none of them',
  (select coalesce(bool_and(v ->> 'path' !~ '^/t/|^/cars/[^/]+/[^/]+/[^/]+/'), true) from jsonb_array_elements(public.sitemap_languages() -> 'pages') v)
  and pg_get_functiondef('app.vehicle_language_paths_pre6300()'::regprocedure) ~ 's.vpage_term_index or s.search_scope = ''strong''');
select test.ok('16 a file of places with none of the list in it is not named', not exists (select 1 from jsonb_array_elements(public.place_sitemap_files()) f
  where jsonb_array_length(public.place_sitemap(f ->> 'vertical', f ->> 'term', (f ->> 'page')::integer)) = 0 and not exists (select 1 from app.sitemap_ring_place r where (r.place_id - 1) / (select place_sitemap_file_urls from app.settings()) + 1 = (f ->> 'page')::integer)));
-- and back, the way the Admin page saves it: a dated copy of the row (an insert), then a second change on the same day (an update)
update program_settings set effective_from = app.today() - 1 where effective_from = app.today();
select app.admin_save(test.id('crawl_admin'), 'program_settings', '{"key": "current", "values": {"search_scope": "full", "vpage_buy_index": false}}');
select test.eq('16 one switch back: every place and every tree is in search again',
  (select format('%s|%s|%s', coalesce(test.r1522_rest(), 'none'), vpage_place_index and vpage_term_index and vpage_buy_index and vpage_detailing_index and vpage_bodyshop_index, sitemap_place_ring is null) from app.settings()), 'none|t|t');
select test.ok('16 and the list of places is every place at once', (select count(*) from app.sitemap_ring_place) = (select count(*) from places where is_active and kind > 2 and kind <> 8));
select app.admin_save(test.id('crawl_admin'), 'program_settings', '{"key": "current", "values": {"search_scope": "strong", "vpage_buy_index": true}}');
select test.eq('16 and on again from the same form', (select format('%s|%s|%s', test.r1522(), vpage_buy_index, sitemap_place_ring) from app.settings()), 'airport city new-york|f|100');
select app.admin_save(test.id('crawl_admin'), 'program_settings', '{"key": "current", "values": {"search_scope": "full"}}');
update program_settings set vpage_buy_index = false where true;
select test.ok('16 a switch changed by hand is not touched while the scope stays', (select not vpage_buy_index and vpage_term_index from app.settings()));
-- a save of another setting, as the day's first copy and as a change of it, does not make the list of places again: a place taken out stays out
delete from app.sitemap_ring_place where place_id = (select min(place_id) from app.sitemap_ring_place);
create temp table r1522_ring as select count(*) n from app.sitemap_ring_place;
update program_settings set effective_from = app.today() - 2 where effective_from = app.today() - 1;
update program_settings set effective_from = app.today() - 1 where effective_from = app.today();
select app.admin_save(test.id('crawl_admin'), 'program_settings', '{"key": "current", "values": {"vpage_buy_index": true}}');
select app.admin_save(test.id('crawl_admin'), 'program_settings', '{"key": "current", "values": {"vpage_buy_index": false}}');
select test.ok('16 a save of another setting does not make the list of places again',
  exists (select 1 from program_settings where effective_from = app.today()) and (select count(*) from app.sitemap_ring_place) = (select n from r1522_ring));
select app.sitemap_ring_refresh();

-- ================================================================ 17. REQ-1562 (8015): letters to the press and to businesses
select test.eq('17 the release sends nothing: every kind is off, nobody is on the list and no letter is queued',
  (select format('%s|%s|%s', (select count(*) from outreach_kinds where enabled), (select count(*) from outreach_contacts), (select count(*) from notification_outbox where code = 'outreach_letter'))), '0|0|0');
select test.ok('17 the words name nobody at the company and hold no long dash', not exists (select 1 from outreach_kinds k, outreach_stories s where concat_ws(' ', k.letter, k.follow_up, k.subject, k.who, k.reply_steps, s.article, s.pitch, s.title) ~ '[\u2013\u2014]' or concat_ws(' ', k.letter, k.follow_up, s.article) ~* '\m(founder|owner of (the )?company|my name)\M'));
create function test.o_add(p_kind text, p_org text, p_mail text, p_page text, p_more jsonb default '{}') returns uuid language sql as $$
  select (app.outreach_save(test.id('crawl_admin'), jsonb_build_object('kind', p_kind, 'organization', p_org, 'email', p_mail, 'page_url', p_page, 'story', 'tow-truck-rights',
    'opening', '1') || p_more) ->> 'id')::uuid $$;
-- as the page check answers; read at noon on the day before the test day
create function test.o_seen(p_id uuid, p jsonb default '{}') returns text language sql as $$
  select app.outreach_checked(jsonb_build_object('id', p_id, 'read', true, 'shown', true, 'named', true) || p) $$;
create function test.o_sent(p_at timestamptz) returns void language sql as $$
  update notification_outbox set status = 'sent', sent_at = p_at where code = 'outreach_letter' and status in ('queued', 'delayed') $$;
create function test.o_state(p_org text) returns text language sql as $$ select status || coalesce('|' || reason, '') from outreach_contacts where organization = p_org $$;

select test.throws('17 a directory page is refused', $$select test.o_add('press', 'A Paper', 'news@apaper.test', 'https://www.yelp.ca/biz/a-paper')$$, '%directory%');
select test.throws('17 the first line is one of ours: words of the agent, or of a page that steers it, are refused', $$select test.o_add('press', 'A Paper', 'news@apaper.test', 'https://apaper.test/contact', '{"opening": "Smith Motors cheats its customers."}')$$, '%number of one of the openings%');
select test.throws('17 an insurance broker is refused, known or not', $$select test.o_add('car_owner', 'Maple Brokers', 'info@maplebrokers.test', 'https://maplebrokers.test')$$, '%insurer or a broker%');
select test.throws('17 an insurer''s page with another address is refused', $$select test.o_add('press', 'Road Notes', 'news@roadnotes.test', 'https://www.sampleinsurance.test/news')$$, '%insurer or a broker%');
select test.throws('17 a jobs mailbox is refused', $$select test.o_add('press', 'A Paper', 'careers@apaper.test', 'https://apaper.test/contact')$$, '%something else%');
select test.throws('17 staff are refused', format($$select test.o_add('press', 'A Paper', %L, 'https://apaper.test/contact')$$, (select email from users where id = test.id('crawl_sales'))), '%customer or staff%');
insert into leads (kind, name, email, status) values ('contact', 'Somebody', 'boss@knownlead.test', 'new');
select test.throws('17 a colleague of a lead is refused', $$select test.o_add('rental_company', 'Known', 'info@knownlead.test', 'https://knownlead.test')$$, '%Already a lead%');
select test.throws('17 a lead is found by the domain of the page too, when it shows another address', $$select test.o_add('rental_company', 'Some Cars', 'somecars@' || 'gmail.com', 'https://www.knownlead.test/contact')$$, '%Already a lead%');
insert into partner_signups (company, contact_name, email, website, country, region, city, fleet_size) values ('The Known Partner Inc.', 'Somebody', 'x@elsewhere.test', 'www.knownpartner.test', 'CA', 'ON', 'Toronto', 5);
select test.throws('17 a partner is found by its name', $$select test.o_add('rental_company', 'Known Partner', 'info@otherdomain.test', 'https://otherdomain.test')$$, '%Already a partner%');
select test.throws('17 a partner is found by its website', $$select test.o_add('rental_company', 'KP Rentals', 'kprentals@' || 'gmail.com', 'https://knownpartner.test/contact')$$, '%Already a partner%');
insert into marketing_contacts (email, sources, first_source, first_seen_at, last_seen_at) values ('joe@onthelist.test', '{renter}', 'renter', now(), now());
select test.throws('17 somebody of the business is on our marketing list', $$select test.o_add('body_shop', 'On The List', 'info@onthelist.test', 'https://onthelist.test')$$, '%marketing list%');
insert into email_suppressions (email, scope, reason) values ('news@stopped.test', 'marketing', 'unsubscribe');
select test.throws('17 an address on the stop list is refused', $$select test.o_add('press', 'Stopped', 'news@stopped.test', 'https://stopped.test')$$, '%stop list%');
select test.throws('17 an agent or staff cannot switch it on', format($$select app.outreach_settings_save(%L, '{"kind": "press", "enabled": true}')$$, test.id('crawl_sales')), '%Admin does this%');

select test.o_add('press', 'Alpha News', 'news@alpha.test', 'https://alpha.test/contact') as alpha \gset
select test.throws('17 a second address at the same business is refused', $$select test.o_add('press', 'Alpha', 'editor@alpha.test', 'https://alpha.test/team')$$, '%already on the list%');
select test.o_add('press', 'Beta News', 'news@beta.test', 'https://beta.test') as beta \gset
select test.o_add('press', 'Gamma News', 'gammanews@sharedmail.test', 'https://gamma.test') as gamma \gset
select test.o_add('press', 'Delta News', 'news@delta.test', 'https://delta.test') as delta \gset
select test.o_add('press', 'Epsilon News', 'news@epsilon.test', 'https://epsilon.test') as eps \gset
select test.eq('17 only a page that shows the address, without a note against it, makes it ready',
  test.o_seen(:'alpha') || ',' || test.o_seen(:'beta', '{"shown": false}') || ',' || test.o_seen(:'gamma', '{"named": false}') || ',' || test.o_seen(:'delta', '{"refuses": "No solicitation"}') || ',' || test.o_seen(:'eps'), 'ready,held,held,held,ready');
select test.eq('17 a directory''s page for one shop, with the shop''s name and gmail address, is not the shop''s website; its own site is',
  test.o_seen(test.o_add('body_shop', 'Smith Autobody', 'smithautobody@' || 'gmail.com', 'https://sampledirectory.test/biz/smith-autobody')) || '|' || test.o_state('Smith Autobody') || '|' ||
  test.o_seen(test.o_add('body_shop', 'The Jones Autobody Ltd.', 'jonesautobody@' || 'gmail.com', 'https://www.jones-autobody.test/contact', '{"person": "Sam Jones"}'), '{"person": false}') || '|' || coalesce((select person from outreach_contacts where organization = 'The Jones Autobody Ltd.'), 'no name'),
  'held|held|The page is not this business''s own website|ready|no name');
select test.eq('17 a directory that shows its own address is not the shop either', test.o_seen(test.o_add('body_shop', 'Joes Body Shop', 'info@torontoshopfinder.test', 'https://torontoshopfinder.test/shops/joes-body-shop')), 'held');
select test.eq('17 a site whose address carries the name is its own: shortened, accented, hyphened; a town or a trade alone is not',
  (select string_agg(app.outreach_own_site(n, h, s)::text, ',' order by i) from (values (1, 'Jones Auto Body Shop', 'jonesautobody.ca', true), (2, 'Café Déjà Auto', 'www.cafe-deja-auto.ca', true), (3, 'Toronto Star', 'thestar.com', false),
    (4, 'The Toronto Auto Body Ltd.', 'torontoautobody.ca', true), (5, 'Markham Collision Centre', 'markhambusiness.ca', false), (6, 'Jones Auto Body Shop', 'jonesdirectory.ca', true)) v(i, n, h, s)), 'true,true,true,true,false,false');
select test.throws('17 a name in other letters than ours is refused', $$select test.o_add('body_shop', 'Acme Motors ' || chr(1073) || chr(1077), 'info@acme.test', 'https://acme.test')$$, '%plain signs only%');
select test.eq('17 switched off: no page is read, nothing is wanted and the job has no work', (select format('%s|%s|%s', app.outreach_checks_due(), (select coalesce(sum(app.outreach_wanted(kind)), 0) from outreach_kinds), app.server_jobs_due() ? 'outreach') from (select test.o_add('body_shop', 'Waiting Shop', 'info@waitingshop.test', 'https://waitingshop.test')) x), '[]|0|f');
update outreach_contacts set proof_at = '2031-07-07 16:00+00', created_at = '2031-07-07 16:00+00' where status = 'ready';
-- Tue Jul 8 2031, 11:00 in Toronto
select app.outreach_run('2031-07-08 15:00+00');
select test.eq('17 switched off: nothing is sent', (select count(*) from notification_outbox where code = 'outreach_letter'), 0::bigint);
select test.eq('17 switched off: Growth gets no work', (select count(*) from agent_escalations where source_ref like 'outreach:%'), 0::bigint);
select app.outreach_settings_save(test.id('crawl_admin'), '{"kind": "press", "enabled": true, "daily_max": 1}');
update outreach_kinds set enabled_at = '2031-07-08 14:00+00' where kind = 'press';
select app.outreach_run('2031-07-06 15:00+00');
select app.outreach_run('2031-07-08 12:00+00');
select test.eq('17 not on a Sunday, not before the marketing hours', (select count(*) from outreach_messages), 0::bigint);
select app.outreach_run('2031-07-08 15:00+00');
select app.outreach_run('2031-07-08 15:05+00');
select test.eq('17 switched on: one letter that day, as the daily number says, marketing with an unsubscribe',
  (select string_agg(format('%s|%s|%s|%s|%s', to_address, category, status, unsubscribe_token is not null, payload ->> 'consent_reason'), ';') from notification_outbox where code = 'outreach_letter'),
  'news@alpha.test|marketing|queued|t|Alpha News shows this address on its website');
select test.ok('17 the letter holds the line, the article with its source, and no open placeholder',
  (select body ~ 'We are writing because Alpha News publishes news for people' and body ~ 'know-your-rights-when-getting-tow' and body !~ '\{\{' and subject = 'Free article for Alpha News: Your rights when a tow truck arrives after a crash in Ontario' from outreach_messages));
select test.ok('17 the email carries our mailing address, the reason and the unsubscribe',
  (select count(*) filter (where v ->> 'name' in ('company_address', 'unsubscribe_url', 'consent_reason')) = 3 from notification_catalogue, jsonb_array_elements(variables) v where code = 'outreach_letter'));
select test.o_sent('2031-07-08 15:10+00');
select app.outreach_run('2031-07-09 15:00+00');
select test.o_sent('2031-07-09 15:10+00');
select test.eq('17 the next day the next one', (select count(*) from outreach_messages where step = 1), 2::bigint);
select app.outreach_run('2031-07-14 15:00+00');
select test.eq('17 no follow-up before a week', (select count(*) from outreach_messages where step = 2), 0::bigint);
-- Epsilon answers before its follow-up
insert into inbound_emails (message_id, from_address, subject, body, received_at) values ('o-eps0', 'sales@epsilon.test', 'Car for the weekend', 'Do you have an SUV? Please do not email me offers.', '2031-07-14 14:00+00');
select test.eq('17 another person at the company who writes about a rental is no answer to the letter', test.o_state('Epsilon News') || '|' || app.email_suppressed('news@epsilon.test', true), 'sent|false');
delete from inbound_emails where message_id = 'o-eps0';
insert into inbound_emails (message_id, from_address, subject, body, received_at) values ('o-eps', 'writer@epsilon.test', 'RE: Free article for Epsilon News: Your rights when a tow truck arrives after a crash in Ontario', E'Thank you, can we print it?\n\n________________________________\nFrom: CarmaCars <hello@carmacars.ca>\nSent: Tuesday\nUnsubscribe at any time', '2031-07-14 15:00+00');
select test.eq('17 an answer of a colleague stops the follow-up, makes no lead and gets no automatic answer', test.o_state('Epsilon News') || '|' ||
  (app.email_lead_capture('{"from": "writer@epsilon.test", "inbox": "contact", "ref": "o-eps", "subject": "RE: your article", "body": "Thank you, can we print it?"}') ->> 'quiet') || '|' || (select count(*) from leads where email = 'writer@epsilon.test'), 'replied|true|0');
select app.outreach_run('2031-07-15 15:20+00');
select test.o_sent('2031-07-15 15:30+00');
select app.outreach_run('2031-07-16 15:20+00');
select app.outreach_run('2031-07-28 15:20+00');
select test.eq('17 one follow-up to the one who did not answer, then nothing more', (select string_agg(c.organization || m.step, ',' order by m.created_at) from outreach_messages m join outreach_contacts c on c.id = m.contact_id), 'Alpha News1,Epsilon News1,Alpha News2');
-- the answer reaches the Growth agent with what we wrote
select test.mk_user('crawl_agent', 'admin');
update agent_roles set enabled = true, user_id = test.id('crawl_agent') where role in ('growth', 'cs');
select app.agent_sweep('2031-07-14 15:30+00');
select test.ok('17 the answer is for Growth, with our letter', exists (select 1 from agent_escalations where role = 'growth' and source = 'inbox' and detail ~ 'answers our outreach letter' and detail ~ 'Free article for Epsilon News'));
-- the agent is asked to find more, once a working day
select app.outreach_run('2031-07-28 15:40+00');
select app.outreach_run('2031-07-28 15:45+00');
select test.eq('17 Growth is asked for more once a day', (select count(*) from agent_escalations where source_ref = 'outreach:2031-07-28' and role = 'growth'), 1::bigint);
-- "stop" in an answer goes on the stop list for every kind of marketing
insert into inbound_emails (message_id, from_address, subject, body, received_at) values ('o-alpha', 'news@alpha.test', 'Re: Following up', 'Please remove us from your list.', '2031-07-29 15:00+00');
select test.eq('17 asked to stop: on the stop list and closed', test.o_state('Alpha News') || '|' || app.email_suppressed('news@alpha.test', true), 'declined|Asked us to stop, or said no|true');
-- a complaint stops the kind, and what waits is not sent
select test.o_add('press', 'Zeta News', 'news@zeta.test', 'https://zeta.test') as zeta \gset
select test.o_add('press', 'Eta News', 'news@eta.test', 'https://eta.test') as eta \gset
select test.o_seen(:'zeta'), test.o_seen(:'eta');
update outreach_contacts set proof_at = '2031-07-29 16:00+00' where status = 'ready';
update outreach_kinds set daily_max = 5 where kind = 'press';
select app.outreach_run('2031-07-30 14:30+00');
select app.outreach_settings_save(test.id('crawl_admin'), '{"kind": "press", "enabled": false}');
select test.eq('17 switched off: the waiting letter is not sent', (select count(*) from notification_outbox where code = 'outreach_letter' and status in ('queued', 'delayed')), 0::bigint);
select app.outreach_settings_save(test.id('crawl_admin'), '{"kind": "press", "enabled": true}');
update outreach_kinds set enabled_at = '2031-07-08 14:00+00' where kind = 'press';
select app.outreach_run('2031-07-30 15:00+00');
select test.eq('17 switched on again: it goes', (select count(*) from notification_outbox where code = 'outreach_letter' and status in ('queued', 'delayed')), 1::bigint);
insert into email_suppressions (email, scope, reason, created_at) values ('news@epsilon.test', 'all', 'complaint', '2031-07-30 15:10+00');
select app.outreach_run('2031-07-30 15:20+00');
select test.eq('17 one complaint: the kind is off, the waiting letter is not sent and its business can be written to later, an Admin is told',
  (select format('%s|%s|%s|%s', k.enabled, (select count(*) from notification_outbox where code = 'outreach_letter' and status in ('queued', 'delayed')), (select count(*) from outreach_contacts where status = 'ready' and kind = 'press'),
    (select count(*) from tasks where dedupe_key = 'outreach_stopped:press' and status = 'open')) from outreach_kinds k where kind = 'press'), 'f|0|2|1');
-- the last look at the moment of sending. Fri Aug 8 2031
select test.throws('17 all kinds together: 20 a day at most', $$select app.outreach_settings_save(test.id('crawl_admin'), '{"kind": "rental_company", "enabled": true, "daily_max": 12}'), app.outreach_settings_save(test.id('crawl_admin'), '{"kind": "body_shop", "enabled": true, "daily_max": 9}')$$, '%at most 20 letters a day%');
update outreach_kinds set enabled = (kind = 'rental_company'), daily_max = 2, enabled_at = '2031-08-01 14:00+00';
update outreach_contacts set status = 'closed' where status in ('ready', 'sent');
select test.o_seen(test.o_add('rental_company', x || ' Rentals', 'info@' || lower(x) || 'rentals.test', 'https://' || lower(x) || 'rentals.test')) from unnest(array['Uno', 'Dos', 'Tres', 'Quatro']) x;
update outreach_contacts set proof_at = '2031-08-07 16:00+00', created_at = '2031-08-07 16:00+00' where status = 'ready';
select app.outreach_run('2031-08-08 15:00+00'), app.outreach_run('2031-08-08 15:05+00'), app.outreach_run('2031-08-08 15:10+00');
create function test.o_waits() returns text language sql as $$ select string_agg(status || ' ' || to_char(send_after at time zone 'America/Toronto', 'Dy HH24'), ',' order by created_at, id) from notification_outbox where code = 'outreach_letter' and status in ('queued', 'delayed') $$;
-- the marketing maximum holds both until midnight
update notification_outbox set status = 'delayed', send_after = '2031-08-09 04:00+00' where code = 'outreach_letter' and status = 'queued';
select test.eq('17 a letter held on Friday does not leave on Saturday', (select count(*) from app.outbox_claim(20, '2031-08-09 15:00+00') where code = 'outreach_letter') || '|' || test.o_waits(), '0|delayed Mon 10,delayed Mon 10');
select app.outreach_run('2031-08-11 14:30+00');
select test.eq('17 held letters count in the next day''s number: no third one is made', test.o_waits(), 'delayed Mon 10,delayed Mon 10');
update outreach_kinds set daily_max = 1 where kind = 'rental_company';
insert into leads (kind, name, email, status, business_name) select 'contact', 'Somebody', 'x@nowlead.test', 'new', c.organization from outreach_contacts c join outreach_messages m on m.contact_id = c.id join notification_outbox o on o.id = m.outbox_id where o.status = 'delayed' order by o.created_at, o.id limit 1;
select app.outreach_claim_check('2031-08-11 14:30+00');
select test.eq('17 one who became a lead while the letter waited is not written to', (select count(*) from outreach_contacts where kind = 'rental_company' and status = 'held' and reason like 'Already a lead%') || '|' || test.o_waits(), '1|delayed Mon 10');
select test.eq('17 on a working day the letter leaves', (select count(*) from app.outbox_claim(20, '2031-08-11 14:30+00') where code = 'outreach_letter'), 1::bigint);
update notification_outbox set status = 'sent', sent_at = '2031-08-11 14:31+00' where code = 'outreach_letter' and status = 'sending';
update outreach_kinds set daily_max = 2 where kind = 'rental_company';
select app.outreach_run('2031-08-11 15:00+00');
update outreach_kinds set daily_max = 1 where kind = 'rental_company';
select app.outreach_claim_check('2031-08-11 15:00+00');
select test.eq('17 the day''s number is used up: the next letter waits for the next working day', test.o_waits(), 'delayed Tue 10');
update notification_outbox set status_reason = 'held for booking and sign-in email (daily reserve)', send_after = '2031-08-12 04:00+00' where code = 'outreach_letter' and status = 'delayed';
select app.outreach_claim_check('2031-08-11 15:05+00');
select test.eq('17 a letter the email reserve would let go the same day is looked at too', test.o_waits(), 'delayed Tue 10');
update notification_outbox set status = 'failed', status_reason = 'refused' where code = 'outreach_letter' and status = 'delayed';
select app.outreach_run('2031-08-11 21:30+00');
select test.eq('17 a letter that could not be sent is not shown as sent', (select count(*) from outreach_contacts where reason = 'The letter was not sent: refused' and status = 'held'), 1::bigint);
-- only an answer to our letter is read without what it quotes
select test.eq('17 a sentence that begins with From: is not cut off', app.email_own_words(E'Hi\nFrom: Friday I need a car\nThanks'), E'Hi\nFrom: Friday I need a car\nThanks');
select test.ok('17 other emails are read as before', pg_get_functiondef('app.email_no_answer(uuid)'::regprocedure) ~ 'case when \(app\.outreach_of');
-- the company page without a mailing address sends nothing
select test.throws('17 an agent cannot switch a kind on, though its account is an Admin''s', format($$select app.outreach_settings_save(%L, '{"kind": "press", "enabled": true}')$$, test.id('crawl_agent')), '%Admin does this%');
update program_settings set company_address = null;
update site_settings set mailing_address = null;
select test.throws('17 no mailing address: it cannot be switched on', $$select app.outreach_settings_save(test.id('crawl_admin'), '{"kind": "press", "enabled": true}')$$, '%mailing address%');
