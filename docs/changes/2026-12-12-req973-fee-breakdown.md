# REQ-973: every fee, booking by booking, for shareholder owners and Admin (Dec 12)

Migrations 6570 (read) and 6571 (guides). co-owner doc 2 edit 12: "on each car and owner total show totals of all fees on bookings (rental, protection plan, delivery, extra km, winter tires, every fee) incl. what CarmaCars collected, what comes off before the owner share, and owner share; same totals per booking and per statement so figures add to payout". The owner, Dec 11: "He meant shareholders".

## What it does
- `app.booking_fee_breakdown` (one row per booking and car) and `app.fee_breakdown_view` (per car and all cars) are the one read. Per booking: every fee charged before tax with its group (rental, extensions, extra km, Protection Plan, young driver, delivery, winter tires, extras, late return, tolls and fines, fuel, cleaning, damage, other), HST, total, paid (`app.booking_paid_cents`), taken from the deposit, still owing, each payment and refund with its reference, and the split: Owner Revenue, what comes off before the owner share (company fees, kickbacks, booking expenses), CarmaCars share, owner share and the amount on the statement (a part when the rental spans two statements).
- Picked by statement, by booking, or by return date (Toronto) with an owner or car. Insurer rentals that do not count for the owner (2480) and owner-use bookings stay out; `p_company` keeps the first kind for the company view (REQ-974). Company and partner cars have no split columns.
- Owner portal statement page and the app's statement screen: a shareholder sees "Every fee, booking by booking" with Download CSV and Download PDF. A regular owner never reaches it (the database refuses: the 1830 privacy rule stays).
- Admin statement page: the same section for any owner (Admin and Finance, door `ops_read` `fee_breakdown`).
- CSV and PDF: `/files/owner_fee_breakdown/<statement>` (PDF, rendered each time, never stored) and `?format=csv`. Access by `app.file_access`: Admin and Finance, or the statement's shareholder once approved. The app opens both through the five-minute file link.

## Tests
supabase/tests/99_r35g_owner_fee_privacy.sql (REQ-973 section: groups, totals against the booking's lines, payments, shareholder and regular split, statement amount, date range, owner, Admin and file access, PDF facts); web/src/features/owner/insights.test.ts (CSV).

## Guides
`owner/fees-payments-and-payouts` (step: Every fee, booking by booking) and `admin/owner-money` (step on the statement page). docs/guides/src/guides/owner.py and admin.py changed; content JSON edited to match (export.py needs the screens folder).

## For admins
- Every fee is shown booking by booking and per car, so the totals add up to the owner payout.

## For owners
- Shareholder owners see every fee on each booking, what comes off before the owner share, and the owner share.
