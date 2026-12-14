# Bookings and offers, part A: a charge added tells the renter, no offer for a past pickup, pay later works unpaid (REQ-100, REQ-253, REQ-289)

- REQ-100 (migration 7000): a fee added to a booking that is confirmed or on the road (Change or add a fee, or the connector's change_booking_fees) now emails the renter what was added and the balance to pay, with a link to the booking and its Pay button (renter_charge_added). Before, the renter heard nothing until after the return.
- REQ-253 (7001): the database refuses to send an offer for a request whose pickup time has passed, as the offer screens already did. An Admin's override still sends it. An offer already out is not touched.
- REQ-289 (7002): Confirm pay later and Start the rental, pay later now confirm a card booking with nothing paid yet. Before, the booking check asked for a card payment and refused it.
- REQ-007, REQ-190, REQ-347: tests for Send the offer, the Today board's open steps, and the Before tax and After tax switch.

## Guides
No guide change: no button, page or menu changed. The renter gets a new email when a fee is added, and an offer past its pickup time is refused.


## For staff
- A fee you add to a confirmed booking now emails the renter the amount to pay and a Pay link
- An offer cannot be sent once its pickup time has passed: change the pickup first

## For admins
- Confirm pay later works on a booking with nothing paid yet

## For renters
- When a charge is added to your booking, you get an email with the amount and a Pay button
