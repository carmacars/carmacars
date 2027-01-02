# REQ-1401, REQ-1404, REQ-1486: what a sum is made of, and what we pay a partner

- The pay page behind a payment link lists what the amount is made of: each charge as it was billed, what was paid, what came from the deposit, and what is still open. It shows only when the lines add up, and never for a rental an insurer pays.
- The Finance agent reads the same lines and writes them in its request. Until now our own message check refused them.
- The Finance agent writes down what we pay a partner for a booking (connector action set_partner_cost, previewed first): with where the figure comes from, never over a figure a person wrote, never a second time. It pays nobody.

One partner cost is in the books once (REQ-1486, 8026): with the cost on the booking, an agent can't also file the partner's invoice or add it as an expense, and the other way round. An invoice that would file itself waits in Vendor invoices to sort and says why. A person may still file it.

## Guides

`renter/sign-and-pay` has one line about the list on the pay page.

## For renters

- **A payment link shows what the amount is for**: each charge, what you already paid and what is still open

## For admin

- The Finance agent closes the To do **write down what we pay the partner** by itself when a record shows the figure. Otherwise it asks once for all such bookings
