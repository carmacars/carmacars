-- REQ-934, REQ-1317 (Dec 25): the body on file did not match the car in its own photos. The photos of 131 listed cars were
-- compared by eye with the body of each: 14 were wrong. The BMW 430i is a four-door ("two-door" on its page), ten open cars were coupes or
-- sedans, and two sedans had no body.
-- Cause for most: 7727 filled "Coupe" for models that are sold with an open top or four doors as well. Those stay empty now
-- until a person, the VIN or a name that says it gives the body. The page then uses words that fit either.

-- 1. the corrections. Only while the car still has the body that was seen to be wrong.
create temp table body_seen (code text primary key, model text, was text, body text, doors smallint, seats smallint);
insert into body_seen values
  ('CC-6SQF', '4 Series', 'Coupe', 'Sedan', 4, 5),
  ('CC-553V', 'M4', 'Coupe', 'Convertible', 2, null), ('CC-3WWS', 'M4', 'Coupe', 'Convertible', 2, null), ('CC-FX8D', 'M4', 'Coupe', 'Convertible', 2, null),
  ('CC-Y552', 'R8', 'Coupe', 'Convertible', 2, null), ('CC-TEX2', 'R8', 'Coupe', 'Convertible', 2, null), ('CC-5F9J', 'R8', 'Coupe', 'Convertible', 2, null),
  ('CC-SHAH', '600LT', 'Coupe', 'Convertible', 2, null), ('CC-3AKF', 'Huracan', 'Coupe', 'Convertible', 2, null),
  ('CC-F8EX', 'C-Class', 'Sedan', 'Convertible', 2, 4), ('CC-SY2B', 'C-Class', 'Sedan', 'Convertible', 2, 4),
  ('CC-MJA8', 'Wrangler', 'Convertible', 'SUV', 4, null),
  ('CC-S644', 'C-Class', null, 'Sedan', 4, null), ('CC-J3QJ', 'E-Class', null, 'Sedan', 4, null);

update vehicle_listings l set body_style = s.body, doors = s.doors, seats = coalesce(s.seats, l.seats),
       spec_sources = l.spec_sources || jsonb_build_object('body_style', 'seen in its photos (7748)', 'doors', 'seen in its photos (7748)')
  from body_seen s join vehicles v on v.car_code = s.code
 where v.id = l.vehicle_id and not v.is_sample
   and coalesce(nullif(btrim(l.body_style), ''), nullif(btrim(v.body_type), '')) is not distinct from s.was;
update vehicles v set body_type = s.body
  from body_seen s, vehicle_listings l
 where v.car_code = s.code and l.vehicle_id = v.id and l.body_style = s.body and nullif(btrim(v.body_type), '') is not null and v.body_type is distinct from s.body;
-- they leave the class of the old body (the new one is added by app.vehicle_listing_norm_specs)
delete from vehicle_class_links k using vehicles v, body_seen s
 where v.car_code = s.code and k.vehicle_id = v.id and k.source = 'vehicle' and k.class_code = lower(s.was) and k.class_code <> coalesce(v.class::text, '')
   and exists (select 1 from vehicle_listings l where l.vehicle_id = v.id and l.body_style = s.body);
drop table body_seen;

-- 2. the scan fills a body only when the model has one body, or its name says which
create or replace function app.listing_body_fill() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update vehicle_listings l set body_style = app.car_body_known(v.make, v.model, v.trim)
    from vehicles v
   where v.id = l.vehicle_id and not v.is_sample and nullif(btrim(l.body_style), '') is null and nullif(btrim(v.body_type), '') is null
     and app.car_body_known(v.make, v.model, v.trim) is not null
     and not (app.car_body_known(v.make, v.model, v.trim) = 'Coupe' and lower(concat_ws(' ', v.model, v.trim)) !~ '\mcoupe\M'
              and lower(v.model) ~ '^(r8|911|570s|600lt|720s|750s|artura|huracan|huracon|aventador|corvette|488|f8|296|812|sf90|mc20|vantage|db11|continental gt|amg gt|4 series|m4)\M');
  get diagnostics n = row_count;
  return n;
end $$;

-- 3. from now on a car whose body is corrected leaves the class of its old body (before, it stood under Coupe and Convertible)
create or replace function app.listing_body_class_moves() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  delete from vehicle_class_links k using vehicles v
   where v.id = new.vehicle_id and k.vehicle_id = v.id and k.source = 'vehicle' and k.class_code <> coalesce(v.class::text, '') and not v.is_sample
     and k.class_code = case when old.body_style ~* 'pick.?up|truck' then 'pickup' when old.body_style ~* 'van' then 'van'
                             when old.body_style ~* 'suv|crossover|sport utility' then 'suv' when old.body_style ~* 'convertible|cabriolet' then 'convertible'
                             when old.body_style ~* 'coupe' then 'coupe' when old.body_style ~* 'sedan' then 'sedan' end;
  return null;
end $$;
revoke all on function app.listing_body_class_moves() from public, anon, authenticated;
grant execute on function app.listing_body_class_moves() to service_role;
drop trigger if exists vehicle_listings_body_class_moves on public.vehicle_listings;
create trigger vehicle_listings_body_class_moves after update of body_style on public.vehicle_listings
  for each row when (new.body_style is not null and old.body_style is not null and new.body_style is distinct from old.body_style)
  execute function app.listing_body_class_moves();
