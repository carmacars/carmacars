# REQ-1068, REQ-1069: seen alerts leave the main list; callback and old-booking To do's close by themselves (Dec 12)

Migration 6650. Abbas: "Alerts don't make sense to just keep growing", "If any old bookings require id check or something then obviously skip that", "A task relating to a callback or a message back of some sort should automatically be marked as handled if the customer is called back or messaged."

## What it does
- Alerts: the page opens on Unread; every alert, seen or not, is under All alerts. An alert on screen is marked seen as before.
- The hourly sweep closes ID, signature, request and schedule To do's of a booking that is over, with the reason.
- A missed call, renter message or chat contact closes when staff called or texted that customer afterwards (not the automatic missed-call text), or replied in the chat.

## For Admin
- The Alerts page shows only unseen alerts; All alerts has the rest.
- To do's closed by the sweep show their reason.

## For staff
- Callback and reply-back To do's disappear once you have called, texted or replied.

## Guides
No guide change: no button or path changes (the Alerts page keeps its name and tabs).
