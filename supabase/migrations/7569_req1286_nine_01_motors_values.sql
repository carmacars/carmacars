-- 7569: REQ-1286. Nine 01 Motors cars were on file at $91,000 to $95,000, over the Protection Plan's $90,000 cap, while
-- market listings were $70,000 or less. The owner approved the market values on Dec 24 2026 ("Use my suggested
-- values"): they go in the Admin's value for the cap (replacement_value_cents), which wins over the other sources and
-- can be changed on the car page. A value an Admin already set is left alone.
with x(id, cents) as (values
  ('4f5bda2f-c8e5-4cca-b23b-32047bfbdb63'::uuid, 5100000::bigint), /* Range Rover Velar */
  ('9987a4f7-51ee-447b-9ad1-8d522c256fd0'::uuid, 5100000),         /* Range Rover Velar */
  ('a6593671-70ab-441a-a6cd-d11bc642f03d'::uuid, 4000000),         /* 2018 Range Rover Sport V6 */
  ('b6addcc3-925a-4915-b494-fce1acbd585c'::uuid, 7000000),         /* 2021 Porsche Cayenne */
  ('be771855-f3a9-4b90-8f2a-8c768f6abdf5'::uuid, 6600000),         /* 2021 Chevrolet Suburban */
  ('d11bcd10-104f-453a-991c-2bbda3c26adb'::uuid, 5100000),         /* 2020 BMW X5 M Sport */
  ('d773701f-660b-4b84-aed7-a90d1d1598c7'::uuid, 5400000),         /* 2021 Mercedes-Benz GLC43 */
  ('d2562565-92dc-40d4-be17-8ab4457ce856'::uuid, 5400000),         /* 2020 Porsche Macan S */
  ('54847b71-9c56-4f1c-bdf9-b97d3029bc7a'::uuid, 6500000)),        /* 2019 Porsche 718 Boxster */
done as (
  update vehicles v set replacement_value_cents = x.cents from x
   where v.id = x.id and v.replacement_value_cents is null
  returning v.id, x.cents)
insert into audit_log (action, entity_table, entity_id, before, after)
select 'vehicle_cover_value_set', 'vehicles', id, jsonb_build_object('replacement_value_cents', null),
       jsonb_build_object('replacement_value_cents', cents, 'reason', 'market listings, approved by the owner Dec 24 2026 (REQ-1286)')
  from done;

-- Data Health's "Car value missing" no longer says every car without a value is offered the plan (7414: not exotic ones)
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.prosrc like '%Cars with no value on file: the Protection Plan is offered for them%' loop
    execute replace(replace(f.def,
      'Cars with no value on file: the Protection Plan is offered for them, but enter the value so a car worth over $90,000 is not offered it',
      'Cars with no value on file: an exotic car is not offered the Protection Plan. Other cars are, so enter the value: one worth over $90,000 is not offered it'),
      'the Protection Plan is offered without the RentalCover cap check', 'enter its value for the Protection Plan (an exotic car is not offered it without one)');
  end loop;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.prosrc like '%an exotic car is not offered the Protection Plan. Other cars are%') then
    raise exception '7569: the Data Health line was not found';
  end if;
end $$;
