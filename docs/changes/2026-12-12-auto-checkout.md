# REQ-1108: rentals nobody checked out complete by themselves (Dec 12)

Migration 6705. Abbas: "a bunch of bookings that weren't checked out ... so that it marks the bookings as complete, and payment can be issued to owners."

## What it does
- Every hour the To do sweep looks at rentals still on rent 24 hours after their return time (not owner bookings, insurer rentals, bookings off the calendar, or bookings with an open claim).
- If a later rental of the same car has been picked up, the return is recorded silently at the return time or that pickup, whichever is earlier, with the note "auto-completed: next rental on this car started". No email, text or notice goes out.
- Otherwise Admin gets one To do, "Check out CC-x", which closes when the booking is returned.

## For Admin
- A new "Check out CC-x" To do for rentals nobody checked out; rentals with a next rental on the car complete by themselves so the owner's statement can include them.

## For Fleet
- Fewer stuck rentals: when the car went out again, the earlier rental is closed for you.

## Guides
No guide change: no button or path changes.
