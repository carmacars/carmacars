# Weekly funnel and the Ajar uRent review (REQ-658, REQ-659; migration 5790)

The owner (Nov 17): "Optimize my conversion rate" and "If there are any yorent features that u built for ajar that could
benefit carmacars then implement them for carmacars".

## Funnel (REQ-659), built

Migration `5790_r51_funnel_report.sql`: `app.funnel_weekly(p_by, p)`, door `admin_read` and `va_read` `funnel_weekly`
(Admins, customer service, Sales). Screen: Visitors, Funnel tab (`web/src/features/visitors/FunnelReport.tsx`, steps and
drops in `funnel.ts`). Test `supabase/tests/99_r51_funnel.sql`, unit test `funnel.test.ts`.

Two chains, by week (Monday, Toronto): visits (visit, car looked at, price shown, form started, request sent) and requests
(request, offer sent, offer approved, booked) with lost and still open beside them. The page names the biggest drop of the
last 4 finished weeks in each chain. Price shown and form started need visit events, which are kept `visitor_events_keep_days`
(90); older weeks show n/a, never a false zero.

What the weekly visit totals already say (Admin `visitor_weeks`, Dec 4): requests held at 24 to 50 a week and bookings at 13 to
36 while visits swung from 1,800 to 83,000 (week of Nov 23: 83,421 visits, 85,929 page views, 36 requests). That week's visits
are almost all one-page, new visitors, so visit-to-request rate is not a usable measure; the funnel counts requests and what
becomes of them, and shows pages-per-visit through the "Looked at a car" step.

## uRent features for CarmaCars (REQ-658), keep or drop

Source: Ajar `docs/handoff/YORENT_PARITY.md` (YP-01 to YP-42). CarmaCars already has: sort, filters and dates on the fleet
(`features/fleet/FleetBrowser.tsx`), reviews, wallet, rewards and promo codes, abandoned-request recovery, gift cards, guides and
FAQ pages, add-ons, request-to-offer with staff, deposits and e-sign.

| Feature | Decision | Why |
| --- | --- | --- |
| YP-22 Saved cars (wishlist) | Keep | Renters compare over days and return; nothing like it today. |
| YP-27 Compare up to 4 cars | Keep | Price, seats, deposit side by side on the fleet page. |
| YP-41 Recently viewed cars | Keep | Helps a returning visitor get back to the car they were pricing. No third-party tracker. |
| YP-26 Seasonal price rules | Keep (Abbas's yes, Dec 4, REQ-612) | Built as the holiday price uplift: migration 5721 (`app.holiday_uplift_for`), Admin > Settings > Rewards holidays. |
| YP-04, 12, 13 Sort, filters, map search | Already have | Sort and filters exist; no map search wanted. |
| YP-14, 33, 28 Reviews, wallet, promos | Already have | Exist. |
| YP-25 Request for quote | Already have | The request and offer flow is a quote. |
| YP-31 Instalments | Drop | Renters pay by e-Transfer, up to 30 days a trip. |
| YP-08, 09, 10 Hourly, holidays, units | Drop | One car is one unit, rented by the day. |
| YP-05, 06, 07, 23, 24, 29, 34 Vendor shops, commission tiers, vendor payouts, subscriptions, catalog, featured, PPC | Drop | CarmaCars owners are 50/50 partners and statements already exist. |
| YP-35, 36, 37, 40 Currency, sales, multi-cart, shipping | Drop | CAD only, rental only. |
| YP-42 Business accounts | Later | Revisit if the funnel shows company renters. |

## Built vs open

Built: the funnel, and the three kept features. They live in this browser only (local storage holds car slugs, nothing
goes to the server, no migration): Save and Compare buttons on every real car card (`features/car-lists`,
`components/CarCard.tsx`), `/saved` (Saved cars and Recently viewed), `/compare` (up to 4 cars side by side; the 5th is
refused with a note), a bar on `/cars` with the counts, and the car page records the car as recently viewed. Pages are
noindex. Unit test `features/car-lists/store.test.ts`. Not done: staff portals (these are renter-facing only), an e2e spec,
and a cross-device saved list (that needs an account table; ask if wanted).

Step each one improves (REQ-659): Save and Recently viewed bring a visitor back to a car already looked at (visit to car
looked at, and returning visits); Compare helps the choice between cars (car looked at to form started).

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
