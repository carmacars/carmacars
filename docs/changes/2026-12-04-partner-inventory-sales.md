# Partner inventory in Sales (REQ-666, 700, 705, 706; migration 5700)

The owner: "we need to make it easier for sales staff to see what cars are available and filter it by 01 motors and other partners and our own inventory" (REQ-666). "We're not able to send offers on cars that don't have your inputted and all full detail details for the vehicle ... for the 01 Motors cars we don't have that type of details" (REQ-700). "When a request comes in for an 01 Motors car, the salespeople should have instructions on contacting 01 Motors and seeing if the car is available, because we haven't gotten a partner ID from them yet." (REQ-705). "I also want to add in the inventory from Sauga City Rentals, because we have a referral agreement from them too." (REQ-706).

## What changed

- **Where a car comes from.** `app.vehicle_supply_group` is `ours`, `o1_motors` or `partner`. The offer screen's car list (`app.staff_offer_form`) carries it, with a "Whose car" filter on the screen.
- **Available cars for Sales and customer service.** Staff > Find a car, with no search typed, lists the cars (free for the chosen dates when dates are given) with the filter All cars, Our own, 01 Motors, Other partners, and a Send an offer button per car.
- **Offers on cars with a partial profile.** 0093 refused an offer while a partner car's year was not confirmed. That refusal is gone. The offer, the renter's request view and the agreement name the car without a year until staff confirm it (the year in their JSON is null, the pages print make and model).
- **01 Motors steps.** A partner car's request or offer shows "Check with 01 Motors first" (four steps) on the booking page and on the offer screen while the partner has no partner ID (the CRM location id on its connection). Once the id is saved the steps stop.
- **Sauga City Rentals** is on file as a partner. Commission and markup are empty until its terms are set.

## Sauga City Rentals cars (migration 5701)

Read on Dec 5 in the owner's Chrome from saugacityrentals.com: 29 vehicles. The owner: "every single one of both of those company's cars are available to us and should be added", "make sure u dont duplicate inventory. and its fine to have multiple of the same cars if they are different in colour or year or something", and "i dont think i had any saugacity inventory before but make sure ur putting saugacity inventory AND 01 motors inventory". Sauga City is a different company from 01 Motors, so its cars are its own: each site car is matched only to a car Sauga City already has on file (`app.partner_site_car_add`; `partner_site_cars` records which car on file each site car is), and only a car with no match is added, so a second run adds nothing. Sauga had no cars before, so all 29 are added, on the price-sheet path with markup and discount 0, published as requests. Several cars of one model are kept when they differ in colour or year (the Urus in grey, white, black and green). Years stated on the site: R8 V10 2017, Escalade 2026, BMW X4 2022, C8 2025, Suburban 2026. Seats, doors, drive and gearbox stay empty (the pages do not give them). Deposit, age and licence rules are in the partner's notes.

## Partner websites: all collections and their photos (REQ-737, migration 5702)

The owner: "Include all of their collections. and use their photos."

- A partner row can name its website (`site_url`) and how to read it (`site_kind`): `shopify` for 01 Motors, `static` for Sauga City Rentals.
- Once a day the server job (the CRM job's tick) reads every collection of the 01 Motors store, the chauffeur service too. A product matches a car already on file when the words of one contain the other's (colours and filler ignored). Cars as alike as each other (one model in two colours) are told apart by the colour in the title: a colour on file takes its own photos, a colour not on file is a new car, and a tie the title cannot settle is a new car too (a different colour or year is its own car). A listing "... - Hotel" is the same car at a hotel rate: it is skipped and the base car keeps its photos. A product with no match is added as a new partner car through the same path as the price sheet, at the site's price (the site has one price, so the 3+ day and 7+ day rates equal it), with an approximate year.
- Photos are copied into the public bucket, 24 a run, only for a car with no photo of its own and only addresses not copied before. The store keeps some originals as HEIC, so the address asks the store for a JPEG.
- Sauga City's 217 photos (every photo on its 29 cars' pages; 217 across all 29 vehicles were read and checksummed) are listed in `partner_photo_sources` as links in its public car-images storage. The 01 Motors store lists every photo of a product in its feed (439 across 108 products), so no click into each card is needed.
- The photos are copied as they are. Editing them to our angles and backdrop (Gemini subscription) is the studio of REQ-743 and REQ-768, which ships with 5740 and waits on the deploy hold.

## Still open

- 01 Motors' site pictures are partly ChatGPT-made or taken from other sites (its A220 AMG page shows a "2021 Mercedes A-Class" stock photo). The owner chose to use them. Real photos replace them one car at a time in Admin.
- The four Sauga City vehicles with no daily price on its site (sprinter, Suburban, S63, Maybach at $300 an hour) are "price on request" (migration 5701): Sales sees that in the car list and on the offer screen (the Maybach also shows $300 an hour) and sets the price on the offer. They have no public listing. A 01 Motors product with no price is not added.
- Mahad's already-uploaded 01 Motors years and synced availability stay: a product that matches a car on file keeps that car's year and photos; the sync only adds photos to a car with none.
- After the deploy the job runs on the server (the sandbox that built this cannot reach either site): check that the 01 Motors cars and photos arrive and that the HEIC-to-JPEG address works.

## Guides

No guide change yet: the new filter and the 01 Motors steps explain themselves on screen. A Sales guide line is a follow-up.

## Tests

`supabase/tests/99_req666_partner_inventory.sql`, `web/src/features/partner/supply.test.ts`.
