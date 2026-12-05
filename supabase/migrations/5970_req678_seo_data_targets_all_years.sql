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

-- REQ-678 competitors: other makes' models of the same model year and the same EPA class, from the catalog's own rows
-- (the page says so). Closest combined fuel use first when vehicle_specs has it for both, then by name. Five at most.
create or replace function public.vehicle_rivals(p_make text, p_model text, p_year integer) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with me as (
    select y.make_slug, y.model_slug, coalesce(y.vclass, md.vclass) vclass
      from vehicle_catalog_years y join vehicle_catalog_makes mk on mk.slug = y.make_slug and lower(mk.name) = lower(p_make)
      join vehicle_catalog_models md on md.make_slug = y.make_slug and md.slug = y.model_slug and lower(md.name) = lower(p_model)
     where y.year = p_year limit 1),
  mine as (select nullif(s.value, '')::numeric v from me join vehicle_catalog_makes mk on mk.slug = me.make_slug join vehicle_catalog_models md on md.make_slug = me.make_slug and md.slug = me.model_slug
             join vehicle_specs s on lower(s.make) = lower(mk.name) and lower(s.model) = lower(md.name) and s.year = p_year and s.field = 'fuel_combined_l100' and s.value ~ '^[0-9.]+$' limit 1),
  rivals as (
    select mk.name make, md.name model, app.vpage_path(mk.name, md.name, p_year) path,
           (select nullif(s.value, '')::numeric from vehicle_specs s where lower(s.make) = lower(mk.name) and lower(s.model) = lower(md.name) and s.year = p_year
               and s.field = 'fuel_combined_l100' and s.value ~ '^[0-9.]+$' limit 1) l100
      from me join vehicle_catalog_years y on y.year = p_year and y.make_slug <> me.make_slug and coalesce(y.vclass, '') = coalesce(me.vclass, '~')
      join vehicle_catalog_makes mk on mk.slug = y.make_slug
      join vehicle_catalog_models md on md.make_slug = y.make_slug and md.slug = y.model_slug)
  select coalesce(jsonb_agg(jsonb_build_object('name', r.make || ' ' || r.model, 'path', r.path, 'l100', r.l100, 'vclass', (select vclass from me)) order by r.ord), '[]'::jsonb)
    from (select r.*, row_number() over (order by abs(coalesce(r.l100, 0) - coalesce((select v from mine), 0)) * (r.l100 is not null and exists (select 1 from mine))::int, r.make, r.model) ord from rivals r) r
   where r.ord <= 5
$$;
revoke all on function public.vehicle_rivals(text, text, integer) from public, anon, authenticated;
grant execute on function public.vehicle_rivals(text, text, integer) to service_role;
