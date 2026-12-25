# CarmaCars knowledge base (for the partner and his Claude session)

Last refreshed: **release train 4z18, Dec 19, 2026** (the release checklist in `docs/runbooks/release.md` makes each
release refresh this file and the Claude Doc "CarmaCars knowledge base" copied from it).

This file holds no passwords, keys, renter personal data, VINs, plates, addresses or account numbers. It is about CarmaCars
only. Where a fact has a source, the file is named; read the source before you act on it. Where a fact may have changed,
the line says "check".

## 1. What CarmaCars is

- An Ontario car rental company: the site carmacars.ca, run by 18122211 Canada Inc. under the name CarmaCars. Two
  shareholders own it equally, each through his own holding company, and share the work.
- It rents cars by the day, weekend, week and month, with delivery and pickup, to renters, to rideshare and delivery
  drivers (allowed, agreement section 10.3), to insurance replacement rentals, and to young drivers (18 to 20 allowed on
  every car by default, with a fee).
- It earns from cars owned by other people who enrol them (the owner programs), from cars the shareholders own, and from
  partner companies' cars. The public site, the portals and the phone app are one system (`docs/architecture.md`).

## 2. How a rental works

1. A renter finds a car and **requests** it (dates, pickup or delivery, drivers). They pay nothing yet.
2. A person on the team checks the car and sends an **offer** with the full total. (Staff can also add a rental by hand and
   record a past trip.)
3. The renter approves, **signs** the rental agreement (drawn signature plus typed full name) and **pays**. The booking is
   then confirmed.
4. Before pickup the renter uploads a licence, signs and has a deposit. The system reminds the renter the day before.
5. At **handover** field staff walk the car with the renter: photos of every side, kilometres, fuel, signed condition
   report. No car is released without the licence approved, the agreement signed, and the deposit held or waived by an Admin
   with a reason (`supabase/migrations/0011`, `0020`, `0185`, `0263`).
6. On **return** staff check the car out with photos. The deposit is released after the checks; charges (late, fuel, tolls,
   tickets, damage) can be taken from the deposit first.
7. After the trip the renter is asked for a review.

Deposits (default amounts, a setting per car class): $500 economy and standard, $1,000 premium and SUV, $2,500 luxury and
exotic (`docs/source/operating_procedures.md`). HST is 13%.

Cancellation refunds follow tiers set in the renter billing specification section 5 (`docs/source/renter_billing_spec.md`).

## 3. The portals (who sees what)

| Portal | Who | What |
| --- | --- | --- |
| Public site | Anyone | Cars, rates, guides, requirements, FAQ, request form |
| Renter account (`/account`) | Renters | Bookings, agreement, licence, payments, walkthrough, rideshare documents, messages |
| Owner (`/owner`) | Car owners | Their cars, bookings, statements, invoices, payouts, agreements, rewards |
| Investor (`/investor`) | Investors | Their holdings, statements, documents, updates |
| Staff (`/staff`) | Remote assistants by function: customer service, sales, fleet, finance | Leads, bookings, tasks, chats, hours and pay |
| Field | Field staff | Jobs: deliveries, handovers, returns, detailing, with photos |
| Admin (`/admin`) | The two shareholders | Everything: settings, money, people, cars, claims, reports, company documents |
| Partner pages and API | Partner companies | Feeds, widgets, partner rental agreements; the Admin connector's partner key creates insurer rentals |

A person can hold more than one role. A signed-in user without a role sees a 404, not a refusal. The app on the phone is
the same site.

## 4. Money flow

- **Renters pay** by card through Airwallex (on since Airwallex approved card payments; Admin > Settings shows it, check)
  or by Interac e-Transfer to the rent@ address. A renter picks card or e-Transfer at checkout. e-Transfers are read from
  the bank emails and matched to bookings; one not matched after 3 days goes to Finance. Stripe and Helcim are gone.
- **Deposit** is a card hold on the pickup day, kept as a hold until return. A hold lapses after about a week; the system
  renews it.
- **Owners** are paid on the 10th for the previous month with a statement. Statements build and refresh themselves,
  carry any unpaid payout and unpaid invoice forward, and approve themselves on the payout date; the payout goes out
  through Airwallex once the owner's profile, signed agreements, bank account and invoice choice (take invoices off the
  payout, or pay them first) are done. Nobody at CarmaCars taps to approve or verify. The split by program
  (`docs/source/owner_billing_spec.md`):
  - Managed: CarmaCars keeps the revenue share set in the car's schedule; the owner gets the rest of the owner revenue.
  - Self-managed: the owner is paid 100% of owner revenue; CarmaCars keeps delivery, fuel and other company charges.
  - Turo-only: the split applies to Turo's payout for price and distance.
  - Shareholder-owned: 10% to CarmaCars and 90% to the owner, and amounts kept from deposits on those cars split the same way.
