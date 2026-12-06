-- REQ-829 (Dec 6): /rent-vs-own/<make>/<model>/<year>/<city> hit the 5 s statement timeout of the public role on every view
-- (30 timeouts in 10 minutes after train 3). Cause: the page's list of the 20 nearest cities read every row of places of kind 5,
-- and for each row ran app.place_origin() and app.place_km() (twice) and app.place_enabled(). Measured on a local database with
-- 300 000 city rows: 103 s; now 0.2 s. The list does not depend on the page. It now reads only the cities inside the box around the
-- business address that holds the delivery reach (an index on kind 5 by lat and lng; a one-row subselect each, so the database uses the index), then applies the same exact test, so the
-- 20 cities are the same ones. No applied migration is edited: the function is patched from its own definition.

create index if not exists places_city_geo_idx on places (lat, lng) where kind = 5;

-- The box around the origin that holds every place within the delivery reach: a degree of latitude is at least 100 km, and a
-- degree of longitude at least 100 km times the cosine of the highest latitude of the box (never below 0.2). Wider than needed,
-- never narrower; the exact distance test still decides.
create function app.place_box() returns table (lat0 numeric, lat1 numeric, lng0 numeric, lng1 numeric)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select o.lat - r.km / 100.0, o.lat + r.km / 100.0,
         o.lng - r.km / (100.0 * greatest(0.2, cos(radians(least(89.0, abs(o.lat) + r.km / 100.0))))),
         o.lng + r.km / (100.0 * greatest(0.2, cos(radians(least(89.0, abs(o.lat) + r.km / 100.0)))))
    from (select (app.place_origin() ->> 'lat')::numeric lat, (app.place_origin() ->> 'lng')::numeric lng) o,
         (select (app.settings()).place_delivery_reach_km::numeric km) r
$$;
revoke all on function app.place_box() from public;
grant execute on function app.place_box() to service_role;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'REQ-829: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.rent_vs_own_page_pre2402(text, text, integer, text)'::regprocedure,
  $o$from places p where p.kind = 5 and app.place_enabled(p) and app.place_km(p) <= (app.settings()).place_delivery_reach_km$o$,
  $n$from places p where p.kind = 5 and p.lat between (select lat0 from app.place_box())::real and (select lat1 from app.place_box())::real and p.lng between (select lng0 from app.place_box())::real and (select lng1 from app.place_box())::real and app.place_enabled(p) and app.place_km(p) <= (app.settings()).place_delivery_reach_km$n$);
