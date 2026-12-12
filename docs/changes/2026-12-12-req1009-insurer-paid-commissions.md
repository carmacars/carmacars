# REQ-1009 follow-up: commissions come due when the insurer pays (Dec 12)

Migration 6620. Darren's partner-sourced commissions on four CAA rentals (CC-10140, CC-10141, CC-10661, CC-10665) stayed accruing after CAA paid every invoice.

## What it does
- `app.booking_paid_in_full`: a booking billed to the insurer (bill_to insurer) is paid in full when it has an insurer invoice, every invoice is paid, and no renter statement is open. Other bookings (renter, split) keep the old rule.
- Triggers on `insurer_invoices` (insert, status, paid_cents) run `commission_sync` and `referral_partner_sync`, as a renter payment does.
- Backfill: every insurer-billed booking with an invoice is synced once.

## Tests
supabase/tests/99_r50i_insurance_replacements.sql section 11.

## Guides
None: no screen changes (`admin/insurance-replacements-rates-and-billing` unchanged).
