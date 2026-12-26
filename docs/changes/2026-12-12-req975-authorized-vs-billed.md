# REQ-975: insurance replacements, authorized vs entered and billed (co-owner edit 24)

Each insurance replacement has an Authorized and billed card: what the insurer authorized (daily rate, days, total, the day and the reference), what we entered and bill (the invoice's rental line, and the last version sent), and the difference, with a warning when entered is above authorized (also on the invoice card). Every authorization is its own line that never changes: Add makes the first, each Extend adds one with the days and rate the insurer authorized with it, and Record an authorization adds one (a new rate or days goes to the invoice's next version). The agreement keeps printing the authorized figures. The list downloads every rental as CSV or PDF (or only those above authorized), each line with its booking, claim, invoice and payments; the files name no company. Migrations 6568 (history, comparison, report) and 6569 (guides). Rentals added before 6568 get one line from their booking's figures, day and reference not recorded.

## Guides

`admin/insurance-replacements-rates-and-billing`, `va/finance`

## For staff
- Each insurance replacement has an Authorized and billed card that warns when what we billed is above what the insurer authorized.
