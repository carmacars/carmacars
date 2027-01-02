# REQ-1527: Ontario licences checked with the province through Verifik

Every driver of a confirmed or accepted booking is checked once, from 48 hours before the pickup: is the Ontario licence valid. The site sends Verifik the licence number and nothing else. Test bookings are left out, and a refused licence that the renter sends again is asked about again.

It is off until the key is saved (GitHub secret VERIFIK_TOKEN). Until Verifik's refusals were compared with Ontario's own page, a refusal holds nothing: Fleet gets a To do and a person looks the licence up. It closes by itself when a later answer is valid or the booking ends. No key, no credits or no answer never stops a booking or a pickup. The privacy policy names Verifik.

## Guides
- `field/my-jobs`, `va/customer-service`, `admin/requests-offers-and-bookings`: what "Valid with the province" means and what to do when it says Flag.

## For staff
- A licence can now show "Valid with the province". Flag means the province refuses it: this driver does not take the car.
