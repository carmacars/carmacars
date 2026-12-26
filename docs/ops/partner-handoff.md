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

## 2. The rules the owner has given

They are not copied here, so this page cannot go stale. Read the living lists:

- `docs/owner/requirements.md`: every owner instruction as a standing rule (REQ number, status, proof, "Done when"). The
  newest entry wins over anything older.
- `CLAUDE.md`: how work is run, tested and released. `docs/owner/services.md`: what may and may not be used.
- `docs/style-guide.md`: design. `docs/runbooks/release.md`: releases, and the urgent hotfix rule for a live fault.

Three never change: money is never moved by a session (money out is prepared as an Admin To do; the one exception is `issue_payout` with a key an Admin allowed to send payouts, REQ-1363), a secret is never pasted
into a chat, an email or a document, and nothing private goes into the repository.

## 3. Tools your session can use

- The repository and its tests (`web/` is the app, `supabase/` the database).
- The CarmaCars Admin connector: bookings, offers, cars, owners, statements, claims, tolls, staff, and the rest. Writes are
  previewed first. Money out is a To do, except `issue_payout` with a key an Admin allowed to send payouts.
- The site's Admin portal at carmacars.ca/admin for what the connector does not cover.

## 4. Work in hand

Also read from the living lists, not from this page:

- Open work: the entries in `docs/owner/requirements.md` whose status is not done.
- Numbers already claimed by work in progress: `docs/owner/registry.md`.
- What is in the current release: the newest file in `docs/releases/` and the change notes it lists in `docs/changes/`.
- What waits on an owner: `docs/owner/laptop.md`, `docs/runbooks/owner-setup-guide.md`, the Admin To do board, and the
  "owner steps" note at the end of each production deploy.

When a list named here moves, change this page in the same change.
