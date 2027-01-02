-- REQ-168 (owner, Nov 28: "Is our SEO AEO and GEO all perfect and tip top and ranking extremely well? Check it"):
-- a few pages did not carry the words of the search they answer (Pearson had no "airport", the 7 seat page no "7 seater",
-- rideshare no "Uber", two headings no city), and two guides did not give the fee in their first line. Each line changes
-- one field and only while it still reads as it did, so a later edit in Admin is kept.
set search_path = public, app, extensions, pg_catalog;

update seo_pages set copy = jsonb_set(copy, '{seo_title}', '"Car Rental at Toronto Pearson Airport (YYZ) | {{brand}}"'), content_updated_at = now(), updated_at = now()
 where slug = 'pearson-airport-yyz' and copy ->> 'seo_title' like 'Toronto Pearson (YYZ) Car Rental%';

update seo_pages set copy = jsonb_set(copy, '{seo_title}', '"7 Seater and Minivan Rental in {{city}} | {{brand}}"'), content_updated_at = now(), updated_at = now()
 where slug = 'minivan' and copy ->> 'seo_title' like 'Minivan and 7 Seat Rental in %';

update seo_pages set copy = jsonb_set(copy, '{seo_title}', '"Car Rental for Uber and Rideshare Drivers in {{city}} | {{brand}}"'), content_updated_at = now(), updated_at = now()
 where slug = 'rideshare' and copy ->> 'seo_title' like 'Car Rental for Rideshare Drivers in %';
update seo_pages set copy = jsonb_set(copy, '{h1}', '"Car rental for Uber, rideshare and delivery drivers in {{city}}"'), content_updated_at = now(), updated_at = now()
 where slug = 'rideshare' and copy ->> 'h1' = 'Car rental for rideshare and delivery drivers';

update seo_pages set copy = jsonb_set(copy, '{h1}', '"Car rental delivery in {{city}}, to your home, hotel or office"'), content_updated_at = now(), updated_at = now()
 where slug = 'car-delivery' and copy ->> 'h1' = 'Car rental delivered to your home, hotel or office';

update seo_pages set copy = jsonb_set(copy, '{h1}', '"Insurance replacement car rental in {{city}}"'), content_updated_at = now(), updated_at = now()
 where slug = 'insurance-replacement' and copy ->> 'h1' = 'Insurance replacement rental while your car is off the road';

update articles set seo_title = 'Winter Tires and Winter Driving in an Ontario Rental Car', content_updated_at = now(), updated_at = now()
 where slug = 'winter-driving-in-ontario-in-a-rental-car' and coalesce(seo_title, title) like 'Winter Driving in Ontario in a Rental Car%';
update articles set summary = 'Ask for winter tires in your request: they cost {{winter}} a day, capped at {{winterCap}} for the rental.', content_updated_at = now(), updated_at = now()
 where slug = 'winter-driving-in-ontario-in-a-rental-car' and summary like 'Practical advice for renting and driving in snow%';

update articles set summary = 'The 407 ETR has no toll booths. In a rental you pay the toll at cost plus {{tollFee}} for each notice we handle.', content_updated_at = now(), updated_at = now()
 where slug = '407-etr-tolls-in-a-rental-car' and summary like 'The 407 ETR has no toll booths. Here is how%';
