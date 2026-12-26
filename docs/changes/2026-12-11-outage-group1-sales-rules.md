# Outage group 1: Sales rules and lead handling (REQ-865 to REQ-882)

Migrations 6400 to 6414. Branch claude/project-thread-mvz83z.

| REQ | What | Where |
|---|---|---|
| 866, 869, 870, 871 | Call before text or email; claim and a call before an offer | 6400 (app.contact_call_guard, request_answer_guard, staff_offer_create), RequestClaim banners (web and app) |
| 867 | Town hall lock after three missed in a row | 6401 |
| 878 | Town hall invite resent (stale sig) | 6402 |
| 877 | Free rental day earned (30 days, 5 sales, 20 handovers), one open at a time; unearned unused days held back (not deleted) | 6403 |
| 874, 865 | Handled by on every request; one person across leads; alerts go to the handler | 6404 |
| 868, 873, 875 | Team contacts; any staff adds a salesperson; Book a call | 6405 |
| 876 | Shifts, calls and tasks as three calendars on one private link | 6406, /api/shift-feed/<token>.ics?cal= |
| 872 | Own extension in Marketplace replies and the auto reply | 6407 |
| 879 | Verify licence beside Send offer; no licence gate on offers | RequestsQueue, BookingPage |
| 880 | Manager commission requests, Admin approves | 6409, /staff/team/commission, /admin/commission-requests |
| 881 | Offers open 48 hours (setting), accepted offer waits 48 hours, no close on pickup time | 6408 |
| 882 | Type-to-find car picker (offer composer, Change the car) | OfferComposer, CarChange |

Decisions: a customer who texted first may be answered; Admins and staff on call hold (CS, Fleet) are exempt; people locked under the old two-miss rule stay locked until an Admin unlocks them; REQ-878 cause is not provable from the server (server time is right), so the series invites are resent; manual car entry (REQ-882) was held, then approved by the owner (Dec 11): staff add a car not in the fleet by hand (migration 6411, `app.manual_car_create`); it is flagged NOT INSURED in the offer form and an Admin To do (`manual_car_coverage`) asks to confirm the insurance before any pickup.

Tests folded into: 99_offer_claims, 99_req511_sales_walk, 99_r50_in_site_calls, 99_r44_staff_in_canada, 99_req556_manager_invite_door, 99_r50h_calendar, 99_r48_offer_holds.

Guides: docs/guides/src/guides/outage1.py, content va.json and admin.json, migration 6410. export.py needs the screens folder (not in this checkout): content was edited by hand to match.

## Guides

`va/selling-rules-call-first-claim-and-who-handles-it`, `va/team-contacts-calls-and-commission-requests`, `admin/selling-rules-call-first-claim-and-who-handles-it`, `admin/team-contacts-calls-and-commission-requests`, `admin/commission-requests` (migration 6410).

REQ-865 follow-up (owner Dec 11 21:05 UTC, migration 6413): a notice to a group says the group, never the names. `app.audience_label` gives "All Sales", "All owners", "All staff". The new lead, unfinished request, owner lead and hot visitor alerts, and the lead burst notice, end with "Sent to All Sales."; the owner and investor mirror says "Sent to All owners" when a notice went to more than one person.
The Alerts feed (Admin and staff, web and app) folds the copies of one notice into one entry named by its group ("Sent to All owners: ..."), with "Who (n)" behind a tap and Mark read covering every copy (`web/src/features/alerts/group.ts`, `web/src/server/alerts.ts`, `AlertsFeed.tsx` on web and in the app).
REQ-993 (owner Dec 11 21:26 UTC, migration 6414): a one-tap Renter profile link on every request and offer row, the booking page, the offer form (under the chosen renter) and the lead page, for Admin and every staff role including Sales (inside the same window rule), and in the app on the offer and lead screens. The requests list carries renter_id.
REQ-877 follow-up (owner Dec 11 22:17 UTC, migration 6417): the month's top seller gets 1 free day, not 2 (setting staff_perk_top_seller_days, the monthly notice and the staff rewards pages and guides say the number of days).
