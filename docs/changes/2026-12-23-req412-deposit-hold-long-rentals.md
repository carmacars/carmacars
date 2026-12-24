# REQ-412, REQ-1048: the deposit hold is taken for rentals over 7 days

The automatic pickup-day hold, the deposit link and the hold link staff make skipped every rental over 7 days: an old limit from when long rentals were charged a deposit. Since 0541 every card deposit is a hold that is renewed before it lapses. Migration 7418 removes the limit. On deploy, a confirmed booking over 7 days whose pickup is that day gets its hold in the next job run.

## Guides
No guide change: no screen, button or menu path changed.

## For staff
- The deposit hold on pickup day now runs for rentals of any length. The booking's Money tab shows it.
## For admin
- Rentals over 7 days now get their deposit hold on pickup day, or the deposit link when the card is refused.
