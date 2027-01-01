# REQ-1517: nobody is charged twice for the same thing

A charge taken by staff before the check-out statement was taken again from the saved card by the hourly job. Now the site uses the money already paid first, and every automatic charge checks what is still owed right before it runs. When a charge gets no answer from the bank, the site asks again about the same charge and starts no new one. A booking paid more than its bill gets a To do in Finance, and nothing is charged by itself on it until the payments and the bill agree.

The check-out email and the final statement email name a deposit only when one is held, with the amount that is held.

## Guides
No guide change: no screen changes.

## For Finance
- New To do "paid more than it was billed": compare the payments with the charges, then prepare the refund or add the missing charge. It closes by itself once they agree.
- A charge you take right after a return is no longer taken again by the automatic charge.

## For Admin
- A booking paid more than its bill is reported the same day, and automatic card charges stop on it until it is settled.
