# REQ-1363: a key an Admin allows can issue payouts

The key screen (Settings > API access) has Everything, which gives a key every scope, and Allow payouts next to each working key. Allow payouts is off for every key, needs two-step sign-in, is never possible for an agent's key and goes when the key is revoked. A key that has it can use the new connector tool issue_payout: one payout, its exact amount, previewed and then confirmed. It is the same approval as the button on Owner money > Payouts, with the same rules, and the site sends the payout as before. A key issues payouts on any day (the default); an Admin can limit it to around the Sunday call. The daily limit counts all keys of one person: it starts at $5,000 and can be set up to $50,000. Both are in Settings > Program > API keys, need two-step sign-in and cannot be changed through the connector. The preview says if the bank account was verified and is pinned to every field of the account. list_payouts says which payout replaced a failed one. Migration 7581.

Also fixed for the site itself: a statement brought forward to a later one is never paid twice. Approve on a statement, Approve on a payout and the send step refuse it and say what to do (Rebuild, Reissue, Cancel, or approve the later one). Rebuild drops the line once the earlier payout left, also on a held draft. A statement paid on a later one cannot be reissued beside it. A payout goes only to the owner, person or partner its statement, pay line or commission names.

## Guides
`admin/settings`: Everything, Allow payouts and Stop payouts on API access.

## For admins
- Settings > API access: Everything gives a new key every scope.
- Settings > API access: Allow payouts lets one key issue payouts, up to a daily limit for all keys of one person.
- Settings > Program > API keys: choose when a key may send payouts, any day (the default) or only around the Sunday call.
- Owner money: an earlier payout brought forward to a later statement can no longer be paid twice; the message says what to press.
