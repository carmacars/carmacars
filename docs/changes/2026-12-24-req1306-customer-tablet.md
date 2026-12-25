# REQ-1306: the customer tablet works like the website and the app

A customer in the shop picks a car and sends a request on a staff tablet, with the website's own car list and request form (so every change made to them since Dec 3 is there). The tablet opens on a welcome screen, clears after sending, after Start again and after two quiet minutes, waits by itself for a lost connection and never sends twice. Starting it signs the staff member out on that device, so the customer cannot reach anything of theirs. The In person page now lists the tablet's requests at once, with the next step of each, and the ones a customer started and did not send. The CarmaCars app has the same mode. Migration 7457.

## Guides
`admin/requests-offers-and-bookings`, `va/customer-service`: a new part, "Customers in the shop: the customer tablet" (published by the integrator's migration).

## For staff
- Customer tablet: press Start customer tablet on In person or Send an offer, hand the tablet over, and the customer sends the request by themselves. It works in the app too.
- In person shows each request from the tablet at once, with the next step beside it: Make the offer, Sign on this device, Take the payment.

## For admins
- Requests and offers has a new tab, In person: what customers sent from the shop's tablet in the last 24 hours, and what they started and did not send.
