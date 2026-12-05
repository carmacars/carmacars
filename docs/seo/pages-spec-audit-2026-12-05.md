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
| Driving score | Not built, no definition or source | no match in web/src |
| Places, airport and transit | Built | depth.ts section "logistics" |
| Events | Not built on vehicle pages (event pages exist separately) | PROGRAMMATIC in lib/edge/page-cache.ts |
| Colours | Built as colour pages and tiers | vehicles/deep.tsx tiers |
| Generations | Partly (production years), no generation names | car-kit.ts production_start |
| MSRP and value | MSRP built; value and depreciation not built | car-kit.ts msrp_cad |
| Our rental price | Built | depth.ts section "cars" |
| Our services, add-ons | Services built (ServicePromo, BusinessInfo); add-ons not on vehicle pages | seo/BusinessInfo.tsx |
| Travel time to us | Built | depth.ts logistics (driveMinutes) |
| Tolls | 407 fee shown on pages | seo/local-data.ts ETR407 |
| Production facts | Built (start, end, units, North American sales) | car-kit.ts |
| Competitors, renter types | Not built, no source | no match in web/src |
| Trims | Trim pages are deleted (REQ-678); trims listed on the page: not built | vehicles/deep.tsx |
| Features, seats, doors | Built | car-kit.ts |
| Luggage with a fit tool | Luggage built; the fit tool is not | car-kit.ts (suitcases, cargo_l) |
| Licences and payments we accept | Licences built; payments accepted not on vehicle pages | depth.ts section "requirements" |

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
