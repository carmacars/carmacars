# A renter who changed cars during an insurance replacement (REQ-1279)

A renter drove one car of the fleet until Dec 15 and another from Dec 15, while the insurer is billed for the vehicle it
authorized. The site could only record one car since pickup, or a swap happening now.

- Change the car driven has a From day: the rental keeps its first car until then and has the second from then.
- Each car's owner is credited for their own days, on the booking, their statement and toll matching.
- The vehicle authorized, the rate and the invoice never move with it.
- Without a day it is one car since pickup. After a change, choosing the car before it takes back that last recorded change;
  a real swap is never removed.
- A rental of the second car that ended before the change no longer counts as an overlap.

## Guides
- `admin/insurance-replacements-rates-and-billing` (published by 7398)

## For admins
- Insurance replacements: when a renter changed cars part way, set the day in Change the car driven; each owner is paid for their own days and the insurer's invoice stays.

## For staff
- Insurance replacements: when a renter changed cars part way, set the day in Change the car driven.
