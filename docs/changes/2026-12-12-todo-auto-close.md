# REQ-1081, REQ-1082, REQ-1083, REQ-1091, REQ-1092: To do's and alerts clean themselves up (Dec 12)

Migrations 6662, 6676, 6677. Abbas: "Alerts don't make sense to just keep growing", "If any old bookings require id check or something then obviously skip that", "A task relating to a callback or a message back of some sort should automatically be marked as handled if the customer is called back or messaged."

## What it does
- Alerts: the page opens on Unread; every alert, seen or not, is under All alerts. An alert on screen is marked seen as before.
- The hourly sweep closes ID, signature, request and schedule To do's of a booking that is over, with the reason.
- A missed call, renter message or chat contact closes when staff called or texted that customer afterwards (not the automatic missed-call text), or replied in the chat.

- Every To do type has an auto-close rule (REQ-1091): a time after which nobody needed it (chat requests and contacts 24 hours, most follow-ups 2 to 14 days, 30 days otherwise), or "a person closes it" with the reason for money, disputes, documents and live rentals. A new type cannot be added without one.
- Every existing car with no onboarding in progress is marked insurer-confirmed (REQ-1092); the insurance To do's close.

## For Admin
- The Alerts page shows only unseen alerts; All alerts has the rest.
- To do's closed by the sweep show their reason.
- The insurance-not-confirmed To do's of existing cars are gone.

## For staff
- Callback and reply-back To do's disappear once you have called, texted or replied.

## Guides
No guide change: no button or path changes (the Alerts page keeps its name and tabs).
