# Owner statements approve themselves, owner payouts go out automatically, goodwill fee (REQ-1060, REQ-1061; migrations 6625, 6626)

The owner (Dec 12): "Make sure that all future statements are seamless and none of this has to ever be done manually again."

- 6626: every 10 minutes a draft owner statement whose payout date has come is checked (fee terms, every returned rental
  on a statement, unpaid balances brought forward, no void invoices, payout not above the earnings, no invoice left out).
  A clean one is approved by itself; one with a problem stays a draft with a Finance To do. An owner payout on an approved
  statement is approved and sent by Airwallex as soon as the owner's profile is complete, the agreement is signed and the
  bank account is verified; owners who pay invoices first wait until they are paid. Owner payouts no longer wait for the
  Sunday call. Staff pay works the same way: once an Admin approves the pay run, each staff member's pay goes out by
  Airwallex as soon as their bank account is verified. On the 8th a self-check raises one To do with every problem of the month.
- 6625: Salah's and Aditya's October and November management fee is 20% instead of 30% (goodwill), as a credit on the
  next statement.

## Guides
`admin/owner-money` (step: Owner statements): drafts approve themselves, held drafts make a To do. admin.py and content JSON edited.

## For admins
- Clean owner statements now approve themselves on the payout date; a statement with a problem stays a draft with a To do.
- Owner payouts are sent automatically once the owner's profile, agreement and bank account are done.
- Staff pay is sent automatically once you approve the pay run and the staff member's bank account is verified.

## For staff
- Your pay is sent automatically by bank transfer once the pay run is approved and your bank account is verified.

## For owners
- Your payout is now sent automatically once your profile is complete, your agreement is signed and your bank account is added.
