# REQ-1442: an insurance replacement shows no price and no discount

- Booking form (website and app): once "Insurance replacement: I had an accident" is picked, the non-refundable choice, the booking type row, the promo code box, the discount game, Book instantly, and every amount (car rates, delivery and airport fees, young driver and additional driver wording, add-on prices, other cars' prices) are gone.
- The request is always sent as a standard booking with no promo code, whatever the screen sent (web/src/server/actions/booking.ts).
- The "request sent" page and the app's trip page say the insurer sets the rate, not that a price estimate may change.
- Test: web/src/features/booking/nonref.test.ts.

## Guides
No guide change: no button or step changed.

## For renters
- Renting because of an accident? The booking form no longer shows prices or discounts: your insurer pays for the rental.
