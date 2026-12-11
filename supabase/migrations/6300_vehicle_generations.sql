-- 6300_vehicle_generations.sql
-- REQ-843 (owner, Dec 10 2026): "if there's a card that has like 3 or 4 model years that are the same in a generation, then
-- the SEO page should be for that generation, and then within that it should list each of the model years ... so that that
-- generation hits the SEO and people that search for the year show up to the same page".
-- A generation is a run of consecutive model years of one model whose EPA powertrains (engine, drive, fuel, ratings) and
-- Canadian trim lineup are the same. The newest year of the run is its page: the older years answer 301 with it (the
-- website, web/src/features/vehicles/data.ts) and leave every sitemap. The year page lists every year of its run.
-- No applied migration is edited: vpage_all and vpage_trim_indexed are wrapped.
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

-- the runs: every model year from vpage_min_year with the first, last and all years of its run (a null filter is every make or model)
create or replace function app.vpage_gen_all(p_make text default null, p_model text default null)
returns table (make_slug text, model_slug text, year integer, first_year integer, last_year integer, years integer[])
language sql stable security definer set search_path = public, app, pg_temp as $$
  with y as (
    select cy.make_slug mk, cy.model_slug md, cy.year::integer yr,
           case when cy.powertrains > 0 and jsonb_typeof(cy.variants) = 'array' and jsonb_array_length(cy.variants) > 0 then
             md5(coalesce((select string_agg(concat_ws('|', v ->> 'epa_model', v ->> 'displ', v ->> 'cyl', v ->> 'turbo', v ->> 'super', v ->> 'drive', v ->> 'trans', v ->> 'fuel',
                                  v ->> 'vclass', v ->> 'l100_comb', v ->> 'kwh100', v ->> 'ev_range_km'), ';' order by concat_ws('|', v ->> 'epa_model', v ->> 'displ', v ->> 'cyl', v ->> 'turbo', v ->> 'super', v ->> 'drive', v ->> 'trans', v ->> 'fuel', v ->> 'l100_comb'))
                             from jsonb_array_elements(cy.variants) v), '')
               || '#' || coalesce((select string_agg(t.slug, ',' order by t.slug) from vehicle_catalog_trims t
                                    where t.make_slug = cy.make_slug and t.model_slug = cy.model_slug and t.year = cy.year), ''))
           else 'solo-' || cy.year end sig
      from vehicle_catalog_years cy
     where (p_make is null or cy.make_slug = lower(btrim(p_make))) and (p_model is null or cy.model_slug = lower(btrim(p_model)))
       and cy.year >= (app.settings()).vpage_min_year),
  b as (select y.*, case when y.sig is distinct from lag(y.sig) over (partition by y.mk, y.md order by y.yr) then 1 else 0 end brk from y),
  g as (select b.*, sum(b.brk) over (partition by b.mk, b.md order by b.yr) grp from b)
  select g.mk, g.md, g.yr, min(g.yr) over w, max(g.yr) over w, array_agg(g.yr) over w
    from g window w as (partition by g.mk, g.md, g.grp order by g.yr rows between unbounded preceding and unbounded following)
$$;

-- the public read of one model's runs: [{first, last, years}], newest run first (the run's newest year is its page)
create or replace function public.vehicle_generations(p_make text, p_model text) returns jsonb
language sql stable security invoker set search_path = public, app as $$
  select coalesce(jsonb_agg(jsonb_build_object('first', r.first_year, 'last', r.last_year, 'years', r.years) order by r.last_year desc), '[]'::jsonb)
    from (select distinct g.first_year, g.last_year, g.years from app.vpage_gen_all(p_make, p_model) g) r
$$;
revoke all on function app.vpage_gen_all(text, text) from public, anon, authenticated;
grant execute on function app.vpage_gen_all(text, text) to service_role;
revoke all on function public.vehicle_generations(text, text) from public;
grant execute on function public.vehicle_generations(text, text) to anon, authenticated, service_role;

-- the address list: an older year of a run and its trims are not in it (they answer 301)
alter function app.vpage_all(text) rename to vpage_all_pre6300;
create function app.vpage_all(p_make text default null) returns table (level text, make_slug text, path text, lastmod timestamptz, indexable boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with old as materialized (select g.make_slug, g.model_slug, g.year from app.vpage_gen_all(p_make, null) g where g.year < g.last_year)
  select a.level, a.make_slug, a.path, a.lastmod,
         a.indexable and not (a.level in ('year', 'trim') and exists (select 1 from old o
           where o.make_slug = a.make_slug and o.model_slug = split_part(a.path, '/', 4) and o.year::text = split_part(a.path, '/', 5)))
    from app.vpage_all_pre6300(p_make) a
$$;
select pg_temp.copy_grants('app.vpage_all(text)'::regprocedure, 'app.vpage_all_pre6300(text)'::regprocedure);
revoke all on function app.vpage_all_pre6300(text) from public, anon, authenticated;

-- the trims of the place and colour sitemaps: not those of an older year of a run
alter function app.vpage_trim_indexed(integer, integer) rename to vpage_trim_indexed_pre6300;
create function app.vpage_trim_indexed(p_from integer, p_to integer) returns table (ord integer, make_slug text, model_slug text, year smallint, slug text, lastmod timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with t as (select * from app.vpage_trim_indexed_pre6300(p_from, p_to)),
       old as materialized (select g.make_slug, g.model_slug, g.year from app.vpage_gen_all(null, null) g where g.year < g.last_year)
  select t.* from t where not exists (select 1 from old o where o.make_slug = t.make_slug and o.model_slug = t.model_slug and o.year = t.year)
$$;
select pg_temp.copy_grants('app.vpage_trim_indexed(integer, integer)'::regprocedure, 'app.vpage_trim_indexed_pre6300(integer, integer)'::regprocedure);
revoke all on function app.vpage_trim_indexed_pre6300(integer, integer) from public, anon, authenticated;
