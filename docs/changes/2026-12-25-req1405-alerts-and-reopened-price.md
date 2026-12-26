# REQ-1405: the errors and false alarms the alerts showed

- An expired offer reopened with new dates is priced again for those dates. Before, it kept the rental charge of the old dates.
- "Coverage proof missing" is no longer raised for a renter with the Protection Plan or a car with insurance included.
- A page closed while it loads on an iPhone no longer counts as a crash.
- An alert left open after the site went back to an older build closes once a newer build has run for an hour.
- The To do about marketing emails that do not send shows today's list, not the list of the day it was made.
- To dos with nothing left to do close by themselves, with the reason: a detail for a car that went out again, a renter waiting who has the car, a safety certificate already covered by its renewal To do, a settled extension request, a late pickup of a finished rental with nothing owed, an example car asked for dates that are over, and an unfinished request that was sent after all.
- The Check-in page lists a car that came back although nobody recorded its pickup (BR-506). One button records the pickup at the booked time and opens the check-out.
- A car page asks for the price once more when the first answer is lost. Before, one dropped answer left "We could not price these dates" on the screen.
- Email campaigns opens again. It timed out because counting who may get a campaign read every booking once for each contact. Its results table read every email hundreds of times and reads them once now.

## Guides
- `field/a-return`: the new button on the Check-in page.

## For staff
- When you reopen an expired offer with new dates, the price now follows the new dates. A price you typed stays only when the number of days is the same. The offer goes out at once, so check its price on the booking.
- Finished and duplicate To dos now close by themselves within the hour. Anything about money, a claim or a car that is not back stays until you close it.
- A car that is back shows on Check-in even when its pickup was never recorded. Press "It is back: start the check-out".

## For admins
- Fewer false alarms: coverage proof To do's for renters with the Protection Plan close by themselves.
- Email campaigns opens again: it no longer times out while it counts who may get a campaign.
