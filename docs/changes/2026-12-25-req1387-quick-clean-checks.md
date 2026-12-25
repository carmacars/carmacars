# A release is checked and live in one run

REQ-1387. No email or price changes. One screen changes: a public page that fails.

## For Admin
- Fixes reach the site sooner: one run checks a release and puts it live, without a second start by hand.
- A public page that fails and has no saved copy says "Busy for a moment" and tries again by itself. Before, a visitor saw a raw server error.

## For developers
- The website is built once per run, as the company's server runs it. Six browser jobs, the page speed job and the entry check start that one build. The Cloudflare Worker is no longer built for tests.
- `db-fresh` runs every migration once and hands the database to the base tests and the release tests, which run side by side.
- Each release test file (99_) runs on its own copy of that database, in one job. Before, six slices shared databases and ran a second time in reverse order to find a file that leaned on another's data. Seven files did; they make their own data now.
- Release tests that lean on the base files are listed in `supabase/tests/needs-base.txt`.
- ci.yml starts deploy-vps.yml after the database deploy. guides.yml and gsc.yml start after the website is live.
- App builds and films wait in one line, whatever their branch.
- `web/scripts/vps-server.mjs` answers that page with status 503, so a search engine comes back later. The test makes a page fail through a path that exists only when the test starts the server (`E2E_FAULTS=1`, from the same machine).
- A browser test no longer fails when another company's address is down.
- `scripts/preflight.sh` follows the same order and the same build.

## Guides
No guide change: nobody does anything different on a screen.
