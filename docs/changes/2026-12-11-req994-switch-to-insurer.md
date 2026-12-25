# REQ-994: switch a request or an offer to an insurance replacement (Dec 11)

Migration 6464. The owner: "Make sure there is a way to switch a regular request and offer into an insurance replacement."

## What it does
- A request, an offer or an unpaid offer (not an Owner Booking, no payment taken) shows More actions > Switch to insurance replacement for Admins, Finance and customer service (`can.insurerClaim`, the same people `app.insurer_assert` allows). The website and the app (the app renders the same page and mirrors the Add form).
- It opens Insurance replacements > Add with `?from=<booking number>`: `insurer_switch_source` (ops_read) fills the renter, car and dates, and any claim already on the booking. The person picks the insurer and types the claim and the billing, then Switch and add the rental.
- `app.insurer_rental_create` takes `from_booking`: in one transaction it closes the old booking (`close_offer` to declined, booking event `switched_to_insurer`, which no renter notice listens to), then adds the rental exactly as Add does (agreement to the renter, Finance and Admins told, nothing to the insurer). Fields left out come from the old booking, so the connector and the app may send only the insurer and the claim. Both bookings' histories name each other.
- Refused: a paid booking ("move or refund it first"), a closed or confirmed booking, Owner Bookings, Fleet and Sales staff.

## Tests
supabase/tests/99_r50i_insurance_replacements.sql section 10 (request, offer with changed dates, paid refused, no renter notice, Fleet refused).

## Guides
Chapters `admin/requests-offers-and-bookings` and `va/customer-service`: docs/guides/src/guides/admin.py (task Switch a request or an offer to an insurance replacement) and va.py (tip Insurer paying). Run `python3 export.py va admin` where the screens folder exists.
