-- REQ-678 (Dec 5): the seo-data load covers every model year of every catalog model, not only the popular models of
-- the last 12 years. Order: the fleet, then the popular models, then every other catalog model; models with no
-- vehicle_specs row yet come first inside each group, newest year first. Same signature (2001); the cap is now 12000.
create or replace function app.server_seo_data_targets(p_limit integer default 400) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with fleet as (
    select distinct v.make, v.model, v.year::integer as year, 0 pri from vehicles v join vehicle_listings l on l.vehicle_id = v.id
     where l.status = 'published' and v.year is not null and v.make is not null and v.model is not null),
  everything as (
    select mk.name make, md.name model, y.year::integer as year,
           case when exists (select 1 from vehicle_catalog_popular p where p.make_slug = y.make_slug and p.model_slug = y.model_slug) then 1 else 2 end pri
      from vehicle_catalog_years y join vehicle_catalog_makes mk on mk.slug = y.make_slug
      join vehicle_catalog_models md on md.make_slug = y.make_slug and md.slug = y.model_slug),
  one as (select distinct on (lower(make), lower(model), year) make, model, year, pri from (select * from fleet union all select * from everything) a
           order by lower(make), lower(model), year, pri)
  select coalesce(jsonb_agg(jsonb_build_object('make', x.make, 'model', x.model, 'year', x.year)), '[]'::jsonb)
    from (select o.* from one o
           order by o.pri,
                    exists (select 1 from vehicle_specs s where lower(s.make) = lower(o.make) and lower(s.model) = lower(o.model) and s.year = o.year),
                    o.year desc, o.make, o.model
           limit greatest(least(p_limit, 12000), 1)) x
$$;
