-- REQ-1522: for 8 weeks Google is offered the strong pages only. One switch does it and takes it back: Settings > Vehicle pages > Search
-- scope, "Strong pages" or "Full" (program_settings.search_scope). A page outside the list says noindex, names its base page where it has
-- one and is in no sitemap. It still opens for people, and robots.txt does not close it: Google must read the page to see the noindex.
-- The strong list: the fixed pages, our cars, the landing pages, guides, airports and events, every make, model and model year, the pages of
-- the places app.sitemap_ring_refresh names, and every page that people found in Google (a click, or 5 showings at place 20 or better).
set search_path = public, app, extensions, pg_catalog;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7936: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- the switch
alter table program_settings drop constraint program_settings_search_scope_check;
alter table program_settings add constraint program_settings_search_scope_check check (search_scope in ('full', 'strong', 'core'));
alter table program_settings add column search_scope_since timestamptz;

-- the switch sets the switches of the page trees and the count of cities, so every rule that reads those follows it
create function app.search_scope_follow() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_was text;
begin
  -- the Admin form writes a dated copy of the row when today has none, so an insert is a switch too: it is compared with the row it follows
  if tg_op = 'UPDATE' then v_was := old.search_scope;
  else select p.search_scope into v_was from program_settings p where p.effective_from <= new.effective_from order by p.effective_from desc limit 1; end if;
  if v_was is null or new.search_scope = v_was then return new; end if;
  new.search_scope_since := now();
  if new.search_scope = 'strong' or v_was = 'strong' then
    new.vpage_term_index := new.search_scope <> 'strong'; new.vpage_buy_index := new.vpage_term_index; new.vpage_detailing_index := new.vpage_term_index;
    new.vpage_bodyshop_index := new.vpage_term_index; new.vpage_place_index := new.vpage_term_index;
    new.sitemap_place_ring := case when new.search_scope = 'strong' then 100 end;
  end if;
  return new;
end $$;
revoke all on function app.search_scope_follow() from public, anon, authenticated;
grant execute on function app.search_scope_follow() to service_role;
create trigger program_settings_search_scope before insert or update on program_settings for each row execute function app.search_scope_follow();
drop trigger program_settings_sitemap_ring on program_settings;
-- a save that changes neither leaves the list as it is: making it again is the slow part of a save
create or replace function app.sitemap_ring_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_op = 'INSERT' and (new.search_scope, new.sitemap_place_ring) is not distinct from
     (select (p.search_scope, p.sitemap_place_ring) from program_settings p where p.effective_from < new.effective_from order by p.effective_from desc limit 1) then return null; end if;
  if tg_op = 'UPDATE' and (new.search_scope, new.sitemap_place_ring) is not distinct from (old.search_scope, old.sitemap_place_ring) then return null; end if;
  perform app.sitemap_ring_refresh();
  return null;
end $$;
create trigger program_settings_sitemap_ring after insert or update of sitemap_place_ring, search_scope on program_settings for each row execute function app.sitemap_ring_trg();

