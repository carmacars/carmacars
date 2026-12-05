-- REQ-678 (owner, Nov 12 and Nov 30: "cars from 2005 and newer. / Every service and every synonym / Every year from 2005-2027
-- that the specific vehicle is in production / Every make / Every model / Every neighborhood in the selected regions (currently
-- only Ontario should be turned on) / Delete the pages for every trim"). The vehicle pages are now the matrix
-- service x model year (2005 and newer, the years the catalogue has, so the years it was built) x make x model x Ontario place:
--   1. no model year before 2005: the setting cannot go lower (the year, trim and place pages already read it);
--   2. a trim page is gone: no trim address in any sitemap (app.vpage_all), and its address answers 301 with its year page
--      (app.vehicle_year_place_page returns the redirect; the route sends it);
--   3. the place files of the sitemaps list (model year, Ontario place) pairs instead of (trim, place) and (trim, colour) ones;
--   4. public.vehicle_year_place_page: the year page in a place (/cars/<make>/<model>/<year>/<place> and its /t/<term> twins);
--   5. public.vehicle_page_extras: our own data the page's sections read (our cars of the model, their tires, oil changes and
--      trips, the events near the place, the add-ons and the payments we take). Counts and averages only: no car, renter or plate.
-- Every function below that existed is redefined from its live definition (pg_get_functiondef on a database built from every
-- migration): app.vpage_all (2402), app.vpage_tier_shape and app.vehicle_tier_sitemap (0119, 2004).

-- ---------------------------------------------------------------- 1. no page below 2005
alter table program_settings drop constraint if exists program_settings_vpage_min_year_check;
update program_settings set vpage_min_year = 2005 where vpage_min_year < 2005;
alter table program_settings add constraint program_settings_vpage_min_year_check check (vpage_min_year between 2005 and 2100);
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- ---------------------------------------------------------------- 2. no trim page in the sitemaps (the live 2402 definition less its trim rows)
create or replace function app.vpage_all(p_make text default null)
returns table (level text, make_slug text, path text, lastmod timestamptz, indexable boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select app.settings() s),
       mn as (select greatest(((select s from s)).vpage_min_year, 2005) y),
       cars as materialized (select c.make_slug, c.model_slug, c.year, c.trim_slug, c.content_updated_at from app.vpage_cars() c where not c.is_sample),
       ym as (select y.make_slug, y.model_slug, count(*) filter (where y.powertrains > 0 and y.year >= (select y from mn)) n,
                     count(*) filter (where y.year >= (select y from mn)) shown, max(y.updated_at) upd from vehicle_catalog_years y group by 1, 2)
  select 'make', mk.slug, app.vpage_path(mk.slug), greatest(mk.updated_at, (select max(c.content_updated_at) from cars c where c.make_slug = mk.slug)), true
    from vehicle_catalog_makes mk where p_make is null or mk.slug = p_make
  union all
  select 'model', m.make_slug, app.vpage_path(m.make_slug, m.slug), greatest(m.updated_at, ym.upd, x.upd),
         app.vpage_gate('model', coalesce(ym.n, 0)::integer, coalesce(x.n, 0)::integer, false, null, (select s from s))
    from vehicle_catalog_models m left join ym on ym.make_slug = m.make_slug and ym.model_slug = m.slug
    left join lateral (select count(*) n, max(c.content_updated_at) upd from cars c where c.make_slug = m.make_slug and c.model_slug = m.slug) x on true
   where (p_make is null or m.make_slug = p_make) and (ym.make_slug is null or ym.shown > 0 or x.n > 0)
  union all
  select 'year', y.make_slug, app.vpage_path(y.make_slug, y.model_slug, y.year), greatest(y.updated_at, x.upd),
         app.vpage_gate('year', 0, coalesce(x.n, 0)::integer, p.make_slug is not null, y.year, (select s from s))
    from vehicle_catalog_years y left join vehicle_catalog_popular p on p.make_slug = y.make_slug and p.model_slug = y.model_slug
    left join lateral (select count(*) n, max(c.content_updated_at) upd from cars c where c.make_slug = y.make_slug and c.model_slug = y.model_slug and c.year = y.year) x on true
   where (p_make is null or y.make_slug = p_make) and y.year >= (select y from mn)
