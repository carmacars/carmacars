-- 7331_req426_seat_table_two_row.sql
-- REQ-426 Rule: "A car with no seats is flagged and cannot be published." The Dec 20 live audit (REQ-1223) found 63
-- published cars with no seat count: 0350's seat table held only 3-row models, and these cars have no body type, so
-- nothing filled them. The table now carries every make and model on the road today, then each listing with no seats
-- takes its value through app.seats_refresh (a typed value is never changed). Counts are the standard layout of the
-- model; a car with an optional third row or executive seats is confirmed by hand in Admin.

insert into app.seat_counts (make, model, trim_pattern, seats, note)
select x.make, x.model, x.trim_pattern, x.seats, x.note
  from (values
    ('audi', 'r8', null::text, 2, 'coupe and spyder'),
    ('bmw', '3', null, 5, '3 Series sedan'),
    ('bmw', '4', null, 4, '4 Series coupe and convertible'),
    ('bmw', '5', null, 5, '5 Series'),
    ('bmw', 'm4', null, 4, null), ('bmw', 'm440', null, 4, null), ('bmw', 'm5', null, 5, null),
    ('bmw', 'x4', null, 5, null), ('bmw', 'x5m', null, 5, null), ('bmw', 'x6', null, 5, null),
    ('chevrolet', 'corvette', null, 2, null),
    ('dodge', 'challenger', null, 5, null),
    ('elantra', 'n', null, 5, 'Hyundai Elantra N typed with the model as the make'),
    ('hyundai', 'elantra', null, 5, null), ('hyundai', 'santa', null, 5, 'Santa Fe typed as Santa + Fe'),
    ('hyundai', 'santa-fe', null, 5, null), ('hyundai', 'santa-fe-xl', null, 7, null), ('hyundai', 'venue', null, 5, null),
    ('jeep', 'patriot', null, 5, null), ('jeep', 'wrangler', null, 5, '4-door; a 2-door is 4'),
    ('lamborghini', 'huracan', null, 2, null), ('lamborghini', 'huracon', null, 2, 'Huracan typed as Huracon'),
    ('lamborghini', 'urus', null, 5, null),
    ('land-rover', 'range-rover', null, 5, null), ('land-rover', 'range-rover-sport', null, 5, null),
    ('land-rover', 'range-rover-velar', null, 5, null),
    ('mclaren', '570s', null, 2, null), ('mclaren', '600lt', null, 2, null), ('mclaren', '720s', null, 2, null),
    ('mercedes-benz', 'c-class', null, 5, null),
    ('mercedes-benz', 'c-class', 'convertible|cabriolet|coupe', 4, null),
    ('mercedes-benz', 'e-class', null, 5, null), ('mercedes-benz', 'g-class', null, 5, null),
    ('mercedes-benz', 'glb', null, 5, 'third row optional'), ('mercedes-benz', 'glc', null, 5, null),
    ('mercedes-benz', 'gle', null, 5, 'third row optional'), ('mercedes-benz', 'gts', null, 2, 'AMG GT'),
    ('mercedes-benz', 'maybach', null, 5, null), ('mercedes-benz', 's-class', null, 5, null),
    ('mercedes-benz', 'sprinter', null, 9, 'passenger van: 9 or more'),
    ('mitsubishi', 'rvr', null, 5, null),
    ('nissan', 'kicks', null, 5, null),
    ('porsche', '911', null, 4, null), ('porsche', '911', 'gt3|gt2', 2, null), ('porsche', 'taycan', null, 4, null),
    ('ram', '1500', null, 5, null),
    ('rolls-royce', 'cullinan', null, 5, null), ('rolls-royce', 'phantom', null, 5, null),
    ('volkswagen', 'jetta', null, 5, null)
  ) x(make, model, trim_pattern, seats, note)
 where not exists (select 1 from app.seat_counts s where s.make = x.make and s.model = x.model
                     and s.trim_pattern is not distinct from x.trim_pattern);

do $$
declare
  r record;
  c jsonb;
  changed integer := 0;
  lines text[] := '{}';
begin
  for r in select v.id from vehicles v join vehicle_listings l on l.vehicle_id = v.id
            where l.seats is null and not coalesce(v.is_sample, false) order by v.created_at loop
    c := app.seats_refresh(r.id);
    if c is not null then
      changed := changed + 1;
      lines := lines || format('%s: %s', app.vehicle_name(r.id), c ->> 'to');
      insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
      values (null, 'seats_fix_7331', 'vehicles', r.id::text, jsonb_build_object('seats', null), jsonb_build_object('seats', c -> 'to', 'source', c ->> 'source'));
    end if;
  end loop;
  raise notice 'seats 7331: % cars filled%', changed, case when changed > 0 then ': ' || array_to_string(lines, '; ') else '' end;
end $$;
