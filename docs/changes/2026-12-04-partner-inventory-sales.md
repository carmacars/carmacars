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

## Still open (REQ-706)

- Photos. 01 Motors' site images are ChatGPT-made pictures or pictures from other sites, so they are not imported. Sauga City's photos need the owner's yes and an upload from a machine that can reach its site.

## Guides

No guide change yet: the new filter and the 01 Motors steps explain themselves on screen. A Sales guide line is a follow-up.

## Tests

`supabase/tests/99_req666_partner_inventory.sql`, `web/src/features/partner/supply.test.ts`.
