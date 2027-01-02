# REQ-1552: a city ticket is paid by a mailed cheque

No city takes a payment without a person, except a cheque in the mail. The site now has one printed and mailed by PostGrid from our bank account. It is off as shipped, with no limits set, and needs a PostGrid account and its key first.

- Money > Payments > Automatic releases has a card "City tickets by mailed cheque". An Admin types a limit for one ticket (at most $500) and for seven days, and turns it on with two-step sign-in.
- It pays Toronto (parking, red light camera), Mississauga (parking) and Brampton (parking), to the payee and address on each city's own page. Those are in the code, never a setting.
- A ticket goes once, ever, and only with its notice on file, tied to a rental, not disputed, not paid, and with 8 business days or more before the due date. Its number, amount and due date were read alike by two models, or checked by a person. A ticket from before the switch went on stays with a person. Every other ticket stays a To do for a person.
- While a cheque is on its way its To do says not to pay by hand. When it is handed to Canada Post, the ticket is recorded as paid with the cheque number.

## Guides
`admin/automatic-releases`: the section "City tickets by mailed cheque".

## For Admin
- City tickets can be paid by a mailed cheque with no person. It is off until an Admin sets the limits under Automatic releases.
