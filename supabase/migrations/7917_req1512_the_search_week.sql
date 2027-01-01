-- REQ-1512: how CarmaCars does in search, one row a week, and an Admin To do when it falls or when the figures stop. Until now every
-- figure was a snapshot that the next one replaced, so nobody saw a drop until the owner did.
--   our name      clicks from searches that hold our name: those people know us already
--   other         everything else: the people we want
--   page one      how many of those other searches show us in the first ten results
--   main pages    the landing pages, cars, guides and site pages (the workflow's "core" list), not the millions of place and vehicle
--                 pages, whose sample moves too much to compare
--   ai            for each list of questions and engine, named and asked in its last check
set search_path = public, app, extensions, pg_catalog;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7917: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

alter table app.gsc_url_inspection add column core boolean not null default false;
comment on column app.gsc_url_inspection.core is 'REQ-1512: one of the main pages (landing pages, cars, guides, site pages), counted in the search week.';
select pg_temp.patch_fn('app.gsc_urls_store(jsonb)'::regprocedure, 'nullif(x ->> ''last_crawl'', '''')::timestamptz last_crawl',
  'nullif(x ->> ''last_crawl'', '''')::timestamptz last_crawl, coalesce((x ->> ''core'')::boolean, false) core');
select pg_temp.patch_fn('app.gsc_urls_store(jsonb)'::regprocedure, '(path, state, bucket, sitemap, last_crawl) values (r.path, r.state, r.bucket, r.sitemap, r.last_crawl)',
  '(path, state, bucket, sitemap, last_crawl, core) values (r.path, r.state, r.bucket, r.sitemap, r.last_crawl, r.core)');
select pg_temp.patch_fn('app.gsc_urls_store(jsonb)'::regprocedure, 'last_crawl = excluded.last_crawl, inspected_at = now(),',
  'last_crawl = excluded.last_crawl, core = excluded.core, inspected_at = now(),');

create table public.seo_weeks (
  week_of date primary key,
  at timestamptz not null default now(),
  window_end date,
  name_clicks integer not null default 0,
  other_clicks integer not null default 0,
  other_impressions integer not null default 0,
  other_page_one integer not null default 0,
  main_checked integer not null default 0,
  main_indexed integer not null default 0,
  ai jsonb not null default '{}'::jsonb,
  falls text[] not null default '{}'
);
comment on table public.seo_weeks is 'REQ-1512: the search week, one row each Monday (app.job_seo_week): 28 days of clicks from our name and from other searches, the main pages indexed, and the AI answers that name us.';
alter table public.seo_weeks enable row level security;
create policy admin_all on public.seo_weeks to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.seo_weeks from public, anon;
grant select on public.seo_weeks to authenticated;
grant all on public.seo_weeks to service_role;

insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note, admin_only, description) values
  ('seo_week', 'admin', 'Search fell', 'high', 'person', 'A fall is a report: the Admin reads it and decides what to do (7917)',
   'an Admin decides what to do about a fall in search', 'The Monday search figures fell, or did not arrive (Settings > Search > Status).');

