# REQ-1200: one car without fee terms stopped every owner invoice (Dec 15)

What happened: on the billing day (Dec 15) the owner-invoices job failed every run from 11:10 UTC (88 runs). The error was
"Vehicle ... has no fee terms for 2026-12-01". app.generate_owner_invoices made every car's invoice in one transaction, so
the one car's error rolled back all the others: no owner got a December invoice.

Fix (migration 7217): each car and month runs on its own. A car that fails gets one Admin To do
(owner_invoice_skipped, high, on the owner's Terms tab, with the reason) and the run goes on. When the car's invoice is
made on a later run (Owner money > Invoices > Run the monthly invoices), the To do closes by itself. No owner terms are
changed. Test: supabase/tests/05_jobs.sql, "K invoices" (fails without 7217, passes with it).

## Guides
No guide change: the To do opens the owner's Terms tab and names the existing Run the monthly invoices button.

## For admins
- A car with missing fee terms no longer stops every owner's monthly invoice: the other cars are invoiced and that car gets a To do that opens its owner's Terms
