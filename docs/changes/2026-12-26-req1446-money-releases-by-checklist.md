# REQ-1446: refunds, deposits and payouts release by checklist

- Migrations 7846 and 7847. A new Admin page lists every open refund, deposit and payout with its checklist. It starts in Report only: everything is checked, nothing is sent. When an Admin turns it On, an item that passes every check is sent by itself, within limits, once only, and every check is logged.
- A deposit goes back only after tickets and the 407 trips have been checked (Toronto and plate-search cities by a recorded check, the others clear when no notice has arrived), damage is marked fine, and five business days have passed. It goes back the way it was paid.
- Anything already waiting when it is turned On stays with a person (a card hold is the exception: it can only be released once). A payout goes only to a verified bank account that was on file when the payout was made. Nobody can record an e-Transfer by hand while it is being sent.
- An Admin confirms an owner's bank account on the owner's page before the checklist pays it. A deposit refund stuck for three days is cancelled and the deposit held again before a person takes over; a stuck hold release asks nobody to send money. A replaced bank account cannot be confirmed (migration 7849). A refund that timed out is never cancelled; after five refusals the deposit shows as held again (migration 7852).
- A statement whose balance moved to a later statement now says which one.
- Test: supabase/tests/99_req352_money_followups.sql, web/src/server/payout-steps.test.ts.

## Guides
`admin/automatic-releases`

## For admin
- New page Payments, then Automatic releases: see which refunds, deposits and payouts would go by themselves and why any is held. Nothing is sent until you turn it on.
