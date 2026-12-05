-- 5701: Sauga City Rentals' cars (REQ-706, REQ-737), read from saugacityrentals.com in Abbas's Chrome on Dec 5, 2026.
-- The owner (Dec 5): "every single one of both of those company's cars are available to us and should be added". The site lists 29 vehicles;
-- 25 are loaded here at the site's "From $X a day" price. Of the 29, 7 are daily rentals, 18 are Media or Chauffeur bookings (priced for a shoot or
-- a driver, so staff check the use before offering them) and the C8 Corvette is booked on Turo. NOT loaded: the sprinter, the Suburban and the
-- S63 convertible (no price on the site) and the Maybach ($300 an hour, no daily price). Same path as 01 Motors' sheet
-- (app.partner_fleet_import_0093): each car is added once, published as a request. The year is on the site only for the Audi R8 V10 (2017),
-- the Escalade (2026), the BMW X4 (2022) and the C8 (2025): the others keep an approximate year (their name leaves it out) until staff confirm it.
-- The page shows no seats, doors, drive or gearbox: those stay empty. No 7 day or 3 day discount is published, so the multi-day and long rates
-- equal the daily rate. No markup or discount was agreed with this partner: the renter pays its published rate. Commission stays empty.
-- Two cars of one make and model read as twins (so each page gets its colour or car code) also when one of their years is approximate: a
-- partner car without a year ("Mclaren 570s" and "McLaren 570S (Blue)" from two partners) would otherwise get the same title and heading.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5701: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;
select pg_temp.patch_fn('app.listing_seo_mark(uuid)'::regprocedure,
  'and o.year is not distinct from me.year', 'and (o.year is not distinct from me.year or o.year_approximate or me.year_approximate)');

update partners set markup_bps = 0, discount_bps = 0, payout_basis = 'partner_rate',
       notes = 'Referral agreement (REQ-706). Rates are the daily prices on saugacityrentals.com (read Dec 5 2026). Deposit 20% (30% on the Urus), minimum 1 day, renter must be 21 or older with a G2 or full licence and their own insurance (BMW X4 page). 18 of its 29 vehicles are Media or Chauffeur bookings (priced for that use); the sprinter, Suburban, S63 and Maybach have no daily price and are not loaded. Commission is empty until its terms are set. Markup and discount are 0: renters pay its published rate.'
 where lower(business_name) = 'sauga city rentals' and markup_bps is null;

select app.partner_fleet_import_0093('{"partner":{"business_name":"Sauga City Rentals"},"cars":[
 {"sheet":"GLE 63","make":"Mercedes-Benz","model":"GLE","trim":"63 AMG","colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":65000,"multi":65000,"long":65000},
 {"sheet":"Porsche turbo s","make":"Porsche","model":"Turbo S","trim":null,"colour":null,"body":null,"seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":145000,"multi":145000,"long":145000},
 {"sheet":"Audi R8","make":"Audi","model":"R8","trim":null,"colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":130000,"multi":130000,"long":130000},
 {"sheet":"BMW X4","make":"BMW","model":"X4","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"premium","year":2022,"included":false,"base":30000,"multi":30000,"long":30000},
 {"sheet":"Gwagon","make":"Mercedes-Benz","model":"G-Class","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":90000,"multi":90000,"long":90000},
 {"sheet":"Lamborghini Urus","make":"Lamborghini","model":"Urus","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":170000,"multi":170000,"long":170000},
 {"sheet":"Audi R8 V10 (2017)","make":"Audi","model":"R8","trim":"V10","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2017,"included":false,"base":150000,"multi":150000,"long":150000},
 {"sheet":"Rolls-Royce Phantom","make":"Rolls-Royce","model":"Phantom","trim":null,"colour":null,"body":"Sedan","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":350000,"multi":350000,"long":350000},
 {"sheet":"Rolls-Royce Culling Black Badge","make":"Rolls-Royce","model":"Cullinan","trim":"Black Badge","colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":300000,"multi":300000,"long":300000},
 {"sheet":"Lamborghini Urus (Grey)","make":"Lamborghini","model":"Urus","trim":null,"colour":"Grey","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":200000,"multi":200000,"long":200000},
 {"sheet":"Lamborghini Urus (White)","make":"Lamborghini","model":"Urus","trim":null,"colour":"White","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":200000,"multi":200000,"long":200000},
 {"sheet":"Lamborghini Urus (Black)","make":"Lamborghini","model":"Urus","trim":null,"colour":"Black","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":200000,"multi":200000,"long":200000},
 {"sheet":"Lamborghini Urus (Green)","make":"Lamborghini","model":"Urus","trim":null,"colour":"Green","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":200000,"multi":200000,"long":200000},
 {"sheet":"Lamborghini Urus Performante","make":"Lamborghini","model":"Urus","trim":"Performante","colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":200000,"multi":200000,"long":200000},
 {"sheet":"BMW M4 Competition","make":"BMW","model":"M4","trim":"Competition","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":55000,"multi":55000,"long":55000},
 {"sheet":"Porsche Taycan Turbo","make":"Porsche","model":"Taycan","trim":"Turbo","colour":null,"body":"Sedan","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":60000,"multi":60000,"long":60000},
 {"sheet":"Range Rover Sport","make":"Land Rover","model":"Range Rover Sport","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":55000,"multi":55000,"long":55000},
 {"sheet":"McLaren 720S (Orange)","make":"McLaren","model":"720S","trim":null,"colour":"Orange","body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":190000,"multi":190000,"long":190000},
 {"sheet":"Cadillac Escalade (2026)","make":"Cadillac","model":"Escalade","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2026,"included":false,"base":75000,"multi":75000,"long":75000},
 {"sheet":"Chevrolet Corvette Z06","make":"Chevrolet","model":"Corvette","trim":"Z06","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":60000,"multi":60000,"long":60000},
 {"sheet":"Range Rover LWB (Black Gloss)","make":"Land Rover","model":"Range Rover","trim":"LWB","colour":"Black Gloss","body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":75000,"multi":75000,"long":75000},
 {"sheet":"Lamborghini Huracan Evo","make":"Lamborghini","model":"Huracan","trim":"Evo","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":200000,"multi":200000,"long":200000},
 {"sheet":"McLaren 570S (Blue)","make":"McLaren","model":"570S","trim":null,"colour":"Blue","body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":175000,"multi":175000,"long":175000},
 {"sheet":"Porsche 911 GT3RS","make":"Porsche","model":"911","trim":"GT3 RS","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2024,"included":false,"base":110000,"multi":110000,"long":110000},
 {"sheet":"C8 corvette convertible","make":"Chevrolet","model":"Corvette","trim":"C8","colour":null,"body":"Convertible","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2025,"included":false,"base":70000,"multi":70000,"long":70000}
],"rentals":[]}'::jsonb);

update partner_rates set source = 'Sauga City Rentals public site, December 5, 2026 (migration 5701)'
 where vehicle_id in (select v.id from vehicles v join partners p on p.id = v.partner_id where lower(p.business_name) = 'sauga city rentals')
   and source like '%migration 0093%';

-- these pages state the year, so it is real
update vehicles set year_approximate = false
 where partner_id = (select id from partners where lower(business_name) = 'sauga city rentals') and partner_sheet_name in ('BMW X4', 'BMW X4', 'Audi R8 V10 (2017)', 'Cadillac Escalade (2026)', 'C8 corvette convertible') and year_approximate;
