-- REQ-785 (Dec 6, incident #457): Google shows /t/one-way-car-rental/gmc/hummer-ev-pickup in search and it answers 404. The
-- catalog's model is "hummer-ev"; "pickup" is a body word the catalog import drops from model names (normalise.ts GENERIC).
-- A model address that is a catalog model plus body or drive words now answers 301 to that model's page in every tree
-- (/cars, /buy, /t/<term>), like another spelling already does (0097).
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

alter function app.vehicle_model_page(text, text) rename to vehicle_model_page_pre6025;
create function app.vehicle_model_page(p_make text, p_model text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb;
  v_make text := lower(btrim(p_make));
  v_model text := lower(btrim(p_model));
  v_plain text;
begin
  v := app.vehicle_model_page_pre6025(p_make, p_model);
  if v is not null then return v; end if;
  -- the same word list as web/src/features/vehicles/normalise.ts GENERIC
  v_plain := array_to_string(array(select t from unnest(string_to_array(v_model, '-')) with ordinality u(t, n)
    where t <> all (array['2wd', '4wd', 'awd', 'fwd', 'rwd', '4x4', '4x2', '4matic', 'xdrive', 'sdrive', 'quattro', '4motion', 'all4',
                          'pickup', 'cab', 'chassis', 'sedan', 'coupe', 'convertible', 'cabriolet', 'roadster', 'hatchback', 'wagon',
                          'van', 'cargo', 'passenger', 'suv', 'crossover', 'ffv', 'doors', '2dr', '4dr', '5dr', '3dr', 'door', 'shawd', 'efour'])
    order by n), '-');
  if v_plain = '' or v_plain = v_model then return null; end if;
  v := app.vehicle_model_page_pre6025(v_make, v_plain);
  if v is null or v ? 'redirect' then return v; end if;
  return jsonb_build_object('redirect', app.vpage_path(v_make, v_plain));
end $$;
select pg_temp.copy_grants('app.vehicle_model_page(text, text)'::regprocedure, 'app.vehicle_model_page_pre6025(text, text)'::regprocedure);
revoke all on function app.vehicle_model_page_pre6025(text, text) from public, anon, authenticated;
grant execute on function app.vehicle_model_page_pre6025(text, text) to service_role;

-- the stored site-check 404 of that page (the next check finds the 301)
delete from app.gsc_url_inspection where path = '/t/one-way-car-rental/gmc/hummer-ev-pickup' and state ~* 'seen by the site check';
