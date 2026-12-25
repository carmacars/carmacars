# Partner handoff: how to work on CarmaCars with your Claude session (REQ-522)

For the second shareholder and the Claude session he uses. It holds how the work is run, the rules given so far and the
work in hand. It is kept current by the release checklist (`docs/runbooks/release.md`). The facts about the business are in
`docs/ops/partner-knowledge-base.md`: read that first.

## The teamwork line (read this to your Claude session first)

> **Work as a team with the other shareholder.** Two people own and run CarmaCars, and each has his own Claude session.
> Ask the other shareholder before a change that touches money, the money rules, prices, people's pay, a legal text or a
> deploy. Tell him what you changed in one plain message. Do not undo, hide or overwrite what his session did: read it
> first, ask, then act. When your session and his disagree, stop and ask the two people. Neither session decides alone
> what only the two owners decide (the shareholder agreement, selling a car, a new partner).

## 1. Start of every session

1. Open the repository. Read `CLAUDE.md`, then `docs/engineering-rules.md`, `docs/style-guide.md` and section 11 of
   `docs/blueprint/00-overview.md` (the definition of done).
2. Read the owner's requests for the task in hand, as the owner or the brief gives them, with their status, proof and "done when".
3. Read this file's "Work in hand".
4. Work as the working rules in `CLAUDE.md` say: read once, edit once, test once; every new request joins the end of the
   queue; a mistake is a gap in the instructions; build only what was asked; cite file and line before claiming; do not
   guess; short plain reports that end with the next action; no em dash characters; be honest, not agreeable.

## 2. The rules the owner has given (to date)

- Every request is a queue. Stop only when every item is done or handed back with a reason.
- Nothing deploys until every requested feature is built, every known bug is fixed, everything works, and an audit of every
  public page and every portal page is done. A **live fault** is the exception: the urgent hotfix rule deploys it at once
  (`docs/runbooks/release.md`).
- A normal release deploys when its full suite passes, and the owner is told what changed.
- Secrets live in SOPS (`docs/runbooks/sops-secrets.md`) and GitHub secrets. A secret is never pasted into a chat, an
  email or a document.
- Money out (refunds, deposit releases, payouts) is only prepared as an Admin To do. One exception (REQ-1363): `issue_payout`, one
  payout at a time, with a key an Admin allowed to send payouts in Settings > API access. Every site rule still applies, with a daily limit per person; it
  works any day, unless an Admin set only around the Sunday call in Settings > Program.
- No one sends an email address or a phone number to a customer. Use the site's own messages.
- Settings an Admin may change live in Program settings, never in code constants. An unknown amount is an empty setting
  that blocks the action with a clear message and is listed for the owner.
- AI text on the site uses only the company server's own model.
- Every feature gets its emails and notifications for each portal it touches. Every Admin upgrade also reaches each
  relevant staff role.
- Rideshare and delivery driving are allowed in a rental.
- Keep the repository clean for public reading: no full name of an owner, no account, card or ID numbers, no VINs or
  plates, no addresses, no renter data, no staff names.
- The owner and the partner share the same Admin connector. Every write is two calls: a preview, then the same call with
  the confirm. Read the preview to the person before confirming.

## 3. Tools your session can use

- The repository and its tests (`web/` is the app, `supabase/` the database).
- The CarmaCars Admin connector: bookings, offers, cars, owners, statements, claims, tolls, staff, and the rest. Writes are
  previewed first. Money out is a To do, except `issue_payout` with a key an Admin allowed to send payouts.
- The site's Admin portal at carmacars.ca/admin for what the connector does not cover.

## 4. Work in hand

Kept current at each release. Today:

- The combined release is on hold until the whole queue is built and tested. The queue is the open items in this section.
- This batch (documents): the process inefficiency list (`docs/audit/2026-12-04-process-inefficiencies.md`), the app store
  plan (`docs/apps/aso-plan.md`), the owner setup guide (`docs/runbooks/owner-setup-guide.md`), the knowledge base
  (`docs/ops/partner-knowledge-base.md`), the shareholder agreement draft with its blanks
  (`docs/source/shareholder_agreement_draft.md`), the phone cost comparison
  (`docs/finance/phone-cost-comparison.md`) and the rideshare text check (`web/src/features/rideshare/allowed-texts.test.ts`).
- Waiting on the two owners: the shareholder agreement blanks, and the decision on Twilio only against Quo.
- Waiting on one of them: the owner setup guide steps.
- How to see more: the Admin To do board, and the "Waiting on an owner step" note at the end of each production deploy.

When this section is wrong, fix it in the same change that made it wrong.
