# Partner inventory in Sales (REQ-666, 700, 705, 706; migration 5700)

The owner: "we need to make it easier for sales staff to see what cars are available and filter it by 01 motors and other partners and our own inventory" (REQ-666). "We're not able to send offers on cars that don't have your inputted and all full detail details for the vehicle ... for the 01 Motors cars we don't have that type of details" (REQ-700). "When a request comes in for an 01 Motors car, the salespeople should have instructions on contacting 01 Motors and seeing if the car is available, because we haven't gotten a partner ID from them yet." (REQ-705). "I also want to add in the inventory from Sauga City Rentals, because we have a referral agreement from them too." (REQ-706).

## What changed

- **Where a car comes from.** `app.vehicle_supply_group` is `ours`, `o1_motors` or `partner`. The offer screen's car list (`app.staff_offer_form`) carries it, with a "Whose car" filter on the screen.
- **Available cars for Sales and customer service.** Staff > Find a car, with no search typed, lists the cars (free for the chosen dates when dates are given) with the filter All cars, Our own, 01 Motors, Other partners, and a Send an offer button per car.
- **Offers on cars with a partial profile.** 0093 refused an offer while a partner car's year was not confirmed. That refusal is gone. The offer, the renter's request view and the agreement name the car without a year until staff confirm it (the year in their JSON is null, the pages print make and model).
- **01 Motors steps.** A partner car's request or offer shows "Check with 01 Motors first" (four steps) on the booking page and on the offer screen while the partner has no partner ID (the CRM location id on its connection). Once the id is saved the steps stop.
- **Sauga City Rentals** is on file as a partner with no cars. Commission and markup are empty until its terms are set.

## Sauga City Rentals cars (migration 5701)

Its public fleet page lists five cars (Lamborghini Urus 2024, Huracan STO 2021, GMC Yukon 2024, Audi A6 2024, Porsche Boxster 2019) with daily and weekly rates. They are added through `app.partner_fleet_import_0093`, published as requests with the studio stand-ins. Renters pay its published rate: markup and discount are 0 (no markup or REQ-423 discount was agreed for this partner). Commission stays empty. Seats, doors, drive and gearbox are empty because the page does not give them. Deposits and mileage are in the partner's notes.

## Partner websites: all collections and their photos (REQ-737, migration 5702)

The owner: "Include all of their collections. and use their photos."

- A partner row can name its website (`site_url`) and how to read it (`site_kind`): `shopify` for 01 Motors, `static` for Sauga City Rentals.
- Once a day the server job (the CRM job's tick) reads every collection of the 01 Motors store except its chauffeur service. A product matches a car already on file when the words of one contain the other's (colours and filler ignored). Two cars as alike as each other (one model in two colours) get no photos, so a blue car's photos never go on the grey one. A product with no match is added as a new partner car through the same path as the price sheet, at the site's price (the site has one price, so the 3+ day and 7+ day rates equal it), with an approximate year.
- Photos are copied into the public bucket, 24 a run, only for a car with no photo of its own and only addresses not copied before. The store keeps some originals as HEIC, so the address asks the store for a JPEG.
- Sauga City's five photo addresses (its `/images/<car>.jpg` files) are listed in `partner_photo_sources`.

## Still open

- 01 Motors' site pictures are partly ChatGPT-made or taken from other sites (its A220 AMG page shows a "2021 Mercedes A-Class" stock photo). The owner chose to use them. Real photos replace them one car at a time in Admin.
- Sauga City's fleet page may list more than the five cars read on Dec 4; its page needs a script to load, so only five were read.
- After the deploy the job runs on the server (the sandbox that built this cannot reach either site): check that the 01 Motors cars and photos arrive and that the HEIC-to-JPEG address works.

## Guides

No guide change yet: the new filter and the 01 Motors steps explain themselves on screen. A Sales guide line is a follow-up.

## Tests

`supabase/tests/99_req666_partner_inventory.sql`, `web/src/features/partner/supply.test.ts`.
