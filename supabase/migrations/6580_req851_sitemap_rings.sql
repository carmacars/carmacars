-- 6580_req851_sitemap_rings.sql
-- REQ-851 (Dec 10 to 12): the rest of the indexing plan.
--   A. The daily indexed share by page family: app.gsc_family_shares(days) adds up the gsc workflow's sample by kind of page
--      (car, place, vehicle, guide, other) for the last days; Admin > Settings > Search, the Search Console connector tool
--      (search_console_issues, "families") and the ring job read it.
--   B. Rings for the place pages. The sitemaps list the places by population, the biggest first: sitemap_place_ring places a
--      term (500 to start; null lists every place, as before). Every page stays live, linked and open to crawlers: the ring only
--      decides what the sitemap asks Google to read first. Countries and provinces (kind 1 and 2) are always listed.
--   C. The ring job (app.sitemap_ring_tick, daily): when at least 100 known addresses of the place family were inspected in the
--      last 7 days and at least half are indexed, the ring grows by sitemap_place_ring_step, once a week, up to
--      sitemap_place_ring_max. Below half it stays. Every change is in the audit log.
-- Re-run safe. No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '6580: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ settings
alter table program_settings
  add column if not exists sitemap_place_ring integer check (sitemap_place_ring is null or sitemap_place_ring >= 100),
  add column if not exists sitemap_place_ring_step integer not null default 500 check (sitemap_place_ring_step >= 100),
  add column if not exists sitemap_place_ring_max integer not null default 20000 check (sitemap_place_ring_max >= 100);
comment on column program_settings.sitemap_place_ring is 'Sitemaps (6580, REQ-851): the place sitemap files list this many places a term, the biggest by population first (countries and provinces always). Null: every place. The ring job grows it.';
comment on column program_settings.sitemap_place_ring_step is 'Sitemaps (6580): how many places the ring grows by when the place family is more than half indexed (500).';
comment on column program_settings.sitemap_place_ring_max is 'Sitemaps (6580): the ring never grows past this many places a term (20,000).';
-- a fresh start: 500 places a term (the new column is null on existing rows)
update program_settings set sitemap_place_ring = 500 where sitemap_place_ring is null;
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- ================================================================ B. the ring in the place sitemap
-- The places inside the ring, kept in a table so no page render or sitemap file sorts the places (it is refreshed when the
-- ring changes: a trigger on the setting, and the job).
create table if not exists app.sitemap_ring_place (place_id integer primary key);
alter table app.sitemap_ring_place enable row level security;
revoke all on app.sitemap_ring_place from public, anon, authenticated;
grant select on app.sitemap_ring_place to service_role;
create or replace function app.sitemap_ring_refresh() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  delete from app.sitemap_ring_place where true;
  insert into app.sitemap_ring_place (place_id)
    select r.id from places r where r.is_active and r.kind > 2 and r.kind <> 8
     order by r.population desc nulls last, r.id limit (select sitemap_place_ring from app.settings());
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.sitemap_ring_refresh() from public, anon, authenticated;
grant execute on function app.sitemap_ring_refresh() to service_role;
create or replace function app.sitemap_ring_trg() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
begin perform app.sitemap_ring_refresh(); return null; end $$;
revoke all on function app.sitemap_ring_trg() from public, anon, authenticated;
grant execute on function app.sitemap_ring_trg() to service_role;
drop trigger if exists program_settings_sitemap_ring on program_settings;
create trigger program_settings_sitemap_ring after update of sitemap_place_ring on program_settings for each statement execute function app.sitemap_ring_trg();
select app.sitemap_ring_refresh();

select pg_temp.patch_fn('public.place_sitemap(text, text, integer)'::regprocedure,
  'en as materialized (select id from place_regions where is_enabled),',
  'en as materialized (select id from place_regions where is_enabled),
       ring as materialized (select place_id id from app.sitemap_ring_place),');
select pg_temp.patch_fn('public.place_sitemap(text, text, integer)'::regprocedure,
  'and p.is_active and p.kind <> 8 and (p.region_id in',
  'and p.is_active and p.kind <> 8 and (p.kind <= 2 or p.id in (select id from ring)) and (p.region_id in');

-- ================================================================ A. the share by family
create or replace function app.gsc_family_shares(p_days integer default 7) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_object_agg(x.k, jsonb_build_object('indexed', x.i, 'crawled', x.c, 'discovered', x.d, 'unknown', x.u, 'other', x.o,
           'inspected', x.i + x.c + x.d + x.u + x.o, 'known', x.i + x.c + x.d + x.o,
           'indexed_of_known', case when x.i + x.c + x.d + x.o > 0 then round(x.i::numeric / (x.i + x.c + x.d + x.o), 4) end,
           'indexed_of_all', case when x.i + x.c + x.d + x.u + x.o > 0 then round(x.i::numeric / (x.i + x.c + x.d + x.u + x.o), 4) end)), '{}'::jsonb)
    from (select e.key k,
                 sum(coalesce((e.value ->> 'indexed')::integer, 0)) i, sum(coalesce((e.value ->> 'crawled')::integer, 0)) c,
                 sum(coalesce((e.value ->> 'discovered')::integer, 0)) d, sum(coalesce((e.value ->> 'unknown')::integer, 0)) u,
                 sum(coalesce((e.value ->> 'other')::integer, 0)) o
            from app.gsc_coverage_log l, jsonb_each(l.by_kind) e
           where l.at > now() - make_interval(days => greatest(coalesce(p_days, 7), 1)) and jsonb_typeof(e.value) = 'object'
           group by e.key) x
$$;
revoke all on function app.gsc_family_shares(integer) from public, anon, authenticated;
grant execute on function app.gsc_family_shares(integer) to service_role;

