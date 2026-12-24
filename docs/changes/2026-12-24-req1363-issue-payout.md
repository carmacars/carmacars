# REQ-1363: a key an Admin allows can issue payouts

The key screen (Settings > API access) has Everything, which gives a key every scope, and Allow payouts next to each working key. Allow payouts is off for every key, needs two-step sign-in, is never possible for an agent's key and goes when the key is revoked. A key that has it can use the new connector tool issue_payout: one payout, its exact amount, previewed and then confirmed. It is the same approval as the button on Owner money > Payouts, with the same rules (the Admin call window too), and the site sends the payout as before. A daily limit per key is in Settings > Program > API keys. list_payouts says which payout replaced a failed one. Migration 7581.

## Guides
The Admin settings chapter needs the two new buttons; the wanted text is with the release thread.

## For admins
- Settings > API access: Everything gives a new key every scope.
- Settings > API access: Allow payouts lets one key issue payouts, up to a daily limit you set in Settings > Program.
