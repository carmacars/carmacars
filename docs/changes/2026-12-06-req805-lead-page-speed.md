# REQ-805: the lead page opens fast (Dec 6)

Migration 6100. No screen change, so no guide change.

## Cause
The lead page reads the lead, the intent card and the person behind the lead (`lead_context`). Measured on a local database with production-sized tables (300 000 calls and texts, 100 000 chats, 50 000 leads): 5.4 s of database time.
- `app.person_phone` and `app.person_sessions` put the person's keys (`pk_uuids`, `pk_texts`) inside one OR over every row, so the database parsed the keys once per row: 2.8 s.
- The duplicates list of the lead built a full lead row for each duplicate, and each row counted its own duplicates: 0.6 s for 13 duplicates.

## Fix
Both functions read the keys once and find rows with the existing lead, renter, thread and chat indexes. The duplicates list takes the phone with `sl_phone`. Two expression indexes serve the `lower(email)` lookups (visits, inbound email). The same rows come back.

## Result
Same machine, same data: `lead_context` 4.8 s to 0.3 s; `sales_lead` 0.63 s to 0.14 s.

## Not changed
`intent_compute` still takes about 1.5 s the first time a lead is scored (the score is kept 10 minutes). It is a separate follow-up. To re-time on production after the deploy: /admin/sales-leads/<id> cold.

## Guides

No guide change: the lead page looks and works the same, only its database reads are faster.
