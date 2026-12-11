-- REQ-785 (Dec 6): Googlebot got 500s on /rent-vs-own city pages after train 3. Every renting vs owning page took about 6 s in
-- the database (vps-ops db-explain, Dec 6 10:20Z): its "nearby cities" list called app.place_enabled, app.place_km and
-- app.settings once per row over all 5,223 city places, past the site's 5 s statement limit. The same list is in
-- sitemap_families and tracker_install_places. app.near_cities reads the origin and the delivery reach once and does the
-- distance in one pass, with the same rules: an active kind 5 place, its region enabled, a known position, within reach,
-- nearest first.

create function app.near_cities(p_limit integer) returns table (slug text, name text, km numeric)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with o as (select (x.o ->> 'lat')::numeric lat, (x.o ->> 'lng')::numeric lng, (app.settings()).place_delivery_reach_km reach
               from (select app.place_origin() o) x),
  c as (select p.slug, p.name, round(app.distance_km(o.lat, o.lng, p.lat::numeric, p.lng::numeric), 0) km, o.reach
          from places p join place_regions r on r.id = p.region_id and r.is_enabled, o
         where p.kind = 5 and p.is_active and p.lat is not null)
  select c.slug, c.name, c.km from c where c.km <= c.reach order by c.km, c.slug limit greatest(coalesce(p_limit, 20), 0)
$$;
revoke all on function app.near_cities(integer) from public, anon, authenticated;
grant execute on function app.near_cities(integer) to service_role;

-- from the live definition (2402 wrapper calls this one); only 'cities' changed
create or replace function public.rent_vs_own_page_pre2402(p_make text, p_model text, p_year integer, p_city text default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  mk vehicle_catalog_makes; md vehicle_catalog_models; v_city jsonb;
begin
  select * into mk from vehicle_catalog_makes where slug = p_make;
  select * into md from vehicle_catalog_models where make_slug = p_make and slug = p_model;
  if mk.slug is null or md.slug is null or not exists (select 1 from vehicle_catalog_years where make_slug = p_make and model_slug = p_model and year = p_year) then return null; end if;
  if p_city is not null then
    select jsonb_build_object('slug', p.slug, 'name', p.name) into v_city from places p where p.slug = p_city and p.kind = 5 and app.place_enabled(p);
    if v_city is null then return null; end if;
  end if;
  return jsonb_build_object('make', mk.name, 'model', md.name, 'year', p_year, 'make_slug', mk.slug, 'model_slug', md.slug, 'city', v_city,
    'years', (select coalesce(jsonb_agg(y.year order by y.year desc), '[]'::jsonb) from vehicle_catalog_years y where y.make_slug = p_make and y.model_slug = p_model and y.year >= extract(year from now())::integer - 11),
    'cities', (select coalesce(jsonb_agg(jsonb_build_object('slug', x.slug, 'name', x.name) order by x.km, x.slug), '[]'::jsonb) from app.near_cities(20) x))
    || public.rent_vs_own_inputs(mk.name, md.name, p_year, p_city);
end $$;

-- from the live definition (3231); only the cities step changed
create or replace function public.sitemap_families() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with s as (select * from app.settings()),
  ev as (select '/events/' || slug path, updated_at lastmod from seo_events where is_active),
  ap as (select '/airport-car-rental/' || lower(code) path, updated_at lastmod from airports where is_active),
  pop as (select y.make_slug, y.model_slug, y.year::integer y from vehicle_catalog_popular p join vehicle_catalog_years y on y.make_slug = p.make_slug and y.model_slug = p.model_slug
           where y.year >= greatest(extract(year from now())::integer - 11, (select vpage_min_year from s))),
  cities as (select n.slug from app.near_cities(20) n),
  rvo as (select '/rent-vs-own/' || make_slug || '/' || model_slug || '/' || y path, null::timestamptz lastmod from pop
          union all
          select '/rent-vs-own/' || make_slug || '/' || model_slug || '/' || y || '/' || c.slug, null from pop, cities c where pop.y >= extract(year from now())::integer - 2),
  hubs as (select x path, null::timestamptz lastmod from unnest(array['/events', '/airport-car-rental', '/rent-vs-own', '/deals']) x
           union all select '/trackers', null from s where s.tracker_product_enabled)
  select coalesce(jsonb_agg(jsonb_build_object('path', path, 'lastmod', lastmod)), '[]'::jsonb) from (select * from hubs union all select * from ev union all select '/deals/' || (d ->> 'slug'), null::timestamptz from jsonb_array_elements(public.promo_deals()) d union all select * from ap union all select * from rvo limit 45000) a
$$;

-- from the live definition (3231)
create or replace function public.tracker_install_places(p_limit integer default 60) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'km', round(c.km)) order by c.km, c.slug), '[]'::jsonb)
    from app.settings() s, app.near_cities(greatest(1, least(coalesce(p_limit, 60), 300))) c
   where s.tracker_product_enabled
$$;
