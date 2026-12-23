# No offer on a car that is still out (REQ-1268, Dec 21)

CC-10023 (a Yukon XL) was marked returned on Dec 15 while the renter still had it. The next request for it got an offer for Jan 1 to 4 and an agent told the new renter the car was free.

- One check now guards every offer, approval, car change, confirmation and booking: a car on rent past its return time, or marked returned with no person having seen it back, takes nothing until a person extends the rental or confirms the return. It names the booking in the refusal. Agents send offers as before and pass the same check.
- A renter's own "I returned it" report no longer completes the trip by itself. It waits for staff Confirm on the existing To do (setting self_return_auto_complete turns the old behaviour back on).
- A booking closed from a message, and a returned booking whose renter then writes or calls as if she still has the car, raise a Fleet To do "Is the car really back?". Marking it done frees the car.
- A rental out for 2 days with no renter signature raises a Fleet To do, once: marked done, it does not come back (7367, Dec 22).
- Migrations 7366, 7367.

## Guides
- No guide change: two new Fleet To do types and a refusal message; no button, menu or page changed

## For admins
- Offers, approvals and bookings on an overdue or unconfirmed-return car are refused with the booking that blocks it
- Fleet To do: "Is the car really back?" and "The car is out and the renter has not signed"

## For staff
- Fleet gets the two new To dos; Sales sees the refusal when an offer is blocked by a car still out
