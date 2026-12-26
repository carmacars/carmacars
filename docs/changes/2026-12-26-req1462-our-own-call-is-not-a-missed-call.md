# A call we made is never a missed call (REQ-1462)

- A renter we called and who did not pick up could get "Sorry we missed your call". Quo's transcript of a call does not say who called, and we read that as them calling us. Fixed on the website and in the database (7859).
- No automatic missed-call text to somebody we texted or called in the last hour.
- The missed-call texts are shorter and have no booking number.

## Guides
No guide change: no screen or step changes.

## For Admin
- Calls you make no longer send the customer a "Sorry we missed your call" text, and they show as calls you made.

## For staff
- Calls you make no longer send the customer a "Sorry we missed your call" text, and they show as calls you made.
