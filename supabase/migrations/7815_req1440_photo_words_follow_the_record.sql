-- REQ-1440: when a car's colour is corrected, the words about its pictures follow: stored alt texts, the alt texts of the
-- page copy, waiting studio jobs, and the descriptions inside the public files (stamped again by the metadata backfill).
create or replace function app.vehicle_colour_follow() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_old text := ' in ' || lower(nullif(btrim(old.colour), '')) || ', '; v_new text := ' in ' || lower(nullif(btrim(new.colour), '')) || ', ';
  -- the same words as they stand inside JSON text: a quote or a backslash in a colour must not break the cast
  j_old text := btrim(to_jsonb(v_old)::text, '"'); j_new text := btrim(to_jsonb(v_new)::text, '"');
begin
  if v_old is not null and v_new is not null then
    update vehicle_photos set alt_text = replace(alt_text, v_old, v_new) where vehicle_id = new.id and position(v_old in alt_text) > 0;
    update car_copy set copy = jsonb_set(copy, '{alt_texts}', replace((copy -> 'alt_texts')::text, j_old, j_new)::jsonb)
     where vehicle_id = new.id and jsonb_typeof(copy -> 'alt_texts') = 'object' and position(j_old in (copy -> 'alt_texts')::text) > 0;
  end if;
  if v_new is not null then
    update listing_jobs set input = jsonb_set(input, '{r45,car,colour}', to_jsonb(new.colour))
     where vehicle_id = new.id and status = 'queued' and input #> '{r45,car}' is not null;
  end if;
  delete from photo_meta_done where path like 'vehicles/' || new.id || '/%' or path like 'site/cutouts/' || new.id || '/%';
  return new;
end $$;
revoke all on function app.vehicle_colour_follow() from public, anon, authenticated;
grant execute on function app.vehicle_colour_follow() to service_role;
-- Colours corrected before this trigger: alt texts that name another colour than the record. Only the files of the cars
-- changed here, and of cars with a placeholder year (REQ-1202), are stamped again.
with fixed as (
  update vehicle_photos ph set alt_text = regexp_replace(ph.alt_text, ' in [a-z]+, ([a-z0-9 -]+ view)$', ' in ' || replace(lower(v.colour), '\', '\\') || ', \1')
    from vehicles v
   where v.id = ph.vehicle_id and nullif(btrim(v.colour), '') is not null
     and ph.alt_text ~ ' in [a-z]+, [a-z0-9 -]+ view$' and position(' in ' || lower(v.colour) || ', ' in ph.alt_text) = 0
  returning ph.vehicle_id)
delete from photo_meta_done d using (select vehicle_id as id from fixed union select id from vehicles where year_approximate) v
 where d.path like 'vehicles/' || v.id || '/%' or d.path like 'site/cutouts/' || v.id || '/%';

-- Last: the trigger locks vehicles until the file ends.
drop trigger if exists vehicle_colour_follow on vehicles;
create trigger vehicle_colour_follow after update of colour on vehicles
  for each row when (old.colour is distinct from new.colour) execute function app.vehicle_colour_follow();
