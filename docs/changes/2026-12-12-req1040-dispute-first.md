# REQ-1040: dispute every toll, parking and traffic ticket before paying it (Dec 12)

Migrations 6560, 6561 (guides), 6562 (academy). The owner: "they shouldn't just be paying it instantly. They should dispute every single one. And since an agent will be doing this job, make sure there's a flow of getting all that done. And all of the links are easily provided."

## What it does
- `toll_tickets.dispute_stage`: `to_file`, `filed`, `won`, `lost` (null for an old notice). A new notice starts at `to_file` (Program setting `toll_dispute_first`, on) and raises the Finance To do `ticket_dispute`. Notices already open were set to `to_file` (or `filed` when they were disputed).
- `app.dispute_toll_ticket(id, by, reason, stage, reference, note)`: filed (the grounds and the issuer's reference; the notice shows Disputed), won (closed, nobody pays) or lost (back to matched; the Admin To do `ticket_pay` opens: money out is only prepared).
- Paying the issuer, CarmaCars paying, billing an Owner and charging a renter refuse until the dispute is lost (`app.toll_dispute_open`). A charge of several notices skips the ones in dispute and says so. The charge itself is unchanged: the deposit first, the rest on the renter's invoice.
- `app.ticket_flow(id, prefix)` gives the steps, the next step and every direct link: the issuer's page (the place list of the deposit reviews, or the 407 account), the notice, the booking, its Money tab (deposit and invoice) and its deposit review. The Admin notice page and the new Staff notice page `/staff/tolls/[id]` show it as the card "Dispute first, then pay" (`TicketSteps.tsx`); the connector's `list_tolls` rows carry `dispute_stage` and `flow`.
- Connector tool `dispute_ticket` (filed, won, lost) and the Finance role agent: roles.json gives finance `dispute_ticket` and a browser; office-agent/briefs/finance.md holds the flow. The agent never pays and never types a card number.

## Tests
supabase/tests/99_r50h2_tolls_407.sql (dispute first section). 03_flows, 10, 12, 26 and 30 turn the setting off: they test the match and the charge themselves.

## Guides, academy, deck
Guides `admin/tolls-and-tickets`, `va/finance` (6561). Academy section `r1040-dispute-first` (6562, Finance, Admin and manager paths). Investor deck: web/src/features/deck/features.ts (Tolls and tickets, Charges after the trip), docs/investor-video script and storyboard.

## For staff
- Finance: every toll, parking and traffic ticket now gets a To do to dispute it first, with the links, before anyone pays it.

## For admins
- Tickets track a dispute stage (to file, filed, won, lost).
