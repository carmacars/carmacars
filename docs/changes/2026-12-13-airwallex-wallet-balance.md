# 2026-12-13: Airwallex wallet balance and short-wallet guard (REQ-1125, 6731)

The Admin connector's airwallex_account now returns the wallet per currency (available, pending, total). Owner money > Payouts and Finance overview (Admin) show the CAD balance. Before the payouts job sends, it checks the CAD wallet: if short, nothing is sent, the Admins get one urgent To do and alert, and the payouts go out by themselves on the next 5-minute run after the wallet is topped up.

## Guides
No guide change: a read-only line on two Admin pages and a connector field. No path or button changes.

## For admins
- Owner money > Payouts and the Finance overview now show the Airwallex CAD wallet balance. If the wallet is short, payouts wait and you get one urgent To do.
