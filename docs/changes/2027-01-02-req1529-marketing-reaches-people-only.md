# REQ-1529: marketing emails go to people only, and a planned wait is not shown as slow

The New Year greeting also went to a few mailboxes no customer reads: a payment notice, a government office, a supplier and our own. They came from old leads.

- No marketing email goes to a sender we know, a no-reply or payment notice address, an insurer, a partner or our own mailbox. Somebody who rented from us still gets it, whatever the address. It is checked when people are chosen and again when the email is queued.
- Logs > Emails counts from when an email is due. Marketing made at midnight and held until 10 am no longer makes every email look two hours slow. An email held back by the email provider still counts as late.

## Guides
No guide change.

## For Admin
- Marketing emails skip office, machine and our own mailboxes.
- Logs > Emails shows how late emails really are: a planned wait until 10 am no longer counts.
