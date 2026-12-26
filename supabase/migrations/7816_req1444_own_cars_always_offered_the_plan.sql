-- 7816: REQ-1444. Every car of our own (not a partner's) is offered the Protection Plan, whatever its value and also with
-- no value on file (the owner confirmed on Dec 26 2026 that RentalCover covers these). The car's own switch set to off
-- still wins. Partner cars keep the value cap and their switches; eight that were on file above it get market values.
create or replace function app.rentalcover_check(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case when sw.own then c || jsonb_build_object('allowed', true, 'reason', null)
              when sw.on_ and not x.exotic_unvalued then c
              else c || jsonb_build_object('allowed', false,
                     'reason', 'The Protection Plan is not offered for this car: choose your own policy with OPCF 27, or credit card coverage.') end
         || jsonb_build_object('car_mode', sw.mode, 'partner_enabled', sw.partner_on, 'switch_on', sw.on_, 'own_car', sw.own)
    from app.rentalcover_check_pre5820(p_vehicle) c,
         lateral (select v.rentalcover_mode as mode, p.rentalcover_enabled as partner_on,
                         v.partner_id is null and v.rentalcover_mode is distinct from 'off' as own,
                         case when v.rentalcover_mode is not null then v.rentalcover_mode = 'on'
                              when p.id is null or p.rentalcover_enabled then true
                              else v.insurance_included end as on_
                    from vehicles v left join partners p on p.id = v.partner_id where v.id = p_vehicle) sw,
         lateral (select (c ->> 'value_cents') is null and app.vehicle_coverage_types(p_vehicle) @> '{exotic}' as exotic_unvalued) x
$$;

-- Eight 01 Motors cars were on file above the $90,000 cap while market listings were below it (read Dec 26 2026). A value
-- an Admin already set is left alone.
with x(id, cents) as (values
  ('9e8a853e-71e9-46f2-bac1-7090167aa74e'::uuid, 3400000::bigint), /* Maserati Levante */
  ('8d6dab08-89c5-4409-8161-40ce76e72b07'::uuid, 6590000),         /* Mercedes-Benz C63 S AMG */
  ('f4d9e21d-c218-490c-8889-37d3b75dc8c5'::uuid, 3760000),         /* Range Rover Sport V8 */
  ('135bba8f-cd75-41a3-abf0-76b9f2cfa435'::uuid, 5700000),         /* Mercedes-Benz E53 AMG coupe */
  ('20768b2c-c7b8-4b7c-acc1-102404ba7dde'::uuid, 6000000),         /* BMW X3 M Competition */
  ('56715cac-5b37-4489-8a03-51a7b92c2b39'::uuid, 7700000),         /* Mercedes-Benz S500 */
  ('4135f403-719c-4c12-b589-4c1bf0fce277'::uuid, 8200000),         /* Mercedes-Benz S580 */
  ('64da30f8-c017-44a5-bf8b-2633f5e89618'::uuid, 8440000)),        /* BMW M4 Competition */
done as (
  update vehicles v set replacement_value_cents = x.cents from x
   where v.id = x.id and v.replacement_value_cents is null
  returning v.id, x.cents)
insert into audit_log (action, entity_table, entity_id, before, after)
select 'vehicle_cover_value_set', 'vehicles', id, jsonb_build_object('replacement_value_cents', null),
       jsonb_build_object('replacement_value_cents', cents, 'reason', 'market listings, Dec 26 2026 (REQ-1444)')
  from done;

-- Data Health: our own cars are offered it with or without a value
do $$
declare
  f record;
  old_line constant text := 'Cars with no value on file: an exotic car is not offered the Protection Plan. Other cars are, so enter the value: one worth over $90,000 is not offered it';
begin
  for f in select p.oid::regprocedure as sig, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.prosrc like '%' || old_line || '%' loop
    execute replace(replace(f.def, old_line,
      'Cars with no value on file: our own cars are offered the Protection Plan. For a partner''''s car enter the value: an exotic one is not offered it without one, and one worth over $90,000 is not offered it'),
      '(an exotic car is not offered it without one)', '(a partner''''s exotic car is not offered it without one)');
  end loop;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.prosrc like '%our own cars are offered the Protection Plan. For a partner%') then
    raise exception '7816: the Data Health line was not found';
  end if;
end $$;
