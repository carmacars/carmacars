# e-Transfers unmatched for 3 days (REQ-1063)

An hourly job looks again at every e-Transfer that is still on no booking after 3 days. When the sender's full name is one renter's and that renter has exactly one booking owed that amount, it matches the e-Transfer to that booking, and Finance still confirms it before anything is recorded. All others stay unmatched, and the Admins get one Overdue e-Transfer To do that also names a bank reference already recorded on a payment, so no payment is placed twice.

## Guides

No guide change: no screen, button or path changed; the Overdue e-Transfer To do is handled with the steps of the existing Match e-Transfer To do.

## For admins
- An e-Transfer that waits more than 3 days with no booking now raises an Overdue e-Transfer To do for the Admins, once
- When the sender's name and the amount owed point to one booking, the e-Transfer is matched to it by itself and waits for Finance's one tap
