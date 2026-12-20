-- 7330_req426_three_row_suv_seats.sql
-- REQ-426 (owner, Nov 1): "the gmc yukon is 8 seater but it doesnt show up when i filter the cars for 7+ seats ... make
-- sure thats not an issue across all current cars and future cars".
-- 0350 built the seat table but kept any seat count that was not a guess, so a listed 3-row SUV or minivan that someone
-- had typed (or a VIN decode had given) as 5 or 6 stayed out of the 7+ filter. The Dec 20 live audit (REQ-1223) found
-- such cars on the road. Here every listed, non-sample car whose make, model and trim are in app.seat_counts at 7 or
-- more, and whose listing shows none or 5 (the old body default) or a guessed value, takes the table value. A typed 4
-- or 6 is kept (an executive Maybach, captain's chairs). The change goes to the audit log with the old value.
-- The table also learns that a Maybach GLS seats 4, so it never asks for 7.

insert into app.seat_counts (make, model, trim_pattern, seats, note)
select 'mercedes-benz', 'gls', 'maybach', 4, 'Maybach GLS: executive rear seats'
 where not exists (select 1 from app.seat_counts where make = 'mercedes-benz' and model = 'gls' and trim_pattern = 'maybach');

do $$
declare
  r record;
  changed integer := 0;
  lines text[] := '{}';
begin
  for r in
    select l.id as listing_id, v.id as vehicle_id, l.seats as old_seats, app.seat_count_for(v.make, v.model, v.trim) as table_seats
      from vehicle_listings l join vehicles v on v.id = l.vehicle_id
     where not coalesce(v.is_sample, false)
       and app.seat_count_for(v.make, v.model, v.trim) >= 7
       and (l.seats is null or l.seats <= 5
            or coalesce(l.spec_sources #>> '{seats,source}', '') in ('body_default', 'seat_table', 'decoded'))
       and coalesce(l.seats, 0) < 7
  loop
    update vehicle_listings
       set seats = r.table_seats,
           spec_sources = coalesce(spec_sources, '{}'::jsonb) || jsonb_build_object('seats', jsonb_build_object('source', 'seat_table', 'at', now()))
     where id = r.listing_id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    values (null, 'seats_fix_7330', 'vehicles', r.vehicle_id::text, jsonb_build_object('seats', r.old_seats),
            jsonb_build_object('seats', r.table_seats, 'source', 'seat_table'));
    changed := changed + 1;
    lines := lines || format('%s: %s to %s', app.vehicle_name(r.vehicle_id), coalesce(r.old_seats::text, 'empty'), r.table_seats);
  end loop;
  raise notice 'seats 7330: % cars changed%', changed, case when changed > 0 then ': ' || array_to_string(lines, '; ') else '' end;
end $$;
