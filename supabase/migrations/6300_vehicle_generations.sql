-- 6300_vehicle_generations.sql
-- REQ-848 (owner, Dec 10 2026): "if there's a card that has like 3 or 4 model years that are the same in a generation, then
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

-- the cars of a page: a model year page and its trims count the cars of every year of its generation
create or replace function app.vpage_inventory(p_make text, p_model text, p_year integer, p_trim text, p_group text, p_premium boolean) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with run as (select coalesce((select g.years from app.vpage_gen_all(p_make, p_model) g where g.year = p_year), array[p_year]) years where p_model is not null and p_year is not null),
       c as materialized (select * from app.vpage_cars()),
       exact as (select * from c where c.make_slug = p_make and (p_model is null or c.model_slug = p_model)
                                   and (p_year is null or c.year = any (coalesce((select years from run), array[p_year])))
                                   and (p_trim is null or c.trim_slug = p_trim)),
       same as (select * from c where p_model is not null and c.make_slug = p_make and c.model_slug = p_model and not exists (select 1 from exact e where e.vehicle_id = c.vehicle_id)),
       ref as (select coalesce((select min(daily_rate_cents) from exact), (select min(daily_rate_cents) from same),
                               (select percentile_disc(0.5) within group (order by daily_rate_cents) from c where c.premium = p_premium)) cents),
       sim as (select c.* from c, ref where not exists (select 1 from exact e where e.vehicle_id = c.vehicle_id) and not exists (select 1 from same s where s.vehicle_id = c.vehicle_id)
                order by (c.body_group = p_group) desc, (c.premium = p_premium) desc, abs(coalesce(c.daily_rate_cents, 0) - coalesce(ref.cents, 0)), c.first_published_at limit 6)
  select jsonb_build_object(
    'exact', coalesce((select jsonb_agg(app.public_listing_row(e.vehicle_id) || jsonb_build_object('trim_slug', e.trim_slug) order by e.is_sample, e.daily_rate_cents nulls last, e.first_published_at) from exact e), '[]'::jsonb),
    'same_model', coalesce((select jsonb_agg(app.public_listing_row(s.vehicle_id) order by abs(s.year - coalesce(p_year, s.year)), s.is_sample, s.daily_rate_cents nulls last) from (select * from same limit 6) s), '[]'::jsonb),
    'similar', coalesce((select jsonb_agg(app.public_listing_row(s.vehicle_id) order by (s.body_group = p_group) desc, (s.premium = p_premium) desc, s.daily_rate_cents nulls last) from sim s), '[]'::jsonb),
    'real_exact', (select count(*) from exact where not is_sample),
    'lastmod', (select max(content_updated_at) from exact where not is_sample))
$$;

-- the language versions: an older year's address is the run's newest year's (the same car backs it), so the sitemap and the
-- "has a language version" check name one address for a generation
alter function app.vehicle_language_paths() rename to vehicle_language_paths_pre6300;
create function app.vehicle_language_paths() returns table (path text, lastmod timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with old as materialized (select g.make_slug, g.model_slug, g.year, g.last_year from app.vpage_gen_all(null, null) g where g.year < g.last_year),
  p as (select x.path, x.lastmod, regexp_match(x.path, '^/(?:cars|t/[^/]+)/([^/]+)/([^/]+)/((?:19|20)[0-9]{2})(?:/|$)') m from app.vehicle_language_paths_pre6300() x)
  select coalesce(case when o.last_year is not null then regexp_replace(p.path, '/' || p.m[3] || '(/|$)', '/' || o.last_year || '\1') end, p.path), max(p.lastmod)
    from p left join old o on p.m is not null and o.make_slug = p.m[1] and o.model_slug = p.m[2] and o.year = p.m[3]::integer
   group by 1
$$;
select pg_temp.copy_grants('app.vehicle_language_paths()'::regprocedure, 'app.vehicle_language_paths_pre6300()'::regprocedure);
revoke all on function app.vehicle_language_paths_pre6300() from public, anon, authenticated;

-- the year x place sitemap files (5994): not the older years of a run (the numbering keeps its gaps, the files take ranges)
alter function app.vpage_year_indexed(integer, integer) rename to vpage_year_indexed_pre6300;
create function app.vpage_year_indexed(p_from integer, p_to integer) returns table (ord integer, make_slug text, model_slug text, year smallint, lastmod timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with t as (select * from app.vpage_year_indexed_pre6300(p_from, p_to)),
       old as materialized (select g.make_slug, g.model_slug, g.year from app.vpage_gen_all(null, null) g where g.year < g.last_year)
  select t.* from t where not exists (select 1 from old o where o.make_slug = t.make_slug and o.model_slug = t.model_slug and o.year = t.year)
$$;
select pg_temp.copy_grants('app.vpage_year_indexed(integer, integer)'::regprocedure, 'app.vpage_year_indexed_pre6300(integer, integer)'::regprocedure);
revoke all on function app.vpage_year_indexed_pre6300(integer, integer) from public, anon, authenticated;