$$;

-- ---------------------------------------------------------------- 3. the place files: (model year, Ontario place) pairs
-- the model years numbered in one fixed order (make, model, year), 2005 and newer: the place files take ranges of them
create or replace function app.vpage_year_indexed(p_from integer, p_to integer)
returns table (ord integer, make_slug text, model_slug text, year smallint, lastmod timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with mn as (select greatest((app.settings()).vpage_min_year, 2005) y),
       ys as (select y.make_slug, y.model_slug, y.year, y.updated_at, (row_number() over (order by y.make_slug, y.model_slug, y.year))::integer n
                from vehicle_catalog_years y where y.year >= (select y from mn)),
       cars as (select c.make_slug, c.model_slug, c.year, max(c.content_updated_at) upd from app.vpage_cars() c where not c.is_sample group by 1, 2, 3)
  select ys.n, ys.make_slug, ys.model_slug, ys.year, greatest(ys.updated_at, cars.upd)
    from ys left join cars on cars.make_slug = ys.make_slug and cars.model_slug = ys.model_slug and cars.year = ys.year
   where ys.n > p_from and ys.n <= p_to
   order by ys.n
$$;
revoke all on function app.vpage_year_indexed(integer, integer) from public;
grant execute on function app.vpage_year_indexed(integer, integer) to service_role;

-- the places of the matrix: Ontario only (REQ-678: "currently only Ontario should be turned on"), numbered by id; before the
-- places table, the landing places (the GTA's)
create or replace function app.vpage_matrix_places(p_from integer, p_to integer)
returns table (ord integer, slug text, updated timestamptz)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if app.vpage_has('places') then
    return query execute $q$
      select p.id, p.slug, p.updated_on::timestamptz from places p join place_regions r on r.id = p.region_id
       where p.id between $1 and $2 and p.kind <> 8 and r.code = 'CA-ON' and app.place_enabled(p) $q$ using p_from, p_to;
  else
    return query select l.ord, l.slug, l.updated from app.vpage_landing_places() l where l.ord between p_from and p_to;
  end if;
end $$;
revoke all on function app.vpage_matrix_places(integer, integer) from public;
grant execute on function app.vpage_matrix_places(integer, integer) to service_role;

-- the shape: the column "trims" now counts the model years (the signature is kept for its callers); colour pages were pages
-- of a trim, so they are gone with it
create or replace function app.vpage_tier_shape()
returns table (places integer, q integer, per_pair integer, pairs_per_file integer, trims integer, place_on boolean, colour_on boolean, files integer)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select app.settings() s),
       n as (select app.vpage_place_max() p,
                    (select count(*) from vehicle_catalog_years y where y.year >= greatest(((select s from s)).vpage_min_year, 2005))::integer t,
                    ((select s from s)).vpage_place_index po),
       k as (select n.*, case when n.po then n.p else 0 end q from n)
  select k.p, k.q, 1, 50000, k.t, k.po, false, case when k.q > 0 then ceil((k.t::numeric * k.q) / 50000)::integer else 0 end from k
$$;

create or replace function app.vehicle_tier_sitemap(p_file integer, p_after bigint, p_limit integer)
returns table (g bigint, path text, lastmod timestamptz)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  sh record;
  v_a bigint; v_b bigint;
  v_ord integer; v_p1 integer; v_p2 integer;
  t record;
begin
  select * into sh from app.vpage_tier_shape();
  if sh.q = 0 or p_file < 1 or p_file > sh.files then return; end if;
  v_a := greatest((p_file - 1)::bigint * sh.pairs_per_file, coalesce(p_after, -1) + 1);
  v_ord := (v_a / sh.q + 1)::integer;
  v_b := least(p_file::bigint * sh.pairs_per_file, sh.trims::bigint * sh.q, v_ord::bigint * sh.q, v_a + greatest(1, least(coalesce(p_limit, 200), 4000))) - 1;
  if v_b < v_a then return; end if;
  v_p1 := (v_a % sh.q + 1)::integer; v_p2 := (v_b % sh.q + 1)::integer;
  select * into t from app.vpage_year_indexed(v_ord - 1, v_ord);
  if t.ord is null then
    g := v_b; path := null; lastmod := null; return next; return;
  end if;
  return query
    select (v_ord - 1)::bigint * sh.q + pl.ord - 1, app.vpage_path(t.make_slug, t.model_slug, t.year) || '/' || pl.slug, greatest(t.lastmod, pl.updated)
      from app.vpage_matrix_places(v_p1, least(v_p2, sh.places)) pl
     order by 1;
  -- the last pair of the slice, so the next one starts after it even when its places have no pages
  g := v_b; path := null; lastmod := null; return next;
end $$;

-- ---------------------------------------------------------------- 4. the year page in a place
create or replace function app.vehicle_year_place_page(p_make text, p_model text, p_year integer, p_place text)
returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  base jsonb;
  pl jsonb;
  v_region text;
  v_local boolean;
  v_km numeric;
  v_path text;
  v_ok boolean;
begin
  if p_year is null or p_year < greatest(s.vpage_min_year, 2005) or p_place is null then return null; end if;
  base := app.vehicle_year_page(p_make, p_model, p_year);
  if base is null then return null; end if;
  pl := app.vpage_place(p_place);
  if pl is not null and app.vpage_has('places') then
    execute $q$ select r.code from places p join place_regions r on r.id = p.region_id where p.id = $1 $q$ into v_region using (pl ->> 'id')::integer;
  elsif pl is not null then
    v_region := 'CA-ON';  -- the landing places are the GTA's
  end if;
  if pl is null or v_region is distinct from 'CA-ON' then
    -- a trim page is deleted (REQ-678): its address answers 301 with its year page
    if exists (select 1 from vehicle_catalog_trims t where t.make_slug = base -> 'make' ->> 'slug' and t.model_slug = base -> 'model' ->> 'slug'
                  and t.year = p_year and t.slug = lower(btrim(p_place))) then
      return jsonb_build_object('redirect', base ->> 'path');
    end if;
    return null;
  end if;
  v_local := pl ->> 'kind' in ('city', 'neighbourhood', 'airport');
  v_km := case when v_local then app.distance_km(s.company_latitude, s.company_longitude, (pl ->> 'lat')::numeric, (pl ->> 'lng')::numeric) end;
  v_path := (base ->> 'path') || '/' || (pl ->> 'slug');
  v_ok := (base ->> 'indexable')::boolean and s.vpage_place_index;
  return base || jsonb_build_object(
    'level', 'year_place', 'year_path', base ->> 'path', 'path', v_path,
    'city', jsonb_build_object('slug', pl ->> 'slug', 'name', pl ->> 'name', 'kind', pl ->> 'kind', 'parent', pl ->> 'parent', 'facts', pl -> 'facts', 'landing', pl ->> 'landing',
      'lat', (pl ->> 'lat')::numeric, 'lng', (pl ->> 'lng')::numeric, 'region', v_region, 'km', round(v_km, 1),
      'reach_km', s.place_delivery_reach_km, 'in_reach', v_km is not null and v_km <= s.place_delivery_reach_km,
      'delivery', case when v_local then app.vpage_delivery_from(v_km, coalesce(pl ->> 'iata', pl -> 'facts' ->> 'airport_code')) end,
      'nearby', case when v_local then app.vpage_place_near(pl) else '[]'::jsonb end,
      'within', case when not v_local then app.vpage_place_within(pl) else '[]'::jsonb end),
    'tiers', app.vpage_tiers(), 'indexable', v_ok, 'canonical', case when v_ok then v_path else base ->> 'path' end,
    'lastmod', greatest((base ->> 'lastmod')::timestamptz, (pl ->> 'updated')::timestamptz));
end $$;
revoke all on function app.vehicle_year_place_page(text, text, integer, text) from public;
grant execute on function app.vehicle_year_place_page(text, text, integer, text) to service_role;

create or replace function public.vehicle_year_place_page(p_make text, p_model text, p_year integer, p_place text)
returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin perform app.public_slot(); return app.vehicle_year_place_page(p_make, p_model, p_year, p_place); end $$;
revoke all on function public.vehicle_year_place_page(text, text, integer, text) from public;
grant execute on function public.vehicle_year_place_page(text, text, integer, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- 5. our own data for the page's sections
create or replace function public.vehicle_page_extras(p_make text, p_model text, p_year integer, p_place text)
returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with pl as (select (x ->> 'lat')::numeric lat, (x ->> 'lng')::numeric lng from (select case when p_place is not null then app.vpage_place(p_place) end x) y),
  cars as materialized (select distinct on (c.vehicle_id) c.vehicle_id, c.year from app.vpage_cars() c
                         where not c.is_sample and c.make_slug = lower(btrim(p_make)) and c.model_slug = lower(btrim(p_model))),
  recs as (select r.id, r.cost_cents, array_agg(i.item_code::text order by i.item_code) items from vehicle_service_records r join cars c on c.vehicle_id = r.vehicle_id
             join vehicle_service_record_items i on i.record_id = r.id where r.voided_at is null and r.cost_cents > 0 group by r.id, r.cost_cents),
  trips as (select b.id, greatest(extract(epoch from (b.return_at - b.pickup_at)) / 86400, 1) days,
                   case when b.odometer_in_km > b.odometer_out_km then b.odometer_in_km - b.odometer_out_km end km, b.occasion_kind,
                   exists (select 1 from claims k where k.booking_id = b.id) claimed
              from bookings b join cars c on c.vehicle_id = b.vehicle_id
             where b.status in ('returned', 'closed') and b.booking_type <> 'owner' and b.pickup_at is not null and b.return_at > b.pickup_at)
  select jsonb_build_object(
    'fleet', jsonb_build_object(
      'cars', (select count(*) from cars),
      'colours', (select coalesce(jsonb_agg(x.c order by x.n desc, x.c), '[]'::jsonb) from (select initcap(lower(btrim(v.colour))) c, count(*) n from vehicles v join cars c on c.vehicle_id = v.id
                    where nullif(btrim(v.colour), '') is not null group by 1) x),
      'seats', (select max(l.seats) from vehicle_listings l join cars c on c.vehicle_id = l.vehicle_id where l.status = 'published'),
      'tank_l', (select max(v.fuel_tank_litres) from vehicles v join cars c on c.vehicle_id = v.id where c.year = p_year),
      'fuel_grade', (select max(v.fuel_grade::text) from vehicles v join cars c on c.vehicle_id = v.id where c.year = p_year)),
    'tires', jsonb_build_object(
      'sets', (select coalesce(jsonb_agg(jsonb_build_object('size', x.size, 'brand', x.brand, 'season', x.season, 'n', x.n) order by x.n desc, x.size), '[]'::jsonb) from (
                 select upper(btrim(t.size)) size, nullif(btrim(t.brand), '') brand, t.season, count(*) n from vehicle_tire_sets t join cars c on c.vehicle_id = t.vehicle_id
                  where t.retired_on is null and nullif(btrim(t.size), '') is not null group by 1, 2, 3 order by 4 desc limit 6) x),
      'cost', (select case when count(*) > 0 then jsonb_build_object('avg_cents', round(avg(cost_cents))::bigint, 'n', count(*)) end from recs where items = array['tires'])),
    'oil', (select jsonb_build_object('interval_km', o.interval_km, 'interval_months', o.interval_months, 'excluded_fuels', o.excluded_fuels,
              'cost', (select case when count(*) > 0 then jsonb_build_object('avg_cents', round(avg(cost_cents))::bigint, 'n', count(*)) end from recs
                        where 'oil_filter' = any(items) and items <@ array['fluids', 'oil_filter'])) from service_items o where o.code = 'oil_filter'),
    'trips', (select case when count(*) > 0 then jsonb_build_object('n', count(*), 'avg_days', round(avg(days)::numeric, 1),
              'avg_km_day', round((sum(km) filter (where km is not null) / nullif(sum(days) filter (where km is not null), 0))::numeric),
              'short', count(*) filter (where days <= 2), 'week', count(*) filter (where days > 2 and days < 28), 'month', count(*) filter (where days >= 28),
              'occasions', count(*) filter (where occasion_kind is not null), 'no_claim', count(*) filter (where not claimed)) end from trips),
    'events', (select case when pl.lat is null then '[]'::jsonb else (select coalesce(jsonb_agg(to_jsonb(x) order by x.km, x.name), '[]'::jsonb) from (
                 select e.name, e.category, e.venue, e.city, e.starts_on, e.ends_on, e.usual_months, e.summary, e.source_name, e.source_url,
                        round(app.distance_km(pl.lat, pl.lng, e.lat, e.lng), 1) km
                   from seo_events e where e.is_active and e.lat is not null and e.lng is not null and (e.ends_on is null or e.ends_on >= current_date)
                    and app.distance_km(pl.lat, pl.lng, e.lat, e.lng) <= 30
                  order by 11, e.sort_order limit 8) x) end from pl),
    'addons', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'description', a.description, 'unit', a.pricing_unit, 'price_cents', a.price_cents, 'cap_cents', a.cap_cents)
                 order by a.sort_order, a.name), '[]'::jsonb) from addons a where a.active and coalesce(cardinality(a.vehicle_ids), 0) = 0 and a.price_cents is not null),
    'payments', (select jsonb_build_object('card_types', s.card_types_accepted, 'cards', s.card_payments) from (select (app.settings()).*) s))
