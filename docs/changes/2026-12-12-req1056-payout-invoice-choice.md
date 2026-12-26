# REQ-1023 part 2 and REQ-1056: owners combine invoices; invoices off the payout or paid first (Dec 12)

Migrations 6541 and 6613. The owner, Dec 12 03:57Z: "The owner should be able to combine their invoices too, not just the admin." 04:49Z: "Give each owner that has (invoices to pay and also has income for us to pay them) the option to receive the payout with the invoices subtracted or to pay the invoices (either combined or individually) and then receive the payout".

## What it does
- 6541: an owner combines their open invoices into one (Money > Invoices, web and app), issued at once, no email, and can split one they made. Admin connector tools for combined invoices.
- 6613: owners.payout_invoice_choice, deduct (default) or pay_first. Pay first: the statement leaves the open invoices off (their deduct-from date is moved past the payout only while the statement is built) and the payout cannot be approved while any invoice billed by the payout date is open. Changing the choice rebuilds draft statements; deduct releases a waiting payout. Invoices already taken off an approved statement are never asked of the owner.

## Tests
supabase/tests/99_r48rw_owner_money.sql sections J and K.

## For owners
- You can combine your open invoices into one on Money, Invoices, and split them again.
- When you owe invoices and a payout is coming, choose: take them off your payout, or pay them first and get your full payout.

## For admins
- An owner's Invoices tab shows their payout choice. Deduct from the payout instead releases a payout waiting on the owner.

## Guides
`owner/fees-payments-and-payouts`, `admin/owner-money`.
