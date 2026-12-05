# Vehicle SEO pages: REQ-678 section list against the code (Dec 5 2026)

Source of the list: REQ-678 (the owner's Nov 30 list, as the Dec 4 chat audit summarised it). The Nov 30 message itself
(chat index 7345) is not in the repo: any point it holds that the summary dropped is missing here. Rule for every
section: free cited source, never an invented value, a fact that is not in the input is left out.

State is read from code on branch claude/project-thread-u4kjdt (merged with the SEO branch jglmj8, a3f062d57).

| Point in REQ-678 | State | Evidence |
|---|---|---|
| Performance (power, torque, 0 to 100 km/h, top speed) | Built, shows only when vehicle_specs holds the value | web/src/features/seo/car-kit.ts KIT_ROWS |
| Fuel, or EV battery and charging | Built (NRCan, fueleconomy.gov, DC/AC kW, connector) | car-kit.ts KIT_ROWS, vehicles/deep.tsx StatsBlock |
| Tires and rims with prices | Sizes built; prices not built, no source chosen | car-kit.ts (tire_size, rim_size) |
| Oil | Not built | no oil field in vehicle_specs |
| Maintenance | Built (cost a year and per 10,000 km, sourced) | depth.ts section "maintenance" |
| Common issues | Built on the SEO branch (NHTSA recalls and complaints) | depth.ts section "issues" |
| Photos with metadata | Built on the SEO branch (place and brand in alt, ImageObject) | seo/photo-meta.ts |
| Local parking | Built (lots and street parking near transit) | depth.ts section "parking" |
| Gas prices | Built from Program settings | depth.ts DepthFacts.fuel |
| Driving score | Built (Dec 5): mean of the car's own ratings, 3 or more needed, method on the page | car-kit.ts drivingScore |
| Places, airport and transit | Built | depth.ts section "logistics" |
| Events | Not built on vehicle pages (event pages exist separately) | PROGRAMMATIC in lib/edge/page-cache.ts |
| Colours | Built as colour pages and tiers | vehicles/deep.tsx tiers |
| Generations | Partly (production years), no generation names | car-kit.ts production_start |
| MSRP and value | MSRP built; value and depreciation not built | car-kit.ts msrp_cad |
| Our rental price | Built | depth.ts section "cars" |
| Our services, add-ons | Built (Dec 5): add-ons from the fee schedule on every vehicle page | depth.ts, depth-data.ts addOns |
| Travel time to us | Built | depth.ts logistics (driveMinutes) |
| Tolls | 407 fee shown on pages | seo/local-data.ts ETR407 |
| Production facts | Built (start, end, units, North American sales) | car-kit.ts |
| Competitors | Not built: no free sourced list of rival cars | none |
| Renter types | Built (Dec 5): rules on the car's own figures, each rule shown | car-kit.ts renterTypes |
| Trims | Built: trims named on the model page lead and listed on the year page (section h-trims) | vehicles/views.tsx |
| Features, seats, doors | Built | car-kit.ts |
| Luggage with a fit tool | Built (Dec 5): bags that fit, with the rule | car-kit.ts luggageFit |
| Licences and payments we accept | Built (Dec 5): payments from the card state (e-Transfer, cards when on) | depth-data.ts payments |

## Why the pages still look thin

Most of the built sections print only values found in vehicle_specs, and the seo-data workflow loads specs for the
fleet and the popular models only: the Nov 30 run loaded 129, 1,397 and 1,967 spec rows (3,493 in all) against 991 models
in 7,394 model years. A page whose model has no row shows the price, the place and the generic sections. Coverage of
vehicle_specs, not the template, is the main gap. NHTSA recall reads returned 400 for 2025 models and the Overpass
(OpenStreetMap hotels) read returned 502 in the same run.

## Next builds (no outside source needed first)

1. Trims listed on the model page (trim pages are deleted): from vehicle_catalog_trims.
2. Add-ons and payments we accept on every vehicle page, from the Program settings the booking page reads.
3. Luggage fit tool from cargo_l, suitcases and seats.
4. Widen the spec load to every model of the matrix, then the sections above fill on their own.

## Dec 5 later: built from our own data (migration 5971)

Oil, tire and rim costs: the median of CarmaCars' recorded maintenance jobs (company_expenses: maint_oil, maint_tires, rims by
their text) on the same make and model, with the job count, range and latest date, labelled "what it cost CarmaCars". Prices
an Admin types (Admin > Marketing > Page costs, with source and date) show beside them. Value: Canadian Black Book average of
our cars of the model year against the MSRP in vehicle_specs, and asking prices of our cars for sale. Competitors: same year and
EPA class of other makes (5970). Events: /events rows with their sources. Honest state of the data on Dec 5: the live expense
list holds one maintenance row (a safety and tire job), so most pages show none of these until jobs are recorded in the
maintenance tracker or prices are entered. The fleet's purchase price is not stored in the database (only Black Book value,
replacement value and asking price), so depreciation is Black Book against MSRP, not against purchase price.

## Dec 5 latest: generation, 0 to 60 mph, oil (migration 5973)

Fields generation, zero_60_mph, oil_grade, oil_capacity_l are accepted in vehicle_specs and shown in the figures table.
Generation is loaded from Wikidata by the seo-data workflow (a car model named for the model plus a code in brackets or the
word generation, in production that model year); value and source link are stored. 0 to 60 mph, oil grade and oil capacity
have no free structured feed the workflow can reach: they load through the workflow's csv part from a cited file
(source oem or open_dataset, https source_url per row). Until a file is loaded the pages show none of the three.
Test of the Wikidata part: the next seo-data run (the sandbox cannot reach Wikidata).
