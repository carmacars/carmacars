# REQ-1447, REQ-1231: a ticket or toll check counts only for what it could show

- Each read of the 407 account names the plates the account listed. A car that is not on the account is held: before, it passed on the date alone.
- A city search counts when it was done five business days after the return or later. A search on the return day no longer counts, and a city nobody has looked up yet no longer clears by waiting.
- The Admin connector shows, for each rental of the last 120 days, what was checked, up to which day, and what is open (ticket_sweep, view coverage).

## Guides
No guide change: no screen changed, only what counts as checked before a deposit goes back.

## For admin
- Deposits: a car that is not on our 407 account is now held, and the deposit says so.
- Ticket searches count from five business days after the return.