$$;
revoke all on function public.vehicle_page_extras(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.vehicle_page_extras(text, text, integer, text) to service_role;

-- the language versions follow the English pages (redefined from the live 2302 definition): the catalogue year page a
-- real car backs, the year in the largest matrix places (Ontario) and the per-car service pages; no trim and no colour pages
create or replace function app.vehicle_language_paths()
returns table (path text, lastmod timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select * from app.settings()),
  cars as (select c.make_slug, c.model_slug, c.year, coalesce(c.content_updated_at, c.first_published_at) m
             from app.vpage_cars() c
            where not c.is_sample and c.year >= greatest((select vpage_min_year from s), 2005)
              and exists (select 1 from vehicle_catalog_years y where y.make_slug = c.make_slug and y.model_slug = c.model_slug and y.year = c.year)),
  base as (select app.vpage_path(make_slug, model_slug, year) p, max(m) m from cars group by 1),
  places as (select l.slug from app.vpage_landing_places() l, s
              where s.vpage_place_index and exists (select 1 from app.vpage_matrix_places(0, 2147483647) x where x.slug = l.slug)
              order by nullif(l.facts ->> 'population', '')::numeric desc nulls last, l.slug limit (select seo_i18n_vehicle_places from s)),
  terms as (select t.slug from place_terms t, s where s.vpage_term_index and t.is_active and t.canonical_slug is null and t.served = 'yes'
               and (t.vertical = 'detailing' or t.slug ~ '(^|-)(dui|suspend|suspended|suspension|bad-driv|driving-record|bad-record)'))
  select x.path, max(x.m) from (
    select b.p path, b.m from base b
    union all select b.p || '/' || pl.slug, b.m from base b cross join places pl
    union all select '/t/' || t.slug || substr(b.p, 6), b.m from base b cross join terms t) x
  group by x.path
$$;
revoke all on function app.vehicle_language_paths() from public, anon, authenticated;
grant execute on function app.vehicle_language_paths() to service_role;

-- the stored sitemap lists, rebuilt now (the cron job does it every 30 minutes)
select app.vehicle_sitemap_files_refresh();
select app.vehicle_sitemap_shape_refresh();
