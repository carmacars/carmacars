-- 5701: Sauga City Rentals' five cars (REQ-706), from the daily and weekly rates on its public fleet page (read Dec 4, 2026).
-- Same path as 01 Motors' sheet (app.partner_fleet_import_0093): each car is added once (a second run adds nothing), published
-- as requests with the studio stand-ins until real photos are added. The page shows year, make, model, body type and rates; it
-- gives no seats, doors, drive or gearbox, so those stay empty (nothing is invented). The weekly rate is a 7 day price: the 7+ day
-- rate a day is a seventh of it. There is no 3+ day tier, so that rate equals the daily rate.
-- The renter pays the partner's published rate (markup 0 and discount 0, REQ-423's 10% discount is not assumed): no markup or discount was agreed for this partner. Commission stays empty
-- until its referral terms are set. Deposits ($2,000 to $10,000), mileage (150 to 250 km a day) and overage fees are on its page
-- and go in the partner's notes for staff; they are not loaded into the cars' rate cards.
update partners set markup_bps = 0, discount_bps = 0, payout_basis = 'partner_rate',
       notes = 'Referral agreement (REQ-706). Published rates, deposits and mileage (its fleet page, Dec 4 2026): Urus $5,000 deposit, 200 km/day, $1.00/km over; Huracan STO $10,000, 150 km/day, $2.00/km; Yukon $2,500, 250 km/day, $0.50/km; A6 $2,000, 200 km/day, $0.45/km; Boxster $3,000, 200 km/day, $0.75/km. Delivery in the GTA is $50. Commission is empty until its terms are set. Markup and discount are 0: renters pay its published rate.'
 where lower(business_name) = 'sauga city rentals' and markup_bps is null;

select app.partner_fleet_import_0093('{"partner":{"business_name":"Sauga City Rentals"},"cars":[
 {"sheet":"Lamborghini Urus","make":"Lamborghini","model":"Urus","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2024,"included":false,"base":80000,"multi":80000,"long":71429},
 {"sheet":"Lamborghini Huracan STO","make":"Lamborghini","model":"Huracan","trim":"STO","colour":null,"body":"Coupe","seats":null,"doors":null,"drive":null,"transmission":null,"class":"exotic","year":2021,"included":false,"base":120000,"multi":120000,"long":107143},
 {"sheet":"GMC Yukon","make":"GMC","model":"Yukon","trim":null,"colour":null,"body":"SUV","seats":null,"doors":null,"drive":null,"transmission":null,"class":"suv","year":2024,"included":false,"base":35000,"multi":35000,"long":30000},
 {"sheet":"Audi A6","make":"Audi","model":"A6","trim":null,"colour":null,"body":"Sedan","seats":null,"doors":null,"drive":null,"transmission":null,"class":"premium","year":2024,"included":false,"base":25000,"multi":25000,"long":21429},
 {"sheet":"Porsche Boxster","make":"Porsche","model":"Boxster","trim":null,"colour":null,"body":"Convertible","seats":null,"doors":null,"drive":null,"transmission":null,"class":"luxury","year":2019,"included":false,"base":40000,"multi":40000,"long":35714}
],"rentals":[]}'::jsonb);

update partner_rates set source = 'Sauga City Rentals public fleet page, December 4, 2026 (migration 5701)'
 where vehicle_id in (select v.id from vehicles v join partners p on p.id = v.partner_id where lower(p.business_name) = 'sauga city rentals')
   and source like '%migration 0093%';

-- the page states the years, so they are real (the import marks a sheet's year approximate)
update vehicles set year_approximate = false
 where partner_id = (select id from partners where lower(business_name) = 'sauga city rentals') and year_approximate;