- **Company-only charges** (late return, delivery and pickup, fuel, cleaning, young driver, coverage sold, toll and ticket
  admin) belong to CarmaCars.
- **Monthly owner fees** (insurance fee, tracker fee) are owner invoices: one per charge (they can be combined into one),
  paid by bank debit through Airwallex or taken off the payout; an invoice not collected is deducted on the statement.
- **Referral kickback** is 20% of the rental for a referred rental, deducted before owner revenue (check). An owner who
  referred another owner gets their share of that owner's collected revenue each statement period.
- **Staff pay** is worked out monthly and paid on the 10th: field hours, salaries (only with a signed staff agreement and
  clocked time), approved commissions and reimbursements. The run approves itself and Airwallex pays each Canadian bank
  account; staff who left but are still owed see only My pay.
- **Money out** is only prepared by the assistant (refunds, deposit releases, payouts), as an Admin To do an Admin clicks.
  One exception: `issue_payout` with a key an Admin allowed to send payouts (Settings > API access).
- **Tolls and tickets** are matched to the renter who had the car and billed with an admin fee by an hourly job. A ticket
  is disputed only with grounds (plate not ours, duplicate notice); 407 statements are paid as one Admin To do.
- **Card disputes**: an Admin sends the evidence pack to Airwallex on the dispute itself with Send to Airwallex (ID images,
  condition report photos, rental facts).
- **Insurance replacement rentals** are billed to the insurer; invoices and estimates are versions; nothing sent to an
  insurer names CarmaCars. The vehicle the insurer authorized is kept apart from the car driven.
- **Partner cars we rent** (purchase basis): what we pay the partner is a cost per booking (a company expense), not a
  share; the profit is shown per booking and by month.

## 5. Rules that do not bend

- Principles: the database holds the rules (prices, splits, statements are SQL functions); a request is never an instant
  booking; money moves on the server only; every event is written down; enter a fact once (`docs/blueprint/00-overview.md`).
- The coverage provider is never named in copy, code or emails.
- No em dash characters in copy or code; plain short English.
- No email address or phone number is sent to a customer; contact goes through the site's messages.
- Plain code first; the AI left on the site runs on Cloudflare Workers AI with a monthly spend cap. Photo work uses the
  Gemini subscription by hand, never an API. Role agents on the company server work the To dos and chats.
- No uploaded paper signature for any account type; every e-signature is a drawn signature plus a typed full name.
- Settings an Admin may change are Program settings, not code constants.
- The repository may be public: no full names of owners, no account, card or ID numbers, no VINs or plates, no addresses,
  no renter data, no staff names.

## 6. How the work is run

- Tools: Next.js app (`web/`) and self-hosted Supabase and Postgres (`supabase/`) on the company's own server behind
  Cloudflare, GitHub Actions for tests and deploys, Quo and Twilio for calls and texts, Airwallex for cards and payouts,
  Amazon SES for email (Resend only as a fallback). The full list of services used and not used: `docs/owner/services.md`.
- Tests are targeted while building and the full suite runs in CI. A normal release deploys when the suite passes; an
  urgent hotfix deploys at once (`docs/runbooks/release.md`).
- Releases are small trains that deploy by themselves once CI is green, then a live check runs. A daily live audit
  checks every owner request against the live site.
- Admin connector: an assistant can read and, with a preview and a confirm, change bookings, offers, cars, owners and more.
- Start with `docs/ops/partner-handoff.md` (including the teamwork line), then `docs/owner/requirements.md`.

## 7. Where to look

| Question | File |
| --- | --- |
| What was asked and its status | `docs/owner/requirements.md` |
| How a screen is built | `docs/blueprint/` (one file per area) |
| Database | `docs/data-model.md`, `supabase/migrations/` |
| Agreements and billing rules | `docs/source/` |
| Setup and secrets | `docs/setup.md`, `docs/runbooks/sops-secrets.md`, `docs/runbooks/owner-setup-guide.md` |
| Release steps | `docs/runbooks/release.md` |
| The phone app | `docs/apps/` |
| What changed and when | `docs/changes/`, `docs/releases/` |
