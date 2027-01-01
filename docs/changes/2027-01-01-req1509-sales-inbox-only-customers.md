# REQ-1509: Sales gets only renter and owner mail

A stranger's email becomes a lead only when it asks to rent or offers a car. The rest waits on Unmatched. A customer's email is no longer read as a bank e-Transfer notice.

## Guides
`va/messages` and `admin/messages` (new chips and order) and `va/texts-and-calls` (what reaches Sales), in docs/guides/src/guides and docs/guides/content.

## For sales
- Your leads from email now hold only people asking to rent or offering a car. Supplier and other mail no longer shows up.
- Messages puts whoever is waiting for an answer on top, with chips for Renters, Owners and Leads.

## For customer service
- Other email waits on Unmatched. One about a deposit, refund or legal step is its own high To do: answer it the same day.
- Messages puts whoever is waiting on top. The chip "Waiting" is now "Needs answer".