-- the last 4 weeks, one row a week and family, for Admin > Settings > Search
create or replace function app.gsc_family_weeks(p_admin uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return coalesce((select jsonb_agg(jsonb_build_object('week', w.week, 'kind', w.k, 'indexed', w.i, 'known', w.i + w.c + w.d + w.o, 'inspected', w.i + w.c + w.d + w.u + w.o,
                                                       'indexed_of_known', case when w.i + w.c + w.d + w.o > 0 then round(w.i::numeric / (w.i + w.c + w.d + w.o), 4) end) order by w.week desc, w.k)
    from (select date_trunc('week', l.at at time zone 'America/Toronto')::date week, e.key k,
                 sum(coalesce((e.value ->> 'indexed')::integer, 0)) i, sum(coalesce((e.value ->> 'crawled')::integer, 0)) c,
                 sum(coalesce((e.value ->> 'discovered')::integer, 0)) d, sum(coalesce((e.value ->> 'unknown')::integer, 0)) u,
                 sum(coalesce((e.value ->> 'other')::integer, 0)) o
            from app.gsc_coverage_log l, jsonb_each(l.by_kind) e
           where l.at > now() - interval '28 days' and jsonb_typeof(e.value) = 'object' group by 1, 2) w), '[]'::jsonb);
end $$;
create or replace function public.server_gsc_family_weeks(p_admin uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.gsc_family_weeks(p_admin) $$;
revoke all on function app.gsc_family_weeks(uuid), public.server_gsc_family_weeks(uuid) from public, anon, authenticated;
grant execute on function app.gsc_family_weeks(uuid), public.server_gsc_family_weeks(uuid) to service_role;

-- the links on a place page (nearby, children) list the places inside the ring first: Google finds the pages the sitemap
-- asks for within a click of the hub (the order within each group is the distance, as before)
select pg_temp.patch_fn('app.public_place_hub(text, text, text)'::regprocedure,
  'jsonb_agg(e order by n) from jsonb_array_elements(v -> ''nearby'') with ordinality x(e, n)',
  'jsonb_agg(e order by (not exists (select 1 from places rq join app.sitemap_ring_place rp on rp.place_id = rq.id where rq.slug = e ->> ''slug'')), n) from jsonb_array_elements(v -> ''nearby'') with ordinality x(e, n)');
select pg_temp.patch_fn('app.public_place_hub(text, text, text)'::regprocedure,
  'jsonb_agg(e order by n) from jsonb_array_elements(v -> ''children'') with ordinality x(e, n)',
  'jsonb_agg(e order by (not exists (select 1 from places rq join app.sitemap_ring_place rp on rp.place_id = rq.id where rq.slug = e ->> ''slug'')), n) from jsonb_array_elements(v -> ''children'') with ordinality x(e, n)');

-- the connector: search_console_issues also says the shares by family and the ring
select pg_temp.patch_fn('app.search_console_issues(uuid, jsonb)'::regprocedure,
  '''note'', ''What the Search Console sync stored',
  '''families'', app.gsc_family_shares(7),
    ''sitemap_place_ring'', (select jsonb_build_object(''places_a_term'', sitemap_place_ring, ''step'', sitemap_place_ring_step, ''max'', sitemap_place_ring_max) from app.settings()),
    ''note'', ''What the Search Console sync stored');

-- ================================================================ C. the ring job
create or replace function app.sitemap_ring_tick(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s record;
  f jsonb := app.gsc_family_shares(7) -> 'place';
  v_known integer := coalesce((f ->> 'known')::integer, 0);
  v_share numeric := coalesce((f ->> 'indexed_of_known')::numeric, 0);
  v_new integer;
begin
  select sitemap_place_ring, sitemap_place_ring_step, sitemap_place_ring_max from app.settings() into s;
  if s.sitemap_place_ring is null then return jsonb_build_object('changed', false, 'why', 'no ring: every place is listed'); end if;
  if s.sitemap_place_ring >= s.sitemap_place_ring_max then return jsonb_build_object('changed', false, 'why', 'at the maximum', 'ring', s.sitemap_place_ring); end if;
  if v_known < 100 then return jsonb_build_object('changed', false, 'why', 'fewer than 100 known addresses inspected in 7 days', 'known', v_known); end if;
  if v_share < 0.5 then return jsonb_build_object('changed', false, 'why', 'under half of the place family is indexed', 'share', v_share); end if;
  if exists (select 1 from audit_log where action = 'sitemap_ring_grown' and at > p_now - interval '7 days') then
    return jsonb_build_object('changed', false, 'why', 'grown in the last 7 days'); end if;
  v_new := least(s.sitemap_place_ring + s.sitemap_place_ring_step, s.sitemap_place_ring_max);
  update program_settings set sitemap_place_ring = v_new where true;  -- the trigger refreshes the ring's places
  perform set_config('app.settings_gen', gen_random_uuid()::text, true);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (null, 'sitemap_ring_grown', 'program_settings', 'sitemap_place_ring', jsonb_build_object('from', s.sitemap_place_ring, 'to', v_new, 'known', v_known, 'indexed_of_known', v_share));
  return jsonb_build_object('changed', true, 'from', s.sitemap_place_ring, 'to', v_new);
end $$;
revoke all on function app.sitemap_ring_tick(timestamptz) from public, anon, authenticated;
grant execute on function app.sitemap_ring_tick(timestamptz) to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job where jobname = 'carmacars-sitemap-ring') then perform cron.unschedule('carmacars-sitemap-ring'); end if;
    perform cron.schedule('carmacars-sitemap-ring', '20 8 * * *', 'select app.sitemap_ring_tick()');
  end if;
end $$;
