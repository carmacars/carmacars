-- 5701: Sauga City Rentals' cars for rent (REQ-706, REQ-737), read from saugacityrentals.com in Abbas's Chrome on Dec 5, 2026.
-- The site lists 29 vehicles. Only 6 are daily rentals a renter can book from us: GLE 63, Porsche Turbo S, Audi R8, BMW X4, G-Wagon and
-- the Urus at $1,700 a day. The other 23 are Media or Chauffeur bookings (a photo shoot or a driver), priced on that basis, and the
-- C8 Corvette is booked on Turo, so none of those are loaded as rental cars. Same path as 01 Motors' sheet (app.partner_fleet_import_0093):
-- each car is added once, published as a request. The year is on the site only for the BMW (2022): the others keep an approximate year
-- (their name leaves it out) until staff confirm it. The page shows no seats, doors, drive or gearbox: those stay empty.
-- Price is the site's "From $X a day". No 7 day or 3 day discount is published, so the multi-day and long rates equal the daily rate.
-- No markup or discount was agreed with this partner: the renter pays its published rate. Commission stays empty until its terms are set.
-- The old five-car import that an earlier draft held (Yukon, A6 and others) came from a different page and is gone.
update partners set markup_bps = 0, discount_bps = 0, payout_basis = 'partner_rate',
       notes = 'Referral agreement (REQ-706). Rates are the daily prices on saugacityrentals.com (read Dec 5 2026). Deposit 20% (30% on the Urus), minimum 1 day, renter must be 21 or older with a G2 or full licence and their own insurance (BMW X4 page). 23 of its 29 vehicles are Media or Chauffeur only and are not loaded. Commission is empty until its terms are set. Markup and discount are 0: renters pay its published rate.'
 where lower(business_name) = 'sauga city rentals' and markup_bps is null;

select app.partner_fleet_import_0093('{"partner":{"business_name":"Sauga City Rentals"},"cars":[
 {"sheet":"GLE 63","make":"Mercedes-Benz","model":"GLE","trim":"63 AMG","colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":65000,"multi":65000,"long":65000},
 {"sheet":"Porsche turbo s","make":"Porsche","model":"Turbo S","trim":null,"colour":null,"body":null,"seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":145000,"multi":145000,"long":145000},
 {"sheet":"Audi R8","make":"Audi","model":"R8","trim":null,"colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":130000,"multi":130000,"long":130000},
 {"sheet":"BMW X4","make":"BMW","model":"X4","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"premium","year":2022,"included":false,"base":30000,"multi":30000,"long":30000},
 {"sheet":"Gwagon","make":"Mercedes-Benz","model":"G-Class","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":90000,"multi":90000,"long":90000},
 {"sheet":"Lamborghini Urus","make":"Lamborghini","model":"Urus","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":170000,"multi":170000,"long":170000}
],"rentals":[]}'::jsonb);

update partner_rates set source = 'Sauga City Rentals public site, December 5, 2026 (migration 5701)'
 where vehicle_id in (select v.id from vehicles v join partners p on p.id = v.partner_id where lower(p.business_name) = 'sauga city rentals')
   and source like '%migration 0093%';

-- the BMW page states 2022, so that year is real
update vehicles set year_approximate = false
 where partner_id = (select id from partners where lower(business_name) = 'sauga city rentals') and partner_sheet_name = 'BMW X4' and year_approximate;
