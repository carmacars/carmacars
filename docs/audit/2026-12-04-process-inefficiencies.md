# Process inefficiencies: car entry, Admin portals, rental flow (REQ-398)

Written Dec 4, 2026, for the owner. Each item has its fix and whether the fix is **built**, checked in the code (file
cited), **partly built** or **open**.

How it was made, honestly: this is a reading of the code, the tests and the change notes for the whole path from a request
to the deposit return. It is **not** a click-through on a live test copy: that pass is REQ-089 ("test every function of
every portal") and it still has to be run. Items marked "check live" need that pass to confirm the screen behaves as the
code says. No live data was touched.

## 1. Handover needs a signed agreement and a deposit, or an Admin waiver (the rule in the REQ)

| Check | Where it is enforced | Test |
| --- | --- | --- |
| Licence approved (every driver's identity verified) | Booking status trigger, `supabase/migrations/0011_status_flows.sql` (the `on_rent` branch) | `supabase/tests/99_handover_essentials.sql:58` |
| Deposit held, or waived by an Admin with a reason | The same trigger (a held or captured deposit when the deposit is above 0); `app.complete_handover` ("the Deposit is taken at pickup, before handover, or waived by an Admin with a reason", `0020_operations.sql:1444`); `app.waive_deposit` is Admin only and needs a reason (`0019_booking_app.sql:2200`, check constraint at line 75) | `supabase/tests/09_operations.sql:213` |
| Renter signed the agreement, or an Admin recorded the paper copy | `app.booking_signature_guard` (`0185_paid_before_signing.sql:70`) | `supabase/tests/32_legal_texts.sql:113` |
| The renter and staff are told before pickup | `app.essentials_sweep` (reminders, evening task), `0263_handover_essentials.sql` | `99_handover_essentials.sql` |

Gap found: the agreement refusal covers a rental **added by staff** and a booking **paid before it was signed**. The other
paths rely on the sign-then-confirm order of the online flow. No single database rule says "no `on_rent` without a signed
agreement, whatever the path". **Fix (open):** one rule in the status trigger for every non-owner booking, with a test per
path (online, offer, staff-added, partner). It needs a migration, which this documents batch may not add, so it is queued
as the first item of the next build batch.

## 2. Car entry

| # | Inefficiency | Fix | Status |
| --- | --- | --- | --- |
| C1 | The same car details were typed on six screens (Add a car, Add a car for an owner, Fleet, the owner's application, the connector, the staff owner screen) | One function fills every add path with the class defaults: fleet number, a full rate card, deposit, delivery fee, drivers 18 to 20 | **Built**, `docs/changes/2026-10-21-car-defaults.md`, migration 0087 (`app.apply_car_defaults`) |
| C2 | Make, model and trim came back in capitals and were fixed by hand | Proper case on write | **Built**, same note (`app.car_name_case`) |
| C3 | An owner with many cars entered them one by one | Paste or upload a list of VINs; the cars are made and decoded | **Built**, `web/src/features/onboarding/VinList.tsx`, `vin-list.ts`; `docs/changes/2026-11-08-r34-owner-onboarding.md` |
| C4 | Photos were downloaded and added by hand | Paste a Google Drive folder link and the photos are matched to cars | **Built**, `web/src/features/drive-import/`, `docs/changes/2026-11-07-r33-drive-import.md` |
| C5 | Government forms were filled again by hand for each car | The forms are filled from the owner and car data when a car is added | **Built**, `docs/changes/2026-10-23-form-fillers.md` |
| C6 | VIN details were typed | VIN decoder fills the car | **Built**, `web/src/server/actions/vin.ts`, `web/src/features/vin/` |
| C7 | Rates for many cars changed one car at a time | Rates for many cars | **Built**, `web/src/app/admin/vehicles/bulk-rates/page.tsx` |
| C8 | An owner who uploaded a wrong onboarding photo could not change it | Onboarding photos are replaceable (REQ-474) | Component exists (`web/src/features/onboarding/OnboardingPhotos.tsx`); **check live** that owner, staff and Admin can each replace one |
| C9 | A new car added later got different terms from the owner's other cars (a live case) | A later car takes the owner's existing terms unless an Admin sets otherwise (REQ in the Dec 4 audit) | **Open**: not verified in code in this batch |
| C10 | Car entry has six doors, so each new field must be added six times | Keep one function behind every door (C1) and add a test per door when a field is added | **Partly built**: the function exists; the per-door test rule is new |

## 3. Admin portals

| # | Inefficiency | Fix | Status |
| --- | --- | --- | --- |
| A1 | Pages were scattered; the same thing lived on several menus | Pages grouped into hubs with one row each; a staff role sees only its section | **Built**, `docs/changes/2026-11-29-portal-simplify.md`, `web/src/features/admin/hubs.ts` |
| A2 | Pages that do one thing took a menu slot | They are buttons on their parent page (Add a car, Rates for many cars, Import photos from Drive) | **Built**, `hubs.ts:8` and `:51` |
| A3 | Admin and staff had to look in many places for what needs doing | One To do board and one Today list, grouped by kind so 30 tasks of one kind are one line | **Built**, `web/src/features/admin/todo/`, `docs/changes/2026-11-06-owner-todo-usage-noise.md` |
| A4 | Setup steps that only the owner can take were hidden | Every production deploy ends with "owner steps (N waiting)" | **Built**, `scripts/deploy/owner-steps.sh`; the guide is `docs/runbooks/owner-setup-guide.md` |
| A5 | A page lost its scroll position on a same-page click (REQ-410) | Keep the position | **Partly built**: some tables keep it (`SortTable.tsx`); **check live** on every portal |
| A6 | Marking a return needed several steps and overdue rentals stayed stuck (REQ-459) | One step to mark a return | **Open**: `web/src/features/returns/ReturnedForm.tsx` exists, but the one-step behaviour was not confirmed here; **check live** |
| A7 | Staff team page had no search or per-person actions (REQ-708) | Search and a click-through per person | **Open**: not verified in code |
| A8 | The Admin menu and the staff menu repeat the same links | One list drives both (`hubs.ts` holds `admin` and `staff` groups) | **Built** |

## 4. Rental flow, request to deposit return

| # | Step | Inefficiency | Fix | Status |
| --- | --- | --- | --- | --- |
| R1 | Request | Renter retypes details at sign and pay | One record carries from request to offer to agreement | **Built** (principle 4 of `docs/blueprint/00-overview.md`) |
| R2 | Offer | An expired offer could not come back without a new one | Reopen an expired offer in one click; renters can ask | **Built**, `web/src/features/offers/ReopenOffer.tsx` |
| R3 | Offer | Staff needed an Admin for a quick booking | Book it now with an Admin approval path | **Built**, `OfferComposer.tsx` |
| R4 | Before pickup | The renter did not know the licence and the agreement were still missing | A reminder the day before and an evening task | **Built**, `0263_handover_essentials.sql` |
| R5 | Before pickup | The renter did not know the steps | The step-by-step walkthrough | **Built**, `docs/changes/2026-11-05-rental-walkthrough.md` |
| R6 | Handover | Papers could be missing at the car | The gates in section 1 | **Partly built**: see the agreement gap |
| R7 | Handover | Photo sets were incomplete | `app.condition_report_problems` refuses an incomplete set | **Built**, `0020_operations.sql:1465` |
| R8 | Return | Deposit release needed hand checks | Checks list and an Admin To do; money out is only prepared | **Built** (deposit reviews, `web/src/app/admin/deposit-reviews`) |
| R9 | After | Reviews were asked by hand | Automatic review requests | **Built**, `docs/changes/2026-10-24-review-requests.md` |
| R10 | Rideshare | Drivers needed platform documents by hand | The renter makes them from the booking page | **Built**, `web/src/app/account/bookings/[number]/rideshare/page.tsx` |

## 5. Schedule

1. **Next build batch, first:** the single agreement rule (section 1), C9, A6, A7 each with tests.
2. **Run REQ-089 on a test copy** (request to deposit return, every portal) and turn each "check live" item into a pass or
   a bug.
3. Add the per-door test rule (C10) to `docs/engineering-rules.md` when the next car field is added.
4. Update this file with each result and report the changes to the owner at the next release.
