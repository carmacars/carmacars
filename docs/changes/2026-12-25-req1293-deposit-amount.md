# REQ-1293: one deposit amount, for the card on file

- 7739: with a saved debit card, the deposit link, the confirmation, the reminder, the pickup details and the lists of what is
  still needed and the rental walkthrough now say the same amount as the hold on the pickup day. For cash and e-Transfer too. An offer is unchanged.
- The deposit link offers the saved debit card in one tap. Before, its amount was the credit card amount, so it did not.
- Test: supabase/tests/99_deposit_pickup_day.sql.

## Guides
No guide change: no button, menu or screen changed.

## For renters
- Our emails and your deposit link now show the exact deposit for the card you use, credit or debit.

## For admins
- The deposit link and every email say the deposit for the card on file (higher on a debit card).

## For field staff
- What is missing at the check-in now shows the right deposit when the renter pays by debit card.
