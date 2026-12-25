# A release is checked and live in one run

REQ-1387. No screen, email or price changes.

## For Admin
- Fixes reach the site sooner: one run checks a release and puts it live, without a second start by hand.

## For developers
- The website is built once per run, as the company's server runs it. Six browser jobs, the page speed job and the entry check start that one build. The Cloudflare Worker is no longer built for tests.
- `db-fresh` runs every migration once and hands the database to the base tests and the six slices, which run side by side.
- Release tests that lean on the base files are listed in `supabase/tests/needs-base.txt`.
- ci.yml starts deploy-vps.yml after the database deploy. guides.yml and gsc.yml start after the website is live.
- The reverse-order database pass moved to the nightly full run.
- App builds and films wait in one line, whatever their branch.
- A browser test no longer fails when another company's address is down.
- `scripts/preflight.sh` follows the same order and the same build.

## Guides
No guide change: nothing a person does on a screen is different.
