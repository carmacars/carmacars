# REQ-1121: a total typed on the offer form is worked out at once, or says why (Dec 12)

Hotfix. No migration.

## What it does
- The rental charge is worked out from the total with plain arithmetic in one step (then single cents), no model and no
  waiting loop.
- A total below the other lines (Protection Plan, fees) says so at once and names them. A price limit names the nearest
  total. Neither can be sent: before this, Send would have sent the old price.
- The total box follows Amounts I type: "Total before tax" when Before tax is chosen, "Total the renter pays (after tax)"
  when After tax is chosen.
- Same on Review and send the offer, the new offer form and Add a rental.

## For Admin
- Type a total on an offer and the rental charge is worked out at once; if the other lines already come to more, the note says which.

## For Customer service
- Type a total on an offer and the rental charge is worked out at once; if the other lines already come to more, the note says which.

## For Sales
- Type a total on an offer and the rental charge is worked out at once; if the other lines already come to more, the note says which.

## Guides
No guide change: the same box, the label now says before or after tax.
