-- REQ-1342 (Dec 25): the Honda Civic page listed two Rolls-Royces as "similar". The exotic makes were missing from the premium
-- list, and when a class ran short the list was filled from the other price band. A similar model now shares the price band.
create or replace function app.vpage_premium(p_make text) returns boolean
language sql immutable as $$
  select p_make = any (array['acura', 'alfa-romeo', 'audi', 'bmw', 'cadillac', 'genesis', 'infiniti', 'jaguar', 'land-rover', 'lexus', 'lincoln',
                             'lucid', 'mercedes-benz', 'polestar', 'porsche', 'rivian', 'tesla', 'volvo', 'maserati',
                             'aston-martin', 'bentley', 'bugatti', 'ferrari', 'lamborghini', 'lotus', 'maybach', 'mclaren', 'rolls-royce'])
$$;

create or replace function app.vpage_similar_models(p_make text, p_model text, p_year integer, p_vclass text, p_l100 numeric, p_kwh numeric) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.j order by x.ord), '[]'::jsonb) from (
    select jsonb_build_object('make', mk.name, 'model', m.name, 'year', y.year, 'path', app.vpage_path(y.make_slug, y.model_slug, y.year), 'l100_min', y.l100_min,
                              'kwh100_min', y.kwh100_min, 'ev_range_max', y.ev_range_max, 'fuels', y.fuels) j,
           row_number() over (order by abs(coalesce(y.l100_min, 0) - coalesce(p_l100, 0)) + abs(coalesce(y.kwh100_min, 0) - coalesce(p_kwh, 0)), m.name) ord
      from vehicle_catalog_years y join vehicle_catalog_models m on m.make_slug = y.make_slug and m.slug = y.model_slug
      join vehicle_catalog_makes mk on mk.slug = y.make_slug
     where p_vclass is not null and y.vclass = p_vclass and y.year = p_year and not (y.make_slug = p_make and y.model_slug = p_model) and y.powertrains > 0
       and app.vpage_premium(y.make_slug) = app.vpage_premium(p_make)
     order by 2 limit 6) x
$$;
