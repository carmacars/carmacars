# An owner invoice covered by a payout closes its To dos (REQ-1449)

Migration 7840.

- When a payout covers an owner invoice in full, its "in arrears" and "collect" To dos close by themselves. The nightly tidy closes the old ones.

## Guides
No guide change: no screen or step changes.

## For Admin
- Paid owner invoices no longer stay on the To do list: they close when the payout covers them.
