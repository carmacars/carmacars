# REQ-571: an offer with delivery removed shows our address (migration 7010, Dec 13)

The owner, Dec 3: "on the offer it still showed the delivery address instead of our address".

- Cause: when a leg changed to Our location, the database kept the old delivery address as the place, so the offer page, the app, the offer email and the staff previews printed it.
- 7010: a leg at Our location keeps no address of its own; every reader shows the CarmaCars address. Open requests, offers and bookings that still carried an old delivery address are cleared once, with a line on each booking's history.
- The staff previews (Send an offer, and the offer review on the booking) show "Our location" with the CarmaCars address, the same words as the renter's offer page.
- REQ-470 (test only): the book it now test now also shows the booking is not confirmed before the renter signs and pays, and that staff's ask books nothing until an Admin approves.

## Guides
No guide change: no button, page or menu changed; Our location now shows our address everywhere.


## For staff
- Remove delivery on an offer and the offer shows our address, not the customer's.

## For renters
- An offer without delivery shows the CarmaCars pickup address.
