# REQ-815 to REQ-818: four booking screens made short (Dec 6)

No migration. The owner: staff find switching protection confusing, the Admin To do too long, the booking Overview too long and repetitive, and sending back an offer to a request still hard.

## REQ-815 Change protection
One dialog. The three options (OPCF 27, credit card coverage, Protection Plan) side by side at 1440 and one under the other at 375, each with its price change in large type, the new total, what the renter provides and why an option is not available. Picking one shows only its fields, the reason and one button named for the switch ("Switch to Protection Plan"). The prices come from the same database read as before (protection_options); the price fix is the separate thread on Change coverage.

## REQ-816 Admin To do
The lines sit in areas (Bookings and renters, Live chats, Money, Cars and owners, Staff, Website and checks), each a folding section with its count on the heading. Chips filter by urgency (All, Now, Today, When you can) with counts. The most urgent area and the one with booking requests start open. The old "first eight, then N more, less urgent" is gone: on the live list every line was Now or Today, so "less urgent" hid urgent work. Usage, data checks and site health are one folded section that opens when a site check fails.

## REQ-817 Booking Overview
The summary at the top shows for every role (it was Admin only): dates and places, car, renter, days, the total where the viewer sees money, and bill to. The Trip card no longer repeats them and drops "Ready for handover" (the "From sale to pickup" tracker has it); it is now "Renter and sale". Folded: price lines, Edit the booking with its versions, Renter details (open when a duplicate renter waits), Billing schedule (open while weekly billing or check-in visits are on), the request and its offers, the secondary contact. Open tasks show only when there are some. Staff no longer get the trip cards a second time under the review while an offer is arranged. The summary styles moved from admin-ui.css to features/admin/booking-summary.css, so the staff portals draw it too.

## REQ-818 Answer a request
A request opens with three short steps, the offer already filled in from the request and the rate sheet, and the change form folded under "Change the car, dates, price or extras (only if needed)". It opens by itself for an offer that is out, an old version loaded back, or a change in progress. Above Send, one line says what the renter gets (car, dates, total, car free). Sending with no change is one tap (plus the sourced choice for staff).

## Guides

- `admin/getting-around-admin`: To do areas, the urgency chips, the folded health section.
- `admin/requests-offers-and-bookings`: answering a request in three steps, the Overview summary and folded sections, Change protection.
- `va/customer-service`: answering a request, Edit the booking and its versions in a folded section.
