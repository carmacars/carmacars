-- 6301_vehicle_generations_definer.sql
-- REQ-848 hotfix: public.vehicle_generations (6300) was security invoker, so the website's anonymous call was refused by
-- app.vpage_gen_all (service role only), the page code swallowed the error and no year was ever grouped on production.
-- Like the other public vehicle reads it is security definer with a pinned search path; it reads public catalog data only.
create or replace function public.vehicle_generations(p_make text, p_model text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('first', r.first_year, 'last', r.last_year, 'years', r.years) order by r.last_year desc), '[]'::jsonb)
    from (select distinct g.first_year, g.last_year, g.years from app.vpage_gen_all(p_make, p_model) g) r
$$;
revoke all on function public.vehicle_generations(text, text) from public;
grant execute on function public.vehicle_generations(text, text) to anon, authenticated, service_role;
