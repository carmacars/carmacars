-- 99 REQ-666, 700, 705, 706 (migration 5700): partner inventory in Sales. Fixtures start with "r666".
--   666  every car says where it comes from (ours, 01 Motors, other partner); the offer screen's cars carry it
--   700  an offer is sent on a partner car whose year is not confirmed; the offer, the request and the agreement leave the year out
--   705  a 01 Motors car asks Sales to check availability until its partner ID is on file
--   706  Sauga City Rentals is on file as a partner
select test.suite('99 req666 partner inventory');
select test.mk_user('r666_admin', 'admin');

create temp table r666 as select null::text as k, null::jsonb as v limit 0;
insert into r666 select 'ours', app.vehicle_add(test.id('r666_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1R666MM0000000001', 'plate', 'R666A1', 'year', 2024,
  'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
select app.partner_fleet_import_0093('{"partner":{"business_name":"R666 Other Rentals","commission_bps":2000,"markup_bps":1000,"notes":"test"},"cars":[{"sheet":"R666 Corolla","make":"Toyota","model":"Corolla","trim":"LE","colour":null,"body":"Sedan","seats":5,"doors":4,"drive":"Front-wheel drive","transmission":"Automatic","class":"economy","year":2025,"included":false,"base":9000,"multi":8000,"long":7000}],"rentals":[]}'::jsonb);

create function pg_temp.o1() returns uuid language sql as $$
  select v.id from vehicles v join partners p on p.id = v.partner_id where lower(p.business_name) = '01 motors' and v.year_approximate and v.plate is null order by v.created_at limit 1 $$;
create function pg_temp.other() returns uuid language sql as $$
  select v.id from vehicles v where v.partner_sheet_name = 'R666 Corolla' $$;

-- 666: where a car comes from
select test.eq('group: our own car', app.vehicle_supply_group(((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid), 'ours');
select test.eq('group: a 01 Motors car', app.vehicle_supply_group(pg_temp.o1()), 'o1_motors');
select test.eq('group: another partner''s car', app.vehicle_supply_group(pg_temp.other()), 'partner');
select test.eq('the offer screen''s cars carry the group',
  (select count(distinct c ->> 'supply_group') from jsonb_array_elements(app.staff_offer_form(test.id('r666_admin'), '{}'::jsonb) -> 'cars') c
    where (c ->> 'id')::uuid in (pg_temp.o1(), pg_temp.other(), ((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid)), 3::bigint);

-- 700: an offer on a car whose year is not confirmed
insert into r666 select 'offer', app.staff_offer_create(test.id('r666_admin'), jsonb_build_object('vehicle_id', pg_temp.o1(),
  'pickup_at', (now() + interval '20 days')::text, 'return_at', (now() + interval '23 days')::text,
  'renter', jsonb_build_object('full_name', 'R666 Renter', 'email', 'r666@example.test', 'mobile', '4165550166', 'date_of_birth', '1990-01-01'),
  'km_per_day', 200, 'sales_choice', 'for_carmacars', 'notify', false));
select test.eq('offer: sent on a 01 Motors car whose year is not confirmed', (select v ->> 'status' from r666 where k = 'offer'), 'offered');
select test.ok('offer: the offer names the car without a year',
  (select o.terms -> 'vehicle' -> 'year' = 'null'::jsonb and o.terms -> 'vehicle' ->> 'make' is not null
     from booking_offers o where o.booking_id = ((select v from r666 where k = 'offer') ->> 'booking_id')::uuid order by o.version desc limit 1));
select test.ok('agreement: the car JSON leaves the year out', app.agreement_vehicle(pg_temp.o1()) -> 'year' = 'null'::jsonb);
select test.ok('a car with a confirmed year still names it', (select (app.agreement_vehicle(((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid) ->> 'year')::int = 2024));

-- 705: the partner check (the connection's location id is whatever the base files left: set it empty, then restore it)
create temp table r666_loc as select c.id, c.location_id from partner_crm_connections c where c.partner_id = (select partner_id from vehicles where id = pg_temp.o1());
update partner_crm_connections set location_id = null where id in (select id from r666_loc);
select test.eq('check: a 01 Motors car without a partner ID asks Sales to check',
  app.vehicle_partner_check(pg_temp.o1()) ->> 'has_partner_id', 'false');
select test.eq('check: the booking carries it', app.admin_booking_json(((select v from r666 where k = 'offer') ->> 'booking_id')::uuid) -> 'partner_check' ->> 'group', 'o1_motors');
select test.ok('check: our own car needs none', app.vehicle_partner_check(((select v from r666 where k = 'ours') ->> 'vehicle_id')::uuid) is null);
update partner_crm_connections set location_id = 'r666-location'
 where partner_id = (select partner_id from vehicles where id = pg_temp.o1());
select test.eq('check: with a partner ID on file the steps stop', app.vehicle_partner_check(pg_temp.o1()) ->> 'has_partner_id', 'true');
update partner_crm_connections c set location_id = l.location_id from r666_loc l where c.id = l.id;

-- 706: Sauga City Rentals
select test.ok('Sauga City Rentals is on file as a partner', exists (select 1 from partners where business_name = 'Sauga City Rentals' and status = 'active'));

-- 706 (5701): Sauga City Rentals' five cars from its public fleet page
create function pg_temp.sauga() returns uuid language sql as $$ select id from partners where business_name = 'Sauga City Rentals' $$;
select test.eq('Sauga City: five cars on file', (select count(*) from vehicles v join partners p on p.id = v.partner_id where p.business_name = 'Sauga City Rentals'), 5::bigint);
select test.eq('Sauga City: the Urus is a 2024 with a confirmed year',
  (select v.year::text || '/' || v.year_approximate::text from vehicles v where v.partner_sheet_name = 'Lamborghini Urus' and v.partner_id = pg_temp.sauga()), '2024/false');
select test.eq('Sauga City: the Urus daily rate is its published $800 (no markup)',
  (select rc.daily_rate_cents from rate_cards rc join vehicles v on v.id = rc.vehicle_id where v.partner_sheet_name = 'Lamborghini Urus' and v.partner_id = pg_temp.sauga() and rc.effective_to is null order by rc.effective_from desc limit 1), 80000::bigint);
select test.eq('Sauga City: its cars are in the Other partners group', app.vehicle_supply_group((select id from vehicles where partner_sheet_name = 'GMC Yukon' and partner_id = pg_temp.sauga())), 'partner');