create function app.job_seo_week(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_week date := date_trunc('week', p_now at time zone 'America/Toronto')::date;
  v_today date := (p_now at time zone 'America/Toronto')::date;
  w seo_weeks; o seo_weeks; v_falls text[] := '{}'; v_renter date; v_now integer; v_was integer;
begin
  if exists (select 1 from seo_weeks where week_of = v_week) then return 'already stored'; end if;
  w.week_of := v_week;
  select max(window_end), coalesce(sum(clicks) filter (where ours), 0), coalesce(sum(clicks) filter (where not ours), 0),
         coalesce(sum(impressions) filter (where not ours), 0), count(*) filter (where not ours and position <= 10.5)
    into w.window_end, w.name_clicks, w.other_clicks, w.other_impressions, w.other_page_one
    from (select q.*, q.key ~* '[ck]arma *car' ours from app.gsc_page_query q where q.kind = 'query') q;
  select count(*), count(*) filter (where bucket = 'indexed') into w.main_checked, w.main_indexed
    from app.gsc_url_inspection where core and inspected_at > p_now - interval '14 days';
  select coalesce(jsonb_object_agg(k, jsonb_build_object('named', n, 'asked', a, 'on', d)), '{}'::jsonb) into w.ai
    from (select 'accident ' || c.engine k, count(*) filter (where c.cited) n, count(*) a, c.checked_on d from app.ai_answer_checks c
           where c.checked_on = (select max(x.checked_on) from app.ai_answer_checks x where x.engine = c.engine) and c.checked_on > v_today - 35 group by c.engine, c.checked_on
          union all
          select 'renter ' || c.engine, count(*) filter (where c.named), count(*), c.checked_on from web_phrase_answers c
           where c.checked_on = (select max(x.checked_on) from web_phrase_answers x where x.engine = c.engine) and c.checked_on > v_today - 35 group by c.engine, c.checked_on) z;

  -- figures that did not come are a fault too: a stopped measure looks like a calm week
  if w.window_end is null or w.window_end < v_today - 10 then
    v_falls := v_falls || format('Google''s search figures stopped%s: the gsc workflow does not run or Search Console is not connected.', coalesce(' on ' || to_char(w.window_end, 'FMMonth FMDD'), ''));
  end if;
  if w.main_checked = 0 then v_falls := v_falls || 'No main page was checked in Google''s index for 14 days: the gsc workflow does not run on the live code.'::text; end if;
  select max(checked_on) into v_renter from web_phrase_answers;
  if v_renter is null or v_renter < v_today - 21 then
    v_falls := v_falls || format('The AI engines were not asked the renter questions%s: the Growth agent missed it.', case when v_renter is null then '' else ' since ' || to_char(v_renter, 'FMMonth FMDD') end);
  end if;

  -- against four weeks ago: each figure of Google covers 28 days, so next to last week's a halving looks like a fifth. Until there are four
  -- weeks, against the first one. A week without figures is no measure
  select * into o from seo_weeks where week_of < v_week and window_end is not null and main_checked > 0 order by week_of <= v_week - 28 desc, case when week_of <= v_week - 28 then week_of end desc nulls last, week_of limit 1;
  if o.week_of is not null and w.window_end > o.window_end then
    if o.other_clicks >= 10 and w.other_clicks <= o.other_clicks * 0.8 then
      v_falls := v_falls || format('Clicks from searches without our name went from %s to %s (28 days).', o.other_clicks, w.other_clicks); end if;
    if o.other_page_one >= 10 and w.other_page_one <= o.other_page_one * 0.8 then
      v_falls := v_falls || format('Searches that show us on page one went from %s to %s.', o.other_page_one, w.other_page_one); end if;
    if o.other_impressions >= 200 and w.other_impressions <= o.other_impressions * 0.7 then
      v_falls := v_falls || format('Times we were shown in searches without our name went from %s to %s (28 days).', o.other_impressions, w.other_impressions); end if;
  end if;
  if o.main_checked > 0 and w.main_checked > 0 and w.main_indexed <= o.main_indexed - 5
     and w.main_indexed::numeric / w.main_checked <= o.main_indexed::numeric / o.main_checked - 0.05 then
    v_falls := v_falls || format('Main pages in Google''s index went from %s of %s to %s of %s.', o.main_indexed, o.main_checked, w.main_indexed, w.main_checked); end if;
  -- only the checks both weeks have, each asked again since, in full
  select sum((e.value ->> 'named')::int), sum((o.ai -> e.key ->> 'named')::int) into v_now, v_was
    from jsonb_each(w.ai) e where o.ai ? e.key and e.value ->> 'on' > o.ai -> e.key ->> 'on' and (e.value ->> 'asked')::int >= (o.ai -> e.key ->> 'asked')::int;
  if v_was - v_now >= 3 then v_falls := v_falls || format('AI answers that name us went from %s to %s.', v_was, v_now); end if;

  insert into seo_weeks (week_of, at, window_end, name_clicks, other_clicks, other_impressions, other_page_one, main_checked, main_indexed, ai, falls)
  values (v_week, p_now, w.window_end, w.name_clicks, w.other_clicks, w.other_impressions, w.other_page_one, w.main_checked, w.main_indexed, w.ai, v_falls);
  if cardinality(v_falls) > 0 then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'seo_week', 'Search fell in the week of ' || to_char(v_week, 'FMMonth FMDD'), array_to_string(v_falls, ' ') || ' Every week is on Settings > Search > Status.', 'high', 'open', 'seo_week:' || v_week)
    on conflict do nothing;
  end if;
  return format('week of %s stored, %s falls', v_week, cardinality(v_falls));
end $$;

create function app.seo_weeks_read() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(w) order by w.week_of desc), '[]'::jsonb) from (select * from seo_weeks order by week_of desc limit 12) w
$$;
create function public.server_seo_weeks(p_admin uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return app.seo_weeks_read();
end $$;
select pg_temp.patch_fn('app.search_console_issues(uuid,jsonb)'::regprocedure, '''families'', app.gsc_family_shares(7),', '''families'', app.gsc_family_shares(7), ''weeks'', app.seo_weeks_read(),');

revoke all on function app.job_seo_week(timestamptz), app.seo_weeks_read(), public.server_seo_weeks(uuid) from public, anon, authenticated;
grant execute on function app.job_seo_week(timestamptz), app.seo_weeks_read(), public.server_seo_weeks(uuid) to service_role;

-- Mondays at 14:40 UTC, after the night's Search Console runs
do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-seo-week', '40 14 * * 1', $q$select app.job_seo_week()$q$);
  end if;
end $$;
