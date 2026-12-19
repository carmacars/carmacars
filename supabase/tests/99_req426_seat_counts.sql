-- REQ-426: seat counts are right for every car (7+ filter). A 3-row SUV (a GMC Yukon: 8 seats) is found under seats_min 7,
-- never defaulted to 5; a hand-typed value is never overwritten; a car that nobody can size stays empty, not 5.
select test.suite('99 req426 seat counts');
select test.mk_owner('s426_own');
select test.mk_vehicle('s426_yukon', 's426_own');
select test.mk_vehicle('s426_sedan', 's426_own');
select test.mk_vehicle('s426_typed', 's426_own');
select test.mk_vehicle('s426_unknown', 's426_own');
update vehicles set make = 'GMC', model = 'Yukon', trim = 'SLT', vin = null, body_type = 'SUV' where id = test.id('vehicle:s426_yukon');
update vehicles set make = 'Honda', model = 'Civic', trim = 'LX', vin = null, body_type = 'Sedan' where id = test.id('vehicle:s426_sedan');
update vehicles set make = 'GMC', model = 'Yukon', trim = 'AT4', vin = null, body_type = 'SUV' where id = test.id('vehicle:s426_typed');
update vehicles set make = 'Acme', model = 'Wagonette', trim = null, vin = null, body_type = 'SUV' where id = test.id('vehicle:s426_unknown');
insert into vehicle_listings (vehicle_id, slug, headline, status, seats, transmission, body_style)
select v.id, app.listing_slug(v.id), 'x', 'draft', case when v.id = test.id('vehicle:s426_typed') then 5 end, 'Automatic', 'SUV'
  from vehicles v where v.id in (test.id('vehicle:s426_yukon'), test.id('vehicle:s426_sedan'), test.id('vehicle:s426_typed'), test.id('vehicle:s426_unknown'));

select test.eq('a Yukon gets 8 seats from the table', (select seats from vehicle_listings where vehicle_id = test.id('vehicle:s426_yukon'))::int, 8);
select test.ok('a Yukon passes the 7+ filter', (select seats >= 7 from vehicle_listings where vehicle_id = test.id('vehicle:s426_yukon')));
select test.eq('a Civic gets 5 from its body, not from a guess for SUVs', (select seats from vehicle_listings where vehicle_id = test.id('vehicle:s426_sedan'))::int, 5);
select test.ok('a Civic does not pass the 7+ filter', (select seats < 7 from vehicle_listings where vehicle_id = test.id('vehicle:s426_sedan')));
select test.ok('an unknown SUV stays empty, never a default 5', (select seats is null from vehicle_listings where vehicle_id = test.id('vehicle:s426_unknown')));
-- a hand-typed value (source unknown) is never overwritten by the table
select test.ok('a typed 5 on a Yukon is left alone', app.seats_refresh(test.id('vehicle:s426_typed')) is null
  and (select seats from vehicle_listings where vehicle_id = test.id('vehicle:s426_typed')) = 5);
-- the table row of a captain's-chair Denali is 7
select test.eq('a Denali with captain chairs is 7', app.seat_count_for('GMC', 'Yukon', 'Denali')::int, 7);
select test.eq('a Yukon XL is 8', app.seat_count_for('GMC', 'Yukon XL', 'SLT')::int, 8);
