# REQ-1064: correct or put back an e-Transfer notice set aside (Dec 12)

Migration 6615. Two notices were set aside with the wrong reason and nothing could change them.

## What it does
- `app.etransfer_receipt_decide`: on a notice set aside, `ignore` again changes the reason, `match` ties it to a booking, and the new `reopen` (reason required) puts it back on the list with a new Match To do. Every step is in the audit log.
- Finance > Unmatched, Set aside: a list of e-Transfer notices set aside, each with Change the reason and Put back.
- Connector: etransfer_receipt_match takes decision reopen; its preview says what happens.

## Tests
supabase/tests/99_h57e_money.sql (REQ-1064 lines).

## For staff
- Finance: an e-Transfer notice set aside by mistake can get the right reason or go back on the list (Unmatched, Set aside)

## For admins
- Finance: an e-Transfer notice set aside by mistake can get the right reason or go back on the list (Unmatched, Set aside)

## Guides
`va` Finance chapter (migration 6615 publishes it).
