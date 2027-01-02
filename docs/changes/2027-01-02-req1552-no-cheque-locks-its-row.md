# REQ-1552, REQ-1554: four gaps closed before a payment is ever switched on

Found by the release review. Both payments are still switched off.

- "No cheque" on Automatic releases holds the ticket's row while it looks, so a cheque that is sent at that moment can no longer be set back and paid twice.
- A ticket that waits for an Admin is first on the card, also when more than 20 are listed.
- A 407 statement dated on the day the payment is switched on waits for an Admin: it may have been paid by hand that morning.
- When PostGrid shows a cheque after an Admin pressed "No cheque", an Admin gets a To do to cancel it at once.

## Guides
No guide change: the buttons and steps are the same.

## For Admin
- No change for staff: the ticket and 407 payments stay switched off. Safety gaps were closed before they are ever turned on.
