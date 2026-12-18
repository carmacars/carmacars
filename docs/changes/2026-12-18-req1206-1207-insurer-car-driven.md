# Insurance replacements: the car driven vs the vehicle the insurer authorized, and the invoice edits (REQ-1206, REQ-1207)

The owner (Dec 16): an insurer authorizes an Audi Q7 while the renter drives a Mitsubishi Outlander (CC-10858). The
Outlander's owner must be paid, and staff could not change the authorization or the invoice without changing the car.

- A rental keeps the vehicle the insurer authorized (a name, or a class) apart from the car driven. The invoice,
  estimate, PDF and insurer emails name the authorized vehicle; the car driven holds the calendar and its owner's
  payout and statement follow it.
- Change the car driven (on the rental's Car card) moves the rental to a fleet car, with its calendar block and open
  field jobs. A clashing offer or request becomes a CS To do; nothing else is moved or withdrawn.
- A change of the authorized vehicle or class adds an authorization line. The rate sheet uses the authorized class.
- Invoice lines are plain ("Replacement rental") with the days and rate in their own columns. One Days field sets
  every per-day line. Add a fee lists every fee type (it replaces Add the winter tire fee).
- The insurer's claims phone and each adjuster's phone, extension and email are saved and filled in when picked.
- Each rental records at fault or not, repair or write-off, and the policy's rental budget (warned when the billing
  passes it).
- Admin > Insurers shows every past authorization by class and vehicle, beside Billing by adjuster.
- The list and the rental show the adjuster's email and the emails with the adjuster, with a link to the booking.

## Guides
- `admin/insurance-replacements-rates-and-billing` and `va/finance` (published by 7263)

## For Admin
- Insurance replacements: change the car driven without changing what the insurer authorized; the owner of the car driven is paid.
- Insurer invoices: plain lines, one Days field for every line, and Add a fee for any fee.
- Insurer claims: saved claims phone and adjusters fill in by themselves; fault, repair or write-off and the rental budget are on the rental.
- Admin > Insurers: past authorizations by class and vehicle.

## For staff
- Insurance replacements show the adjuster's email, the emails with them, and a link to the booking.
