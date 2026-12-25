# Group 4: email, owner, calendar and search (Dec 11)

Migrations 6440 to 6444. REQ-912, 915, 917, 919, 921, 923, 924, 925, 926. REQ-918 is not code (below).

## What it does
- **6440 weekly new cars (REQ-915, 919, 926).** The new-cars email is one email on Monday (Toronto), not within 6 days of the last one, with every car not announced yet. A car with an owner application (`vehicle_onboardings.application_id`) is never in it (`app.marketing_car_from_application`). REQ-919 cause: the marketing audience holds every address given on the site, including the owner's, and 5822 mailed it every day a car was listed. It was real sends, not a loop.
- **6441 email leads (REQ-917, 923).** `/api/inbound/ask` now also takes the lead inboxes (owners, owner: owner lead; contact, hello, rent, info, sales, help: renter lead) and calls `server_email_lead`, which goes through `app.submit_lead` (source `email`, one lead per message id). Sales shows it as Email; owner leads enter the owner pipeline. Quick reply on the lead page (`lead_reply` door action, `app.lead_email_reply`) sends the email `sales_lead_reply`, logs the contact like a call or text, keeps the claim rules and refuses a phone number or email address in the words (REQ-613).
- **6442 approval commission (REQ-924).** The approval page already sets the insurance fee and the revenue split per car. It now also decides the pending commission request of the salesperson who brought the owner in: approve as asked, change the terms, or decline. The approval is refused until it is decided. A salesperson who asked for nothing earns nothing (Nov 1 rule). The connector tool approve_owner_car cannot carry the decision: an owner with a pending request is approved on the page.
- **6443 calendar (REQ-925).** `renter_booking_confirmed` now carries a METHOD:REQUEST invite (pickup and return, same UIDs as the link's file) so the renter's calendar adds it without a click. Shifts, townhalls, interviews, Admin calls and meetings already did (5000, 5472, 6040).
- **6444 search (REQ-912).** Admin search: owners of every kind and by first and last name, plus Leads, Staff, Investors and Owner applications groups.
- **REQ-921.** The owner apply form refuses an Apple Hide My Email address (`@privaterelay.appleid.com`) with words: such an address only receives mail from senders the person approved, so our sign-up and password emails never reach it. Shared with the app (`app-words/owner-apply.ts`).

## Not code
- REQ-918 (staff sign-in): `change_signin_email` (6372) moves an account to a new address and sends the set-password link. It needs the new address, which is not in the project files.
- The lead inboxes need mail forwarded to `<inbox>@in.carmacars.ca`; only inboxes already routed there reach the site.

## Tests
`supabase/tests/99_bookings_search.sql` (search), `99_booking_calendar.sql` (invite), `99_r46_lead_phone_unlock.sql` (email lead and Quick reply), `99_r37_no_credit_for_support.sql` (commission gate, new-cars rules), `web/src/features/owner/fleet-route.test.ts` (relay address).

## Guides
No guide change yet: the Quick reply, the commission step of the approval and the wider search have no guide text. A follow-up adds it to `va/sales` and `admin/getting-around-admin`.

## Search everything (Dec 12, REQ-912 again)

The owner: "the search feature needs to include owners and EVERYTHING in the database, not just renters". Migration 6445 wraps app.admin_search:
bookings (requests and offers) now match the renter's name, email, phone and the plate; new groups for owner invoices, owner statements, payouts,
claims and incidents, insurance replacements, e-Transfer receipts, expenses, tolls and tickets, messages, documents, To dos and referral partners.
The web Search page and the app show the same page, so both get every group. Admin only (assert_admin), as before.
Follow-up 6446: Quo calls and texts (number, name, transcript, summary, voicemail text), browser (Twilio) calls (number, staff, transcript, recorded) and
extension voicemails (caller number). Each Quo hit opens the Texts and calls inbox on that thread.
