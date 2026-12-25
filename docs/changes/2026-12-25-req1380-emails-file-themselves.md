# Emails file themselves (REQ-1380)

Every email to the company is filed when it arrives, on a certain match only: the sender's own address, one booking number or one claim number (migrations 7678 to 7680). An inquiry that reaches the main mailbox directly now becomes a lead with the usual first answer; before, only forwarded ones did. One person keeps one lead. A known supplier's receipt waits in Vendor invoices to sort, with its amounts and file. A failed or overdue company payment is one Finance To do per sender. Nothing in an email pays or changes anything.

The email forwarder no longer drops automatic senders, so it is deployed again after the release (deploy-vps, email: forwarder).

## Guides
`admin/texts-and-calls-the-quo-phone-line` and `va/texts-and-calls`: "Unmatched calls, texts and emails" and "Emails that file themselves". Academy: Unmatched calls, texts and emails.

## For Admin
- Emails file themselves: to the booking, owner, claim, lead or supplier. Renters, Unmatched shows only the rest.
- Supplier receipts sent by email wait in Expenses, Vendor invoices to sort.
- A company bill that failed or is overdue is now a Finance To do.

## For staff
- Unmatched emails: press A supplier for a shop we buy from. Its next receipts file themselves.
