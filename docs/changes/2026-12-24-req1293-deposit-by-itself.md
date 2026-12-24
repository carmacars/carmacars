# REQ-1293: the deposit hold on the saved card is placed by itself

The hold on the pickup day was tried once. After a refusal the site now tries the saved card again by itself until the pickup: every 3 hours, then every 30 minutes from an hour before, 5 tries in all.

The deposit page now shows the card already saved and places the hold in one tap, on the renter's phone or on the phone handed to them at the car. "Save a card" on the Money tab is gone: it opened a card form that could not work, and a card is saved by itself when the renter pays.

## Guides
`field/a-handover` and `admin/requests-offers-and-bookings` (published by 7435).

## For renter
- Your deposit hold goes on your saved card in one tap. No need to type it again.
## For staff
- Field: at the check-in the renter presses one button to hold the deposit on their saved card.
- Finance: a refused deposit hold is tried again by itself until the pickup.
## For admin
- Deposit holds on the saved card are tried again by themselves until the pickup.
