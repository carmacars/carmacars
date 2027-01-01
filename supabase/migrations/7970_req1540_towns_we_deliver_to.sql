-- REQ-1540: people search "<make> rental <town>" and our make pages stand on page two: they said nothing about the town. The bigger places of
-- Ontario we deliver to, each with its page, its distance and the delivery fee from our own price rule (app.place_delivery).
set search_path = public, app, extensions, pg_catalog;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7970: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
-- the fee a place page names is the fee of a quote (app.delivery_fee): road km, with the km the base fee includes taken off. It charged every
-- straight km from the first, so a page near us named a higher fee than the offer
select pg_temp.patch_fn(f, 'v_base + round(s.delivery_per_km_cents * v_km)::bigint',
         format('v_base + round(s.delivery_per_km_cents * greatest(round(app.distance_km(s.company_latitude, s.company_longitude, %s) * s.delivery_road_factor, 1) - s.delivery_included_km, 0))::bigint', pt))
  from (values ('app.place_delivery(places)'::regprocedure, 'p.lat::numeric, p.lng::numeric'), ('public.delivery_to_point(numeric,numeric)'::regprocedure, 'p_lat, p_lng')) v(f, pt);

create function public.delivery_towns(p_limit integer default 14) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', z.name, 'path', z.path, 'km', z.d ->> 'km', 'fee_cents', z.d -> 'fee_from_cents') order by (z.d ->> 'km')::numeric, z.name), '[]'::jsonb)
    from (select t.name, app.place_hub_link('rental', 'car-rental', t) path, app.place_delivery(t) d
            from (select p.* from places p join place_regions r on r.id = p.region_id and r.is_enabled
                   where p.is_active and p.kind = 5 and p.population is not null and app.place_km(p) <= (select place_delivery_reach_km from app.settings())
                   order by p.population desc, p.id limit least(greatest(coalesce(p_limit, 14), 1), 40)) t) z
$$;
revoke all on function public.delivery_towns(integer) from public, anon, authenticated;
grant execute on function public.delivery_towns(integer) to service_role;
