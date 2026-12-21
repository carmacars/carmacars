-- REQ-785 (Dec 6): 6022 went live and renting vs owning pages still took 4 s (vps-ops db-explain 12:05Z). The planner
-- inlined 6022's "o" step, so app.settings() and app.place_origin() still ran once per place row (5,223). Here they are
-- read once into variables before the one-pass query. Same rows, same order as 6022.
create or replace function app.near_cities(p_limit integer) returns table (slug text, name text, km numeric)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
#variable_conflict use_column
declare
  v_o jsonb := app.place_origin();
  v_lat numeric := (v_o ->> 'lat')::numeric;
  v_lng numeric := (v_o ->> 'lng')::numeric;
  v_reach numeric := (app.settings()).place_delivery_reach_km;
begin
  return query
    select c.slug, c.name, c.km
      from (select p.slug, p.name, round(app.distance_km(v_lat, v_lng, p.lat::numeric, p.lng::numeric), 0) km
              from places p join place_regions r on r.id = p.region_id and r.is_enabled
             where p.kind = 5 and p.is_active and p.lat is not null) c
     where c.km <= v_reach
     order by c.km, c.slug
     limit greatest(coalesce(p_limit, 20), 0);
end $$;
