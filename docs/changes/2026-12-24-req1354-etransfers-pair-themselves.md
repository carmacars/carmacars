# REQ-1354: every e-Transfer goes to its booking by itself

When Interac's email says money was deposited, the site checks that the email is really Interac's, finds the booking and records the payment within minutes, split between the rental and the deposit. It uses the booking number, the name, the amount owed, the amount in the renter's texts and a screenshot sent around then. Two e-Transfers are two payments. The same e-Transfer is never recorded twice, by the site or by hand. When the booking is not certain, one To do comes after 10 minutes with the best guess. A recorded e-Transfer with no bank email a day later gets one Admin To do. Migrations 7548 to 7550.

## Guides
`admin/requests-offers-and-bookings` (payments by part) and `va/finance` (a payment received another way) say that e-Transfers record themselves.

## For admins
- e-Transfers now go to their booking by themselves, within minutes
- The same e-Transfer can no longer be recorded twice
- When the booking is not certain, one To do names the best guess

## For staff
- e-Transfers record themselves: record one by hand only when its To do asks
