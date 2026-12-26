# REQ-1189: a lower total cuts the fees before the daily rate (Dec 18)

The owner, Dec 15: "the daily rates are just dropping too low where the owners are unhappy ... the first priority should be
that the short notice fee goes down ... then young driver fee ... then protection plan, and then it's daily rate."

Before: typing the Total the renter pays took the whole cut from the rental charge; the fees stayed.
Now: one rule (discountOrder in web/src/features/sales/taxIncluded.ts) cuts in his order: the short notice fee (a typed
price drops it, 0360), then the young driver fees, then the Protection Plan, then the rental charge. Send an offer, the
Admin review of a request or an offer out, the app's offer form and the assistant all use it. A line under the total
says what was cut. Staff whom Program settings do not let change fees: only the short notice fee, then the rental. The
owner's minimum daily rate still holds (price limit line, Admin override, 1205).

The fee editor (his "the real solution"): under The price, Fees is one table, every fee in the order a lower price cuts
it (young driver, Protection Plan, then delivery, collection and add-ons), each with its amount now, Automatic or Set by
hand, and its box already open: no Change button, and the Protection Plan price moved here from the coverage step. One
rule (feeTableRows in web/src/features/offers/model.ts) orders the table on the website and in the app. Migration 7282
publishes the guide.


## Guides
- `admin/requests-offers-and-bookings`
- `admin/partners-company-cars-and-rentals-added-by-hand`
- `va/customer-service`

## For admins
- Typing a lower total on an offer now cuts the short notice fee, then the young driver fee, then the Protection Plan, and only then the daily rate. The line under the total says what was cut.
- Fees on an offer are one table: type a new amount in a fee's box, Reset to automatic to undo it. The Protection Plan price is in the same table.

## For staff
- Typing a lower total on an offer cuts the fees before the daily rate, so owners' rates hold. The line under the total says what was cut.
- Fees on an offer are one table with each box open; the Protection Plan price is in it too.
