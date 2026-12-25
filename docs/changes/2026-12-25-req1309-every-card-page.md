# REQ-1309: every card page says it plainly when a payment has no form to open

Add-ons, gift cards, owner invoices, the owner's card on file and pay links could show a card form that never opened when the last payment was already paid, held or still being checked, and add-ons, invoice links and pay links could show the processor's own error words. They now start the same way as the booking's pay page. A pay link whose payment was cancelled, or left half way at the bank check, gets a new payment instead of a dead form: one payment only, also with the link open in two tabs, and never beside one that has just gone through. A gift card order opened again after an hour takes its renewed payment (migration 7668).

Three gaps the review of the renter work found are closed too: a file sent again with its own upload ticket never replaces the one stored (REQ-1312), a booking signed on paper with nothing due can be confirmed by staff (REQ-1313), and a link for the payment due now never takes the next payment of the plan when staff recorded this one meanwhile (REQ-1314). A closed gift card is never refunded without a person (migration 7687). The public pages and the chat name the debit fee while Program settings charge one, and stop naming it at 0 (REQ-1317).

## Guides
No guide change: no button or step changed.

## For renters
- When a card payment is still being checked, the add-ons, gift card and pay link pages say so instead of showing a card form that does not open.
- A gift card you started to buy earlier can be paid for when you come back to it.
- A pay link that stopped working after a refused card gives a new card form.

## For owners
- Paying an invoice or saving a card says when the last card payment is still being checked, instead of showing a card form that does not open.
