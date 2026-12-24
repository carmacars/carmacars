# REQ-1298: money pages tested, right totals, one-tap invoices

Every money page for Admin and Finance was tested with real entries. The Finance overview now counts the money and the HST of invoices to anyone, and no longer counts a staff or partner transfer twice in the twelve months. Our claims opens again (it failed once a claim existed). New invoice sits at the top of a booking and a car and on a claim, with who it is for filled in. In every pop-up on a computer, Report a bug no longer covers the button you need to press. Migration 7448.

## Guides
Changed in the Admin guide: Invoices to anyone (New invoice from a booking, a car or a claim; void the payment before the invoice) and Record a payment (Not a renter's payment, then Set aside).

## For staff
- Finance: New invoice at the top of a booking or a car opens the form with the renter and the car filled in
- Finance: Owner money, the Open and Partly paid filters and the Open count work; statement and invoice numbers open the PDF
- Finance: Unmatched payments shows Match first; Set aside is under Not a renter's payment, and on a phone each payment reads normally (its text was one letter wide)
- Our claims opens again, and each invoice of a claim is a link
- Reading a toll file names a row whose date could not be read, instead of dropping it
- Lists on a phone no longer show a label with nothing after it

## For admins
- Finance overview: Other invoices is its own figure, their HST is in what is owed, and free cash leaves out payouts waiting for staff and partners
- An invoice with a payment recorded on it is not voided until that payment is voided
- An invoice that could not be sent stays open with the reason; pressing again does not make a second one
- This run: owners with nothing this month are folded under the list
- Staff commissions: Approve and Reverse are no longer cut off
