# REQ-1516: the full simulation, and what it found (Jan 1 2027)

- Every night a made-up person of every portal opens every page type on a local copy, scrolls it, presses every button, link, menu and form, and signs. `.github/workflows/simulate.yml`, `web/tests/simulate/`. It holds no release. New faults go into one GitHub issue that closes itself.
- Found and fixed: the "Speak instead of typing" button stood behind every window and behind the chat, so it could not be pressed there. It now goes into the window of its text box.
- Found and fixed: on a car page the phone number box could not be closed: the gallery slid back past a held photo and opened it again. Two pairs of buttons touched (accident card, the "Rent the ..." block on the car buying pages).
- Found and fixed: the day names and figures under the visitor bars of a staff home page stood on each other on a tablet and a small laptop.

The bar with the next step on a renter's phone no longer lies over the last footer line (Cookie choices).
- Found and fixed: after an Admin opened a preview of another portal ("view as"), the Admin's own pages got a refusal from every call for alerts, messages, calls and live chat until the preview ended. A call that an Admin page makes is the Admin now (`adminThemselves`, view-as-guard.ts); every other portal stays read only. On a phone the red bar lay over the menu; it is one row now and menus open under it.
- Found and fixed: "Check out the car" and "Check in the car" (Next step) did nothing on the Messages, Documents and Extras tabs of a booking: they open the Overview with that panel now.
- Found and fixed: on a computer the calendar of a date field half way down the page hung below the screen: its last weeks, Clear and Done could not be pressed (expenses, insurer rates, events, card payment). It now moves up until all of it shows.
- Found and fixed: between 1024 and 1344 px the bookings list cut off the dates, the total and who pays. Five figures inside a card stood on each other. On a phone the car filter of Fleet tracking was white on white.
- Found and fixed: on a phone the box that ticks every ended trip was not shown (a button does it now), and two pairs of buttons touched (guide chapters, car terms).

## Guides

No guide change: no button or path got another name.

## For renters

- The phone number box in a car's photos closes with one press.

## For staff

- On a small laptop the bookings list shows the dates, the total and who pays.
- The calendar of a date field always shows whole.
- On a booking, "Check in the car" and "Check out the car" work from every tab.
- "Speak instead of typing" works inside pop-up windows too, for example when you report a bug.

## For owners

- "Speak instead of typing" works in the chat and in pop-up windows.

## For admins

- While you preview another portal, your own alerts, messages, calls and menu keep working.
