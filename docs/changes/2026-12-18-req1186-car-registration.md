# REQ-1186: a new car needs its registration (Dec 18)

The owner, Dec 15: "When a new car gets added to the fleet, then it should be required that an admin uploads the registration
for the car, which gets added to our database somewhere and also automatically emailed to the insurance company."

Add a car (Admin and staff, the owner's add-car form) requires the ownership permit (the registration), except for a
partner's car. Filing it: the file is kept on the car (documents, private), a missing plate or VIN is filled from the
permit's filing (toll and ticket matching read the car's plate), and it is emailed from the Blind Spot address to the
insurer's new-car email (Incident cards, the policy form; new column fleet_insurance_policies.new_car_email) with a 7-day
download link. No insurer email set: an Admin To do, and the pending registrations go out when the email is saved.
Cars without a registration: one Fleet To do lists them (registration_needed) and opens Ownership documents, the bulk upload (5144), which now lists those cars on top: drop all the permits at once, each is read for its VIN and plate, filed on its car and sent to the insurer. Publishing is never blocked (owner Dec 18: "No, don't block anything, but maybe just implement like a mass registration upload tool"). Migration 7280.


## Guides
- `admin/fleet-and-listings`

## For admins
- Adding a car now requires the ownership permit (the registration). It is emailed to the insurer automatically; set the insurer's new-car email on Incident cards.

## For staff
- Adding a car now requires the ownership permit. Cars without one are listed on Ownership documents, where you upload all the permits at once.
