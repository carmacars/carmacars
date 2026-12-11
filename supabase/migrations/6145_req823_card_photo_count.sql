-- 6145 (REQ-823): every car card shows all its photos again (hover scroll on a computer, swipe on a phone, the dots).
-- What went wrong: the card's photo count is the listing row's 'rendered' (3701). 5064's fallback (a car with no live
-- studio render, which is every car today) returns the row as it was before release 50, without 'rendered', so
-- components/CarCard.tsx read 1 and drew a single photo with no dots: the hover and swipe of REQ-317/420 never started.
-- Now: when the row has no 'rendered', it is the number of real photos in the car's public gallery (the same list the card
-- loads its slides from, app.public_listing_photos). Sample and placeholder photos count 0, as before.
-- No applied migration is edited: app.photo_row_cover is wrapped (same signature, grants kept). SCHEMA_MARKER 6145.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
  execute format('revoke all on function %s from public, anon, authenticated', p_old);
end $$;

alter function app.photo_row_cover(uuid, jsonb) rename to photo_row_cover_pre6145;
create function app.photo_row_cover(p_vehicle uuid, r jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare o jsonb := app.photo_row_cover_pre6145(p_vehicle, r);
begin
  if o is null or jsonb_typeof(o -> 'rendered') = 'number' then return o; end if;
  if jsonb_typeof(o -> 'cover') <> 'object' or coalesce((o #>> '{cover,sample}')::boolean, false)
     or coalesce((o #>> '{cover,placeholder}')::boolean, false) then
    return o || jsonb_build_object('rendered', 0);
  end if;
  return o || jsonb_build_object('rendered', (
    select count(*) from jsonb_array_elements(coalesce(app.public_listing_photos(p_vehicle), '[]'::jsonb)) e
     where jsonb_typeof(e) = 'object' and nullif(e ->> 'path', '') is not null
       and not coalesce((e ->> 'sample')::boolean, false) and not coalesce((e ->> 'placeholder')::boolean, false)));
end $$;
comment on function app.photo_row_cover(uuid, jsonb) is 'REQ-823 (6145): the row always carries rendered, the number of real photos the card may show.';
select pg_temp.copy_grants('app.photo_row_cover(uuid, jsonb)'::regprocedure, 'app.photo_row_cover_pre6145(uuid, jsonb)'::regprocedure);

-- the listing cache and the landing pages' snapshots carry the count
do $$
begin
  perform app.listing_cache_refresh(array(select l.vehicle_id from vehicle_listings l where l.status in ('published', 'paused')));
  perform app.seo_snapshot_refresh();
exception when undefined_function then null;
end $$;
