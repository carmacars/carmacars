# e-Transfers match by the sender's name and the amount owed (REQ-1111)

An e-Transfer with no booking number in its message and no open e-Transfer request used to raise "Match e-Transfer". Now it is matched when the sender's name is the renter's or a driver's (case and accents ignored, a middle name more or less is fine) and the amount is what the booking owes by e-Transfer (the rental, the deposit or both). Finance confirms it in one tap as before. When two bookings of that name owe that amount, it stays unmatched and says so.

## For Finance
- Fewer "Match e-Transfer" To dos: a payment from the renter of the exact amount owed goes straight to Check e-Transfer

## Guides

No guide change: Finance confirms in the same place.
