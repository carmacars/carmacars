# A credit note on a paid owner invoice reaches the owner's payout (REQ-1398)

An owner invoice that was paid or deducted from a payout cannot be voided. Its Credit note button wrote a negative invoice and emailed the owner, but no statement read it, so the owner never got the money. Now the amount goes on the owner's next statement, once. An owner who gets no more statements has an Admin To do to pay it by hand instead. All credits on one invoice are never more than was paid on it, the month it billed is not billed again, and voiding the note takes the credit off unless a statement already paid it. The Admin connector has a tool for it, credit_owner_invoice, previewed first and confirmed once. Agents cannot use it. Credit notes issued before this change are not touched. Migration 7754.

## Guides
No guide change: the owner invoices chapter already says to press Credit note for the amount to give back.

## For admins
- Owner invoices: a credit note on a paid invoice is now added to the owner's next payout by itself. Do not send the money by hand as well.
