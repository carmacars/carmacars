-- REQ-1202: a partner car with no known model year holds a placeholder year (vehicles.year_approximate, 0093).
-- Photo alt text (which also names the public picture files) and the studio's car facts must leave it out.
create or replace function app.photo_alt_text(p_vehicle uuid, p_shot text) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select concat_ws(' ', case when not v.year_approximate then v.year::text end, v.make, v.model, nullif(v.trim, ''))
         || coalesce(' in ' || lower(nullif(v.colour, '')), '') || ', ' || lower(s.label) || ' view'
    from vehicles v, listing_shot_types s where v.id = p_vehicle and s.code = p_shot
$$;
create or replace function app.photo_r45_car(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('year', case when not v.year_approximate then v.year end, 'make', v.make, 'model', v.model, 'trim', v.trim, 'colour', v.colour)) from vehicles v where v.id = p_vehicle
$$;
-- Stored alt texts that start with the placeholder.
update vehicle_photos ph set alt_text = substr(ph.alt_text, length(v.year::text) + 2)
  from vehicles v
 where v.id = ph.vehicle_id and v.year_approximate and ph.alt_text like v.year::text || ' %';
