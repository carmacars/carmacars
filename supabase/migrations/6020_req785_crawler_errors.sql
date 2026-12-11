-- 6020_req785_crawler_errors.sql
-- REQ-785 (the owner, Dec 6 2026): "Monitoring google bigquery is very important so that u can make sure that the Google bots
-- r never hitting server errors so that their bot traffic for our sites increases".
-- Search Console's BigQuery export holds only clicks and impressions (no crawl stats, no status codes), and its Crawl stats
-- report has no API, so what Googlebot met comes from the website itself: the server process counts every answer to a verified
-- Google or Bing crawler per minute (web/src/lib/platform/crawl-watch.ts, web/scripts/vps-server.mjs) and logs it; the heal
-- agent (infra/vps/bin/heal-agent) hands the minutes to app.heal_agent_crawl every minute.
--   1. crawler_minutes: one row a minute and engine (35 days kept).
--   2. app.heal_agent_crawl (role heal_agent): stores the minutes and returns the problems of the last 10 minutes, which the
--      agent adds to its report, so the self-healing engine (4800) opens incidents, runs the fixes and escalates.
--   3. The fix library: busy lane and slow answers end idle database connections; the app not answering restarts it; a page's
--      own 5xx has no safe fix (the server already renders the page again for the crawler's retry) and is escalated with the paths.
--   4. app.heal_status (Admin > Self-healing, the connector's heal_status) gains "crawlers": 24 hours, 14 days, failing paths.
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

-- ================================================================ 1. the minutes
create table crawler_minutes (
  minute    timestamptz not null,
  engine    text not null check (engine in ('google', 'bing')),
  hits      integer not null default 0 check (hits >= 0),
  e5xx      integer not null default 0 check (e5xx >= 0),
  busy      integer not null default 0 check (busy >= 0),
  down      integer not null default 0 check (down >= 0),
  app       integer not null default 0 check (app >= 0),
  aborted   integer not null default 0 check (aborted >= 0),
  slow      integer not null default 0 check (slow >= 0),
  copies    integer not null default 0 check (copies >= 0),
  ms_sum    bigint not null default 0 check (ms_sum >= 0),
  ms_max    integer not null default 0 check (ms_max >= 0),
  paths     jsonb not null default '[]'::jsonb check (jsonb_typeof(paths) = 'array'),
  primary key (minute, engine)
);
alter table crawler_minutes enable row level security;
create policy admin_all on crawler_minutes for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on crawler_minutes from public, anon, authenticated;
comment on table crawler_minutes is 'REQ-785: what the website answered verified Google and Bing crawlers, per minute (busy = crawler lane full 503, down = app not answering 502, app = the page''s own 5xx, aborted = the crawler hung up, slow = 5 s or more). Written by app.heal_agent_crawl.';

-- ================================================================ 2. the agent's call
create function app.heal_agent_crawl(p jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t record;
  v_problems jsonb := '[]'::jsonb;
  v_paths jsonb;
  n int := 0;
  v_m timestamptz;
  v_int constant text := '^[0-9]{1,9}$';
begin
  if jsonb_typeof(p) = 'array' then
    for t in select x from jsonb_array_elements(p) x limit 60 loop
      continue when coalesce(t.x ->> 'm', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:00(\.000)?Z$' or coalesce(t.x ->> 'e', '') not in ('google', 'bing');
      begin
        v_m := (t.x ->> 'm')::timestamptz;
      exception when others then continue;   -- a minute like 25:00 is skipped, never the whole batch
      end;
      continue when v_m < p_now - interval '3 hours' or v_m > p_now + interval '5 minutes';
      continue when not (coalesce(t.x ->> 'hits', '') ~ v_int and coalesce(t.x ->> 'e5xx', '0') ~ v_int and coalesce(t.x ->> 'busy', '0') ~ v_int
        and coalesce(t.x ->> 'down', '0') ~ v_int and coalesce(t.x ->> 'app', '0') ~ v_int and coalesce(t.x ->> 'aborted', '0') ~ v_int
        and coalesce(t.x ->> 'slow', '0') ~ v_int and coalesce(t.x ->> 'copies', '0') ~ v_int and coalesce(t.x ->> 'ms_sum', '0') ~ '^[0-9]{1,15}$'
        and coalesce(t.x ->> 'ms_max', '0') ~ v_int);
      -- the paths: [path, status, count], at most 10, a path at most 200 characters
      select coalesce(jsonb_agg(jsonb_build_array(left(q ->> 0, 200), (q ->> 1)::int, (q ->> 2)::int)), '[]'::jsonb) into v_paths
        from (select q from jsonb_array_elements(case when jsonb_typeof(t.x -> 'paths') = 'array' then t.x -> 'paths' else '[]'::jsonb end) q
               where jsonb_typeof(q) = 'array' and q ->> 0 like '/%' and coalesce(q ->> 1, '') ~ '^[0-9]{1,3}$' and coalesce(q ->> 2, '') ~ v_int limit 10) z;
      -- the same minute read again (the agent reads the last 3 minutes of the log) replaces itself
      insert into crawler_minutes (minute, engine, hits, e5xx, busy, down, app, aborted, slow, copies, ms_sum, ms_max, paths)
      values (v_m, t.x ->> 'e', (t.x ->> 'hits')::int, coalesce((t.x ->> 'e5xx')::int, 0), coalesce((t.x ->> 'busy')::int, 0),
              coalesce((t.x ->> 'down')::int, 0), coalesce((t.x ->> 'app')::int, 0), coalesce((t.x ->> 'aborted')::int, 0), coalesce((t.x ->> 'slow')::int, 0),
              coalesce((t.x ->> 'copies')::int, 0), coalesce((t.x ->> 'ms_sum')::bigint, 0), coalesce((t.x ->> 'ms_max')::int, 0), v_paths)
      on conflict (minute, engine) do update set hits = excluded.hits, e5xx = excluded.e5xx, busy = excluded.busy, down = excluded.down,
        app = excluded.app, aborted = excluded.aborted, slow = excluded.slow, copies = excluded.copies, ms_sum = excluded.ms_sum,
        ms_max = excluded.ms_max, paths = excluded.paths;
      n := n + 1;
    end loop;
  end if;
  delete from crawler_minutes where minute < p_now - interval '35 days';

  -- the problems of the last 10 minutes, one per cause (the engine's fingerprint is server:<key>)
  select jsonb_agg(pr) into v_problems from (
    with w as (
      select coalesce(sum(hits), 0) hits, coalesce(sum(busy), 0) busy, coalesce(sum(down), 0) down, coalesce(sum(app), 0) app,
             coalesce(sum(aborted), 0) aborted, coalesce(sum(slow), 0) slow, coalesce(sum(ms_sum), 0) ms_sum,
             string_agg(distinct engine, ' and ') filter (where e5xx > 0 or aborted > 0 or slow > 0) engines
        from crawler_minutes where minute >= date_trunc('minute', p_now) - interval '10 minutes'),
    pth as (
      select coalesce(jsonb_agg(jsonb_build_object('path', path, 'status', status, 'count', cnt) order by cnt desc), '[]'::jsonb) top,
             string_agg(path || ' (' || case when status = 0 then 'hung up' else status::text end || ')', ', ' order by cnt desc) words
        from (select q ->> 0 path, (q ->> 1)::int status, sum((q ->> 2)::int) cnt
                from crawler_minutes c, jsonb_array_elements(c.paths) q
               where c.minute >= date_trunc('minute', p_now) - interval '10 minutes'
               group by 1, 2 order by 3 desc limit 5) z)
    select jsonb_build_object('key', 'crawler_busy', 'title', 'Google or Bing got "Busy" (503) from the website',
             'detail', format('%s answers in 10 minutes (%s): the crawler lane was full. Pages: %s', w.busy, w.engines, left(pth.words, 300)),
             'state', 'busy', 'paths', pth.top) pr from w, pth where w.busy >= 1
    union all
    select jsonb_build_object('key', 'crawler_down', 'title', 'Google or Bing reached the website while the app did not answer (502)',
             'detail', format('%s answers in 10 minutes (%s). Pages: %s', w.down, w.engines, left(pth.words, 300)), 'state', 'down', 'paths', pth.top)
      from w, pth where w.down >= 3
    union all
    select jsonb_build_object('key', 'crawler_app_error', 'title', 'Pages failed for Google or Bing with a server error and no kept copy',
             'detail', format('%s answers in 10 minutes (%s). The server renders each page again for the retry. Pages: %s', w.app, w.engines, left(pth.words, 300)),
             'state', 'app_error', 'paths', pth.top)
      from w, pth where w.app >= 1
    union all
    select jsonb_build_object('key', 'crawler_slow', 'title', 'Google or Bing waited too long for pages',
             'detail', format('%s answers of 5 s or more and %s hang-ups in 10 minutes, %s ms on average (%s). Pages: %s', w.slow, w.aborted,
                              round(w.ms_sum::numeric / greatest(w.hits, 1)), coalesce(w.engines, 'both'), left(coalesce(pth.words, '-'), 300)),
             'state', 'slow', 'paths', pth.top)
      from w, pth where w.slow + w.aborted >= 5 or (w.hits >= 20 and w.ms_sum > 3000 * w.hits)
  ) z;
  return jsonb_build_object('stored', n, 'problems', coalesce(v_problems, '[]'::jsonb));
end $$;

-- ================================================================ 3. the fix library
-- verify_minutes 12: the problem stays in the 10-minute window for 10 minutes after the last failure, so a fix is judged after it
insert into heal_playbooks (key, title, source, match_key, match_pattern, match_state, action, params, priority, max_attempts, cooldown_minutes, verify_minutes, builtin, learned_from) values
  ('server.crawler-busy', 'End idle database connections when crawlers get "Busy"', 'server', '^crawler_busy$', null, null, 'reset_db_connections', '{}', 10, 2, 15, 12, true,
   'REQ-561 and REQ-667: the crawler lane fills when the database API is short of connections'),
  ('server.crawler-slow', 'End idle database connections when crawlers wait too long', 'server', '^crawler_slow$', null, null, 'reset_db_connections', '{}', 10, 2, 15, 12, true,
   'REQ-561: slow pages came from a full database pool'),
  ('server.crawler-down', 'Restart the website when crawlers find it not answering', 'server', '^crawler_down$', null, null, 'restart_web', '{}', 10, 1, 60, 12, true,
   'r50: a website that stops answering is restarted (as web_unhealthy)');

-- ================================================================ 4. Admin > Self-healing shows the crawlers
alter function app.heal_status(uuid, jsonb) rename to heal_status_pre_req785;
create function app.heal_status(p_by uuid, p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.heal_status_pre_req785(p_by, p);
begin
  return v || jsonb_build_object('crawlers', jsonb_build_object(
    'last_minute', (select max(minute) from crawler_minutes),
    'day', coalesce((select jsonb_agg(jsonb_build_object('engine', engine, 'hits', hits, 'e5xx', e5xx, 'busy', busy, 'down', down, 'app', app,
                       'aborted', aborted, 'slow', slow, 'copies', copies, 'avg_ms', avg_ms) order by engine)
                      from (select engine, sum(hits) hits, sum(e5xx) e5xx, sum(busy) busy, sum(down) down, sum(app) app, sum(aborted) aborted, sum(slow) slow,
                                   sum(copies) copies, round(sum(ms_sum)::numeric / greatest(sum(hits), 1)) avg_ms
                              from crawler_minutes where minute > now() - interval '24 hours' group by engine) d), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'hits', hits, 'e5xx', e5xx, 'slow', slow, 'avg_ms', avg_ms) order by day desc)
                       from (select (minute at time zone 'America/Toronto')::date as day, sum(hits) hits, sum(e5xx) e5xx, sum(slow + aborted) slow,
                                    round(sum(ms_sum)::numeric / greatest(sum(hits), 1)) avg_ms
                               from crawler_minutes where engine = 'google' and minute > now() - interval '14 days' group by 1) d), '[]'::jsonb),
    'failing', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'status', status, 'count', cnt, 'last', last) order by cnt desc)
                          from (select q ->> 0 path, (q ->> 1)::int status, sum((q ->> 2)::int) cnt, max(c.minute) as last
                                  from crawler_minutes c, jsonb_array_elements(c.paths) q
                                 where c.minute > now() - interval '24 hours' group by 1, 2 order by 3 desc limit 20) f), '[]'::jsonb)));
end $$;
select pg_temp.copy_grants('app.heal_status(uuid, jsonb)'::regprocedure, 'app.heal_status_pre_req785(uuid, jsonb)'::regprocedure);

-- ================================================================ 5. grants
do $$
begin
  revoke all on function app.heal_agent_crawl(jsonb, timestamptz) from public, anon, authenticated;
  grant execute on function app.heal_agent_crawl(jsonb, timestamptz) to service_role;
  revoke all on function app.heal_status_pre_req785(uuid, jsonb) from public, anon, authenticated;
  if exists (select 1 from pg_roles where rolname = 'heal_agent') then
    grant execute on function app.heal_agent_crawl(jsonb, timestamptz) to heal_agent;
  end if;
end $$;
