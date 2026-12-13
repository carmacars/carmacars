# A paid booking never reads as unpaid (REQ-1140)

A booking's lines were marked paid only when a payment was recorded on the Money tab. A booking paid another way (a card payment, a pay link, an e-Transfer Finance confirmed) kept its young driver and Protection Plan lines "unpaid", and a renter who had paid in full was sent a bill. Now every payment marks the lines once nothing is owed, the bookings left that way are fixed, and what is owed comes from one figure: the Money tab's Rental due, the renter's balance and the Admin connector all show the same amount. The connector also cancels an Airwallex pay link by its id or by the booking.

## For Admin
- A booking paid in full shows every line paid, however the money came in
- The Admin connector shows what is still owed on a booking, the same figure as the Money tab, and cancels a pay link by its booking

## Guides

No guide change.