-- ---------------------------------------------------------------- the places of the strong list
-- Canada, Ontario and its areas; what we deliver to: the regions, the airports and the biggest cities (the setting's count); every place
-- with a landing page
select pg_temp.patch_fn('app.sitemap_ring_refresh()'::regprocedure, 'declare n integer;', 'declare n integer; s program_settings; o jsonb;');
select pg_temp.patch_fn('app.sitemap_ring_refresh()'::regprocedure, '  delete from app.sitemap_ring_place where true;
', $n$  delete from app.sitemap_ring_place where true;
  s := app.settings();
  if s.search_scope = 'strong' then
    o := app.place_origin();
    insert into app.sitemap_ring_place (place_id)
      with p as materialized (select x.id, x.kind, x.country, x.population, x.landing_slug, r.code,
                   case when x.kind in (3, 5, 7) then coalesce(app.distance_km((o ->> 'lat')::numeric, (o ->> 'lng')::numeric, x.lat::numeric, x.lng::numeric) <= s.place_delivery_reach_km, false) end near
              from places x left join place_regions r on r.id = x.region_id
             where x.is_active and x.kind <> 8 and (x.kind = 1 and x.country = 'CA' or r.code = 'CA-ON' or x.landing_slug is not null))
      select p.id from p where p.landing_slug is not null or p.kind in (1, 2, 4) or (p.kind in (3, 7) and p.near)
      union
      (select p.id from p where p.kind = 5 and p.near order by p.population desc nulls last, p.id limit s.sitemap_place_ring);
    get diagnostics n = row_count;
    return n;
  end if;
$n$);
-- the ring does not grow by itself while the list is the strong one
select pg_temp.patch_fn('app.sitemap_ring_tick(timestamptz)'::regprocedure, '  if s.sitemap_place_ring is null then return',
  $n$  if (app.settings()).search_scope = 'strong' then return jsonb_build_object('changed', false, 'why', 'strong pages only: the list is fixed', 'places', app.sitemap_ring_refresh()); end if;
  if s.sitemap_place_ring is null then return$n$);
-- a country, a province, a region and an airport were outside the ring's rule; in the strong list every place follows it
select pg_temp.patch_fn('app.place_hub_indexable(places,place_terms,boolean,integer)'::regprocedure, 'and (p.kind not in (5, 6) or', $n$and ((p.kind not in (5, 6) and s.search_scope <> 'strong') or$n$);
select pg_temp.patch_fn('public.place_sitemap(text,text,integer)'::regprocedure, 'and (p.kind <= 2 or p.id in (select id from ring))', $n$and ((p.kind <= 2 and s.search_scope <> 'strong') or p.id in (select id from ring))$n$);
-- a file of places is named only when the list has a place in it
select pg_temp.patch_fn('public.place_sitemap_files()'::regprocedure, 'where (f ->> ''page'')::integer = any (pages))', $n$where (f ->> 'page')::integer = any (pages)
                       and ((select search_scope from app.settings()) <> 'strong' or exists (select 1 from app.sitemap_ring_place r where (r.place_id - 1) / n + 1 = (f ->> 'page')::integer)
                            or exists (select 1 from app.sitemap_earned_page r where r.vertical = f ->> 'vertical' and r.term = f ->> 'term' and (r.place_id - 1) / n + 1 = (f ->> 'page')::integer)))$n$);
select pg_temp.patch_fn('app.sitemap_earned_refresh()'::regprocedure, 'and p.kind in (5, 6)', 'and p.kind <> 8');

-- the tracker's install pages are the pages of the same places (the car-in-a-place files are off with the switch)
select pg_temp.patch_fn('public.vehicle_tier_lists()'::regprocedure, 'left join places p on p.slug = m.slug)',
  $n$left join places p on p.slug = m.slug
                where (app.settings()).search_scope <> 'strong' or exists (select 1 from app.sitemap_ring_place r where r.place_id = p.id))$n$);

-- a language version of a thin page opens whatever the switches say, and is in the languages file only while every page is offered
select pg_temp.patch_fn('app.vehicle_language_paths_pre6300()'::regprocedure, 'where s.vpage_place_index and', $n$where (s.vpage_place_index or s.search_scope = 'strong') and$n$);
select pg_temp.patch_fn('app.vehicle_language_paths_pre6300()'::regprocedure, 'where s.vpage_term_index and', $n$where (s.vpage_term_index or s.search_scope = 'strong') and$n$);
select pg_temp.patch_fn('public.sitemap_languages()'::regprocedure, 'from app.vehicle_language_paths() v)',
  $n$from app.vehicle_language_paths() v where (app.settings()).search_scope <> 'strong' or v.path ~ '^/cars/[^/]+/[^/]+/[^/]+$')$n$);

-- ---------------------------------------------------------------- a page people found stays, whatever kind it is
-- app.sitemap_earned_page holds the place pages (7702). These are the others: a car in a place, for sale, a search term, renting and owning,
-- a partner page of a place, an install page, a page of the place directory. Once in, a page stays in
create table app.search_earned_path (path text primary key, clicks integer not null, impressions integer not null, found_at timestamptz not null default now());
alter table app.search_earned_path enable row level security;
revoke all on app.search_earned_path from public, anon, authenticated;

