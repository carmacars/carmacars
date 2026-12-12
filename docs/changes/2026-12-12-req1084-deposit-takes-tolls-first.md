# REQ-1084: known tolls and tickets come off a deposit before it is returned (Dec 12)

Migration 6665. Abbas: "you should automatically be removing tickets and tools from deposits before you return the deposit" and "Don't forget there are admin fees and stuff on tickets and tools."

## What it does
- `app.deposit_known_tolls`: every toll or ticket matched to the renter and not charged yet, each a line with the amount, the admin fee (the booking's fee terms, once per toll invoice or ticket) and the fee's HST.
- Settle the deposit (every release): first charges the ones that can be charged, each its own line on the invoice paid from the deposit; one still in dispute (REQ-1040) or with no notice document is held back for what it costs, each notice named in the reason. A known toll no longer keeps the whole deposit.
- The Money tab's suggested hold-back counts them; the release reminder names the amount left after them.
- Connector: prepare_money_action deposit_release refuses more than the deposit left after them, and its To do lists each one. Money out stays an Admin To do.

## Tests
supabase/tests/99_r50h2_tolls_407.sql (REQ-1084 lines).

## For staff
- Finance: settling a deposit takes the renter's known tolls and tickets, with the admin fee, off first; one in dispute is held back, not charged

## For admins
- Deposits: known tolls and tickets, with the admin fee, come off before a deposit is returned; one in dispute is held back, not the whole deposit

## Guides
`admin/requests-offers-and-bookings`, `va/finance` (migration 6665 publishes them).
