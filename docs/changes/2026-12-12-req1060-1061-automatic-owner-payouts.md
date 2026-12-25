# Owner statements approve themselves, owner payouts go out automatically, goodwill fee (REQ-1060, REQ-1061; migrations 6625, 6626)

The owner (Dec 12): "Make sure that all future statements are seamless and none of this has to ever be done manually again."

- 6626: every 10 minutes a draft owner statement whose payout date has come is checked (fee terms, every returned rental
  on a statement, unpaid balances brought forward, no void invoices, payout not above the earnings, no invoice left out).
  A clean one is approved by itself; one with a problem stays a draft with a Finance To do. An owner payout on an approved
  statement is approved and sent by Airwallex as soon as the owner's profile is complete, the agreement is signed and the
  bank account is verified; owners who pay invoices first wait until they are paid. Owner payouts no longer wait for the
  Sunday call. An owner with open invoices gets no payout until they pick an option on Money > Invoices (take them off
  the payout, or pay them first); pay first means the invoices are paid before the payout goes. On the 8th a self-check raises one To do with every problem of the month, including a lease payment owed with no statement.
- 6625: [person 56]'s and [person 13]'s October and November management fee is 20% instead of 30% (goodwill), as a credit on the
  next statement.

- 6690: no owner payout is sent until the owner picks the invoice option (every owner, every month, checked again at the
  moment of sending); the statement email has no amounts; the Admin feed names each owner who got their own statement.
- Two owner emails (no amounts): owner_payout_choice_needed asks an owner with open invoices to pick an option, once
  a statement; owner_payout_waiting_invoices tells a pay-first owner which invoices the payout waits for, once a payout.

- 6627: an owner's bank account is in use as soon as they enter it (no Admin phone check, no Verify To do); they still get
  the security email when payout details change.

## Guides
`admin/owner-money` (step: Owner statements): drafts approve themselves, held drafts make a To do. admin.py and content JSON edited. `owner` (Fees, payments and payouts: bank details in use at once) owner.py and content JSON edited.

## For admins
- A car still onboarding (terms not signed yet) no longer holds its owner's statement: no Approve click needed.
- Owner bank details are used as soon as the owner enters them: there is nothing to verify.
- Clean owner statements now approve themselves on the payout date; a statement with a problem stays a draft with a To do.
- Owner payouts are sent automatically once the owner's profile, agreement and bank account are done and the owner picked the invoice option.
- The Admin feed shows each owner's statement email by the owner's name.

## For owners
- Pick how to settle invoices on Money > Invoices: your payout is sent once you pick.
- The statement email tells you it is ready; log in to see the amounts.
- Your statement shows one plain line for what was taken off your payout, and no longer a past payout date.
- Your bank account is used for your next payout as soon as you save it.
- If you have open invoices, pick how to settle them on Money > Invoices: your payout is sent once you pick. We email you if your payout is waiting on this.
- Your payout is now sent automatically once your profile is complete, your agreement is signed and your bank account is added.
- Your home page, Money and an unpaid statement list what your payout still waits for (each document to sign, bank account, invoice option), each with a link.
