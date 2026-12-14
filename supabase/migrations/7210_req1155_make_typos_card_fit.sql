-- 7210: REQ-1155 (make typos cannot come back), REQ-1154 card framing. Owner, Dec 14 2026: the brand filter lists "Mecedes Benz" and
-- "Mercedes Benz"; many cards show the car small and far back in the frame.
-- 1. app.car_make: a name one typed letter from a make we know (six letters or more, one make only) is that make, so a typo
--    saved by anyone is stored as the make (the same rule as web/src/features/vin/car-identity.ts carMake).
-- 2. every car on file is read through the rule again (the typo cars become Mercedes-Benz).
-- 3. app.photo_car_box: a render has a box from the studio check (r45.gate.measures.car) even with no matte yet, so
--    every studio render is framed at the sample car's size (lib/car-fit.ts), not only the ones with a matte.
-- 4. the cached listing rows are built again.

create function app.car_key_near(a text, b text) returns boolean language plpgsql immutable parallel safe as $$
declare i int := 1; la int := length(a); lb int := length(b);
begin
  if a = b or abs(la - lb) > 1 then return false; end if;
  while i <= la and i <= lb and substr(a, i, 1) = substr(b, i, 1) loop i := i + 1; end loop;
  if la = lb then return substr(a, i + 1) = substr(b, i + 1); end if;
  if la < lb then return substr(a, i) = substr(b, i + 1); end if;
  return substr(a, i + 1) = substr(b, i);
end $$;
revoke all on function app.car_key_near(text, text) from public;
grant execute on function app.car_key_near(text, text) to service_role;

create or replace function app.car_make(p text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(
    (select n.make from car_make_names n where n.key = app.car_key(p)),
    (select min(n.make) from car_make_names n
      where length(app.car_key(p)) >= 6 and length(n.key) >= 6 and app.car_key_near(app.car_key(p), n.key)
     having count(distinct n.make) = 1),
    nullif(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), ''), p)
$$;

-- every car on file: the trigger (3151) writes the make and the family
update vehicles set make = app.car_make(make) where make is distinct from app.car_make(make);

create or replace function app.photo_car_box(p_vehicle uuid, p_path text) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(
    (select k.box from site_cutouts k where k.vehicle_id = p_vehicle and k.source_path = p_path and k.kind = 'matte' and jsonb_typeof(k.box) = 'object'
      order by (k.shot = 'left') desc limit 1),
    (select vp.r45 #> '{gate,measures,car}' from vehicle_photos vp
      where vp.vehicle_id = p_vehicle and vp.processed_path = p_path
        and jsonb_typeof(vp.r45 #> '{gate,measures,car}') = 'object'
        and (vp.r45 #>> '{gate,measures,car,w}')::numeric > 0.1 and (vp.r45 #>> '{gate,measures,car,h}')::numeric > 0.05
      limit 1))
$$;

select app.listing_cache_refresh(array(select l.vehicle_id from vehicle_listings l where l.status in ('published', 'paused')));
select app.seo_snapshot_refresh();
