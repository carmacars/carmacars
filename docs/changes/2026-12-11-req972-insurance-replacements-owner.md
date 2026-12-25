# REQ-972: insurance replacements out of owner bookings, warning before owners are told (Dec 11)

The co-owner's doc edits 10 and 23. The database already hid the amount, number, place and insurer of such a booking from the owner (2480, owner_view unavailable). The owner portal still listed it as a row marked Unavailable, and counted it.

## What it does
- Owner Bookings, Upcoming and Past lists and their counts leave it out (web and the native app share this).
- The calendar timeline keeps a neutral Unavailable block: no renter, insurer or claim details.
- Admin > booking > What the owner sees: Show to the owner on an insurance replacement asks "This is an insurance replacement. Are you sure the owner should be told?" first.

## Limits
- No migration. The log of owner notices already sent is not added: the owner gets no notices for these bookings (5120).

## Tests
web/src/features/owner/bookings.test.ts (lists leave an unavailable booking out).

## Guides
No guide change: no screen name, button or path changed (one confirm line added).
