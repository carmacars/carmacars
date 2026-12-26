# REQ-1408: the payment pages are watched every day

- Once a day the site reads its own payment pages from outside, and compares every script and every security header with the release (`web/src/lib/security/payment-page.ts`, `web/src/server/payment-page.ts`, 7777). Each script file is also compared with the last good check. A difference alerts the Admins, at most once a day; so do two days without a good check. Each check is a row in `payment_page_checks`.
- No page, header or card form changes: this only reads.
- `docs/security/payment-pages.md` lists the scripts with their reasons and the providers with their part. `docs/security/card-data-incident-plan.md` is the plan for a suspected theft of card data.

## Guides
No guide change: the check has no screen of its own; its alert says what to do.

## For admins
- An urgent alert, **A payment page changed without a release**, tells you if a script or a security setting on a payment page is not the one we released.
