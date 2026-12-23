-- 7414: REQ-1286, the Protection Plan shown on the right cars (Abbas, Dec 23: "A lot of the cars don't show protection
-- plan when they should"). Checked on the live site that day, car by car:
--   1. Two cars under the $50,000 cap were hidden by an estimate far above the market: their estimate is corrected.
--   2. Expensive partner cars were offered the plan (and told a credit card covers them) on estimates far below
--      the market. An AI estimate under the cap is no longer used for an exotic car (class exotic, or a make in
--      card_exotic_makes): it needs a Black Book value or an Admin's value. Other expensive cars are switched off one by one.
--   3. 01 Motors: on for its cars worth under the cap (the owner's choice on Dec 23, newer than REQ-220's Nov 29 "off").
--   4. The cap is $90,000, and a car at the cap is offered it (the owner, Dec 23: "Make it a soft 50k, like 90k and under
--      is fine"). The words shown no longer say what RentalCover covers.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7414: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 0. the cap: $90,000 and under
alter table program_settings alter column rentalcover_max_vehicle_value_cents set default 9000000;
update program_settings set rentalcover_max_vehicle_value_cents = 9000000 where rentalcover_max_vehicle_value_cents = 5000000;
select set_config('app.settings_gen', gen_random_uuid()::text, true);
select pg_temp.patch_fn('app.rentalcover_check_pre5820(uuid)', 'bigint < s.rentalcover_max_vehicle_value_cents', 'bigint <= s.rentalcover_max_vehicle_value_cents');
select pg_temp.patch_fn('app.rentalcover_check_pre5820(uuid)', 'bigint >= s.rentalcover_max_vehicle_value_cents', 'bigint > s.rentalcover_max_vehicle_value_cents');
select pg_temp.patch_fn('app.rentalcover_check_pre5820(uuid)', 'The Protection Plan covers up to %s an incident, so it is not offered for this car',
  'The Protection Plan is offered on cars worth up to %s, so it is not offered for this car');
-- Data Health's line on a car with no value names the old cap (2813)
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.prosrc like '%a car worth $50,000 or more (RentalCover''''s cap) is not offered it%' loop
    perform pg_temp.patch_fn(f.sig, 'a car worth $50,000 or more (RentalCover''''s cap) is not offered it', 'a car worth over $90,000 is not offered it');
  end loop;
end $$;

-- ================================================================ 1. no AI estimate for an exotic car
select pg_temp.patch_fn('app.vehicle_cover_value(uuid)', 'when v.estimated_value_cents is not null then',
  'when v.estimated_value_cents is not null and not (app.vehicle_coverage_types(v.id) @> ''{exotic}''
        and v.estimated_value_cents < (select x.rentalcover_max_vehicle_value_cents from app.settings_now() x)) then');
select pg_temp.patch_fn('app.vehicle_value(uuid)', 'when v.estimated_value_cents is not null then',
  'when v.estimated_value_cents is not null and not (app.vehicle_coverage_types(v.id) @> ''{exotic}''
        and v.estimated_value_cents < (select x.rentalcover_max_vehicle_value_cents from app.settings_now() x)) then');

-- 5820's rule, and: an exotic car with no value a person gave is not offered the plan, whatever the unknown-value setting
create or replace function app.rentalcover_check(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when sw.on_ and not x.exotic_unvalued then c else c || jsonb_build_object('allowed', false,
           'reason', 'The Protection Plan is not offered for this car: choose your own policy with OPCF 27, or credit card coverage.') end
         || jsonb_build_object('car_mode', sw.mode, 'partner_enabled', sw.partner_on, 'switch_on', sw.on_)
    from app.rentalcover_check_pre5820(p_vehicle) c,
         lateral (select v.rentalcover_mode as mode, p.rentalcover_enabled as partner_on,
                         case when v.rentalcover_mode is not null then v.rentalcover_mode = 'on'
                              when p.id is null or p.rentalcover_enabled then true
                              else v.insurance_included end as on_
                    from vehicles v left join partners p on p.id = v.partner_id where v.id = p_vehicle) sw,
         lateral (select (c ->> 'value_cents') is null and app.vehicle_coverage_types(p_vehicle) @> '{exotic}' as exotic_unvalued) x
$$;

-- ================================================================ 2. the two estimates that were far too high
-- (dealer and marketplace listings, carpages.ca and CarGurus.ca, read Dec 23 2026; a Black Book value still wins.
-- tried_at far ahead: the value job does not write its own estimate over these; Refresh on the car page asks again)
update vehicles set estimated_value_cents = x.cents, estimated_value_source = 'market listings, checked Dec 23 2026',
       estimated_value_at = now(), estimated_value_tried_at = timestamptz '2100-01-01 00:00 America/Toronto'
  from (values ('47c81699-7bfb-46e3-87d3-4a08a2379757'::uuid, 3300000::bigint),  /* 2018 GMC Yukon XL SLE */
               ('4fa54526-a98a-4db0-87f3-815a43315f19'::uuid, 3238000::bigint)   /* 2018 Porsche Cayenne Platinum */) x(id, cents)
 where vehicles.id = x.id and vehicles.black_book_value_cents is null and vehicles.replacement_value_cents is null;

-- ================================================================ 3. expensive cars with an estimate far too low
-- the wrong estimate is removed, so the plan and the credit card check stop reading it (a card check goes to our team)
update vehicles set estimated_value_cents = null, estimated_value_source = null, estimated_value_at = null,
       estimated_value_tried_at = timestamptz '2100-01-01 00:00 America/Toronto'
 where id in (
  'aabcf022-d1d8-4720-9461-314c5ffe89b4'  /* mercedes-benz-maybach */,
  '4c735648-a091-44e9-992d-706ee57ed694'  /* mercedes-benz-s-class-s63-convertible */,
  '108a3182-e9a5-4c1c-85b8-2f2110b70cbd'  /* mercedes-benz-g-class */,
  'ab0ab02b-2ffe-45ba-a0b3-e69879823a00'  /* land-rover-range-rover-lwb */,
  '87c663f3-78af-45fb-9018-8b75a79498a6'  /* cadillac-escalade-daf7 */,
  '3deed289-9e0c-4538-999c-628b96f4df93'  /* 2026-chevrolet-suburban-premier */,
  '6a0ee2c3-cc18-414e-b2f5-38f9fec1270c'  /* porsche-911 */,
  '0adf721a-d6b9-482f-a51d-1e4332be11cb'  /* bmw-x5m-competition */,
  '3878bbf4-f6e3-4d7f-98b2-0cecaa543eaf'  /* bmw-m5-competition */,
  '07d95b66-993a-4da4-b969-a6e81a9ceb2c'  /* mercedes-benz-e-class-e63s-amg */,
  'a8801fbe-9548-4996-8111-4faab6a3dc34'  /* mercedes-benz-maybach-sedan */,
  '3b5c92b8-80c9-4e49-a39b-ae555ad40218'  /* mercedes-benz-gle-63-amg */,
  'd25e7ea2-8ee3-4aa0-92a5-2d4bf444cb63'  /* land-rover-range-rover-sport */,
  'e2066de7-f76f-41f4-bc8c-839047cc813c'  /* bmw-m4-competition-d41a */,
  'a0f30d8e-1415-44a0-a678-3d8133d0a68d'  /* mercedes-benz-gle350 */,
  '557dfa77-e08e-467c-a5ae-7146961791f4'  /* bmw-x6-m50i */,
  '6382c162-f2bb-490a-9940-05f3044e447e'  /* mercedes-benz-c-class-c63s-convertible */,
  '2adf75f5-2dc6-414a-8c3e-2cc6f220518c'  /* mercedes-benz-e-class-e53-sedan */,
  '3d1dd251-fa1b-4f8a-9731-363f6878249b'  /* bmw-m440-m-sport */);

-- the ones that can be worth over $90,000 are also off by the car's own switch (Admin or Fleet turns one back on)
update vehicles set rentalcover_mode = 'off'
 where id in (
  'aabcf022-d1d8-4720-9461-314c5ffe89b4'  /* mercedes-benz-maybach */,
  '4c735648-a091-44e9-992d-706ee57ed694'  /* mercedes-benz-s-class-s63-convertible */,
  '108a3182-e9a5-4c1c-85b8-2f2110b70cbd'  /* mercedes-benz-g-class */,
  'ab0ab02b-2ffe-45ba-a0b3-e69879823a00'  /* land-rover-range-rover-lwb */,
  '87c663f3-78af-45fb-9018-8b75a79498a6'  /* cadillac-escalade-daf7 */,
  '3deed289-9e0c-4538-999c-628b96f4df93'  /* 2026-chevrolet-suburban-premier */,
  '6a0ee2c3-cc18-414e-b2f5-38f9fec1270c'  /* porsche-911 */,
  '0adf721a-d6b9-482f-a51d-1e4332be11cb'  /* bmw-x5m-competition */,
  '3878bbf4-f6e3-4d7f-98b2-0cecaa543eaf'  /* bmw-m5-competition */,
  '07d95b66-993a-4da4-b969-a6e81a9ceb2c'  /* mercedes-benz-e-class-e63s-amg */,
  'a8801fbe-9548-4996-8111-4faab6a3dc34'  /* mercedes-benz-maybach-sedan */);

-- ================================================================ 4. 01 Motors: the partner switch on
update partners set rentalcover_enabled = true where lower(btrim(business_name)) = '01 motors';
