# REQ-1527: licences checked where they were issued, through Verifik

Every driver of a confirmed or accepted booking is checked once, from 48 hours before the pickup: is the licence valid where it was issued. Ontario and Florida can be checked today. A licence from anywhere else says "Not checked with the province", holds nothing and gets the normal review. The site sends Verifik the licence number and nothing else. Test bookings are left out, and a refused licence that the renter sends again is asked about again.

It is off until the key is saved (GitHub secret VERIFIK_TOKEN). Until Verifik's refusals were compared with Ontario's own page, a refusal holds nothing: Fleet gets a To do and a person looks the licence up. It closes by itself when a later answer is valid or the booking ends. No key, no credits or no answer never stops a booking or a pickup. The privacy policy names Verifik.

## Guides
- `field/my-jobs`, `va/customer-service`, `admin/requests-offers-and-bookings`: what "Valid with the province" means and what to do when it says Flag.

## For staff
- A licence can now show "Valid with the province". Flag means the province refuses it: this driver does not take the car.
- "Not checked with the province" is not a flag: there is no answer yet, or no check for that place. Review the licence as usual.
