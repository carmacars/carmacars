# REQ-1460: a car is unavailable only once the payment comes in

- An offer out, and now also an accepted booking with no money in, takes nothing: the car stays available on the site, the calendars and the linked calendars. The first to pay gets it.
- Accepting an offer no longer withdraws the other offers on the car. When one renter pays, the others are told and a To do says to offer them another car.

## For admin
- A car with an accepted, unpaid booking now shows as free. It says "Accepted, payment due" and the time it lapses.
- Offer the car to anyone else until the money is in.

## For staff
- "Accepted, payment due" means the renter does not have the car yet. Get the payment to secure it for them.

## For renter
- The car is yours once your payment is in. First to pay gets it.

## Guides
- `admin/requests-offers-and-bookings` and `admin/calendars`: accepting does not take the car, only the payment does.
- `renter/your-offer`: the car is yours once your payment is in.
- `va/customer-service`, `va/sales` and `va/shared-tools`: an accepted, unpaid booking leaves the car available.
