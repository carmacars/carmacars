# 2026-12-12: every ask checked on the live site, plus six gap fixes (REQ-1021, REQ-1028 to 1033)

- REQ-1021 (6530): every REQ has Live check lines; req-live-audit.yml checks them on carmacars.ca and the database every day and after each deploy, and opens an Admin To do (An owner requirement does not work on the live site) for a done REQ that fails. CI refuses a REQ newly marked done whose check fails.
- REQ-1028 (6549): the Stripe and Helcim tables, settings and site check are gone.
- REQ-1029 (6550): a photo the AI cannot sort is retried after 1, 2, 4 and 8 hours, then left as it is.
- REQ-1030 (6553): owner bank debits wait while Owner bank debit on Airwallex is off.
- REQ-1031: the store name is CarmaCars; the iPhone build needs the iOS 26 SDK.
- REQ-1032: the car drives off in under a second, only the car moves.
- REQ-1033: the suggested photo angles at check-in and check-out are a plain list.

## Guides
No guide change: the live audit runs by itself, and its Admin To do (Live check failed) names the REQ and the failing check, so no screen gains steps; the gap fixes keep every screen's steps.

## For admins
- A To do now appears when something you asked for stops working on the live site.
- Owner bank debits wait while Owner bank debit on Airwallex is off in Settings.

## For staff
- The suggested photo angles at check-in and check-out are a simple list, nothing to tick.

## For renters
- The car on a listing drives off faster when you open it.
