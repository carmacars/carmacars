# Every returned rental is on the ticket check (REQ-1231, REQ-1447)

The Monday, Wednesday and Friday ticket check listed only rentals with a deposit review. A rental with no deposit, a waived one, or a deposit paid after the return has none: 20 returned rentals, 3 of them with a deposit held, were never searched, and one review had no plate. Migration 7877 makes the check read the rentals themselves. A rental stays on the list until every city that can be searched was searched five business days after the return or later.

Nothing is paid, charged or released by this change.

## Guides
No guide change: the same page, a longer list.

## For admin
- Ticket checks: every returned rental is now searched, also the ones without a deposit.

## For finance
- Deposit reviews, This sweep: rentals without a deposit are on the list too, marked "no deposit review".
