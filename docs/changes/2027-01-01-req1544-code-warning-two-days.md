# REQ-1544: a promo code's ending warning keeps the two-day limit

Migration 7984.

- A warning that a code is ending is not sent if another marketing email went to that address in the last 48 hours. It is skipped, not sent late.

## Guides
No guide change: the guide already says no address gets two marketing emails within two days.

## For admins
- A code's ending warning is skipped when another marketing email went out in the last two days.
