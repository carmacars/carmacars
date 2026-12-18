# REQ-1189: a lower total cuts the fees before the daily rate (Dec 18)

Abbas, Dec 15: "the daily rates are just dropping too low where the owners are unhappy ... the first priority should be
that the short notice fee goes down ... then young driver fee ... then protection plan, and then it's daily rate."

Before: typing the Total the renter pays took the whole cut from the rental charge; the fees stayed.
Now: one rule (discountOrder in web/src/features/sales/taxIncluded.ts) cuts in his order: the short notice fee (a typed
price drops it, 0360), then the young driver fees, then the Protection Plan, then the rental charge. Send an offer, the
Admin review of a request or an offer out, the app's offer form and the assistant all use it. A line under the total
says what was cut. Staff whom Program settings do not let change fees: only the short notice fee, then the rental. The
owner's minimum daily rate still holds (price limit line, Admin override, 1205).


## Guides
- `admin/partners-company-cars-and-rentals-added-by-hand`
- `va/customer-service`

## For admins
- Typing a lower total on an offer now cuts the short notice fee, then the young driver fee, then the Protection Plan, and only then the daily rate. The line under the total says what was cut.

## For staff
- Typing a lower total on an offer cuts the fees before the daily rate, so owners' rates hold. The line under the total says what was cut.