create function app.search_earned_paths_refresh() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer; v_lang text[] := array(select v.path from app.vehicle_language_paths() v);
begin
  insert into app.search_earned_path (path, clicks, impressions)
  select g.path, max(g.clicks), max(g.impressions)
    from (select x.*, string_to_array(ltrim(x.path, '/'), '/') a
            from (select key path, clicks, impressions, position from app.gsc_page_query where kind = 'page'
                  union all select path, clicks, impressions, position from app.gsc_page_totals) x
           where x.path ~ '^/[a-z0-9/-]+[a-z0-9]$' and (x.clicks >= 1 or (x.impressions >= 5 and x.position <= 20))) g
   where (g.path ~ '^/(cars|buy)/[^/]+/[^/]+/20[0-9]{2}/[^/]+$' and exists (select 1 from places p where p.slug = g.a[5] and p.is_active))
      or g.path ~ '^/buy/[^/]+(/[^/]+(/20[0-9]{2})?)?$' and not exists (select 1 from place_terms t where t.vertical = 'sale' and t.slug = g.a[2])
      or (g.path ~ '^/t/[^/]+(/[^/]+(/[^/]+(/20[0-9]{2}(/[^/]+)?)?)?)?$' and exists (select 1 from app.vpage_terms() t where t.slug = g.a[2])
          and (g.a[6] is null or exists (select 1 from places p where p.slug = g.a[6] and p.is_active)))
      or g.path ~ '^/rent-vs-own/[^/]+/[^/]+/20[0-9]{2}(/[^/]+)?$'
      or g.path ~ '^/partners/rental-companies/[^/]+/[^/]+$'
      or (g.path ~ '^/trackers/install/[^/]+$' and exists (select 1 from places p where p.slug = g.a[3] and p.is_active))
      or g.path ~ '^/places/[0-9]+$'
      or (g.path ~ '^/[a-z]{2,3}(-[a-z]+)?/(t|cars)/' and g.path !~ '^/[a-z-]+/cars/[^/]+/[^/]+/[^/]+$' and regexp_replace(g.path, '^/[a-z-]+', '') = any (v_lang))
   group by g.path
  on conflict (path) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
-- the website's read: the pages kept beside the list
create function public.search_earned_paths() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.path order by x.clicks desc, x.impressions desc, x.path), '[]'::jsonb)
    from (select * from app.search_earned_path order by clicks desc, impressions desc, path limit 5000) x
$$;
revoke all on function app.search_earned_paths_refresh(), public.search_earned_paths() from public, anon, authenticated;
grant execute on function app.search_earned_paths_refresh(), public.search_earned_paths() to service_role;

-- with Full they are in their own files; with the strong list they are in the main one
select pg_temp.patch_fn('app.sitemap_priority_refresh()'::regprocedure, '  delete from app.sitemap_priority_cache c where', $n$  perform app.search_earned_paths_refresh();
  if s.search_scope = 'strong' then
    insert into _spc (path, lastmod, sort)
      select e.path, null, 950000 + (row_number() over (order by e.clicks desc, e.impressions desc, e.path))::integer
        from app.search_earned_path e order by e.clicks desc, e.impressions desc, e.path limit 5000
      on conflict do nothing;
  end if;
  delete from app.sitemap_priority_cache c where$n$);

-- ---------------------------------------------------------------- the watch on the lists, and the day to decide
-- a switch of the scope is a fall somebody chose: the lists are compared from the day after it. After 8 weeks one Admin To do asks for the
-- decision; nothing switches by itself
select pg_temp.patch_fn('app.job_sitemap_counts(timestamptz)'::regprocedure, 'where c.day between v_day - 7 and v_day order by',
  $n$where c.day between v_day - 7 and v_day and c.day > coalesce(app.local_date((app.settings()).search_scope_since), '-infinity') order by$n$);
select pg_temp.patch_fn('app.job_sitemap_counts(timestamptz)'::regprocedure, $o$  perform set_config('statement_timeout', '120s', true);
$o$, $n$  perform set_config('statement_timeout', '120s', true);
  if (app.settings()).search_scope = 'strong' and v_day >= app.local_date((app.settings()).search_scope_since) + 56
     and not exists (select 1 from tasks where dedupe_key = 'search_scope_decide:' || app.local_date((app.settings()).search_scope_since)) then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'seo_week', 'Decide: strong pages only, or every page on Google again',
            'Google has been offered only the strong pages since ' || to_char(app.local_date((app.settings()).search_scope_since), 'FMMonth FMDD') || '. Settings > Search > Status shows each week''s clicks. To offer every page again: Settings > Vehicle pages > Search scope > Full.',
            'high', 'open', 'search_scope_decide:' || app.local_date((app.settings()).search_scope_since));
  end if;
$n$);
select set_config('app.settings_gen', gen_random_uuid()::text, true);
