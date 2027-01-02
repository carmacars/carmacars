# REQ-1513: no instant booking on a partner's car or a sample car

The owner, Dec 31: "We shouldn't allow instant booking on partner cars or sample cars." A switch on each owner decided it before, and a new partner started with it on. Now the car decides it, in the database: a partner's car and a sample car are booked by request only, also one added tomorrow. The site sends no offer on such a car by itself. A person or an agent still can. Our own cars keep instant booking. No booking was changed or cancelled.

The car page names instant booking only on a car that has it, and our own cars show "Book instantly" there again (the page never got that answer from the database). The owner page in Admin shows "Instant booking: never (by request only)" for an owner with only partner or sample cars. The daily data health check has a new line, "Instant bookings on partner or sample cars".

## Guides
No guide change: no guide names the switch on the owner page, and the booking steps for a renter are the same.

## For Admin
- Partner cars and sample cars can no longer be booked instantly, and the site no longer sends an offer on them by itself. Every new one is covered without a setting.
- Data health has a new line: Instant bookings on partner or sample cars.

## For Sales
- A request for a partner car always waits for you or the Sales agent: check that the car is there, then send the offer.
