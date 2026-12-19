# REQ-1108 and REQ-1063: auto check-out restored, overdue e-Transfers raised again (Dec 19)

Migrations 7310 and 7311 (missed-requests sweep, REQ-1223).

## What it does
- REQ-1108 (7310): the Dec 12 auto check-out (6705) never reached the live site: it left with the reverted train4z11 merge on Dec 14. It is back. Every hour the To do sweep looks at rentals still on rent 24 hours after their return time (not owner bookings, insurer rentals, bookings off the calendar, placeholders or bookings with an open claim). If a later rental of the same car was picked up, the return is recorded silently with the note "auto-completed: next rental on this car started". Otherwise Admin gets one To do, "Check out CC-x", which closes when the booking is no longer on rent.
- REQ-1063 (7311): an e-Transfer still unmatched 3 days after its Overdue e-Transfer To do, with no open To do naming its ER number, gets a fresh Overdue e-Transfer To do (at most once every 3 days). Before, a closed To do meant the money was never looked at again. No money moves.

## For Admin
- A "Check out CC-x" To do for rentals nobody checked out; rentals whose car went out again complete by themselves so the owner's statement can include them.
- An unmatched e-Transfer comes back as an Overdue e-Transfer To do if its To do was closed without a decision.

## For Finance
- Unmatched e-Transfers no longer drop off the list when a To do is closed by mistake.

## Guides
No guide change: no button or path changes.
