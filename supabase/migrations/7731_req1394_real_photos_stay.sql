-- 7731 (REQ-1394): a car's real photos stay on its page when a studio view goes live.
-- What went wrong (Dec 25): with a live render the gallery was the renders plus only the photos that passed 5810's
-- stricter filter. Photos the page showed a minute earlier (the gallery of 5064/6600) left it: the Elantra kept only its
-- render, the C-Class lost its main photo. Now every real photo the car's page shows without a render stays after the
-- renders. The one photo left out is a photo whose own studio cut-out (studio_extra) is live: it is shown once.
-- SCHEMA_MARKER 7731.
alter function app.public_listing_photos(uuid) rename to public_listing_photos_pre7731;
create function app.public_listing_photos(p_vehicle uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare g jsonb := app.public_listing_photos_pre7731(p_vehicle); v_all jsonb;
begin
  if jsonb_typeof(g) <> 'array' or not app.photo_has_live_render(p_vehicle) then return g; end if;
  -- the studio views first, then the real photos in the page's own order, then anything else the wrapped gallery held
  with g0 as (
    select x.e, x.n, exists (select 1 from vehicle_photos r where r.vehicle_id = p_vehicle and r.r48 and r.processed_path = x.e ->> 'path') as render
      from jsonb_array_elements(g) with ordinality x(e, n)
  ), real as (
    select t.e || jsonb_build_object('is_cover', false) as e, t.n
      from jsonb_array_elements(app.photo_fallback_gallery(p_vehicle)) with ordinality t(e, n)
     where not coalesce((t.e ->> 'sample')::boolean, false) and not coalesce((t.e ->> 'placeholder')::boolean, false)
       and not exists (select 1 from vehicle_photos r where r.vehicle_id = p_vehicle and r.r48 and r.processed_path = t.e ->> 'path')
       and not exists (select 1 from vehicle_photos ph join vehicle_photos c on c.r48_source = ph.id
                        where ph.vehicle_id = p_vehicle and ph.processed_path = t.e ->> 'path' and app.photo_render_live(c))
  ), al as (
    select e, 1 as part, n from g0 where render
    union all select e, 2, n from real
    union all select e, 3, n from g0 where not render and not exists (select 1 from real where real.e ->> 'path' = g0.e ->> 'path')
  )
  select coalesce(jsonb_agg(e order by part, n), '[]'::jsonb) into v_all from al;
  return v_all;
end $$;
revoke all on function app.public_listing_photos(uuid) from public;
do $$
declare r record;
begin
  -- the same callers as the function it wraps
  for r in select a.grantee::regrole::text who from pg_proc p, aclexplode(p.proacl) a
            where p.oid = 'app.public_listing_photos_pre7731(uuid)'::regprocedure and a.grantee <> 0 loop
    execute format('grant execute on function app.public_listing_photos(uuid) to %I', r.who);
  end loop;
  perform app.listing_cache_refresh(array(select l.vehicle_id from vehicle_listings l where l.status in ('published', 'paused')));
end $$;
revoke all on function app.public_listing_photos_pre7731(uuid) from public, anon, authenticated;
grant execute on function app.public_listing_photos_pre7731(uuid) to service_role;
