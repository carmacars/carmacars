# A release is checked and live in one run

REQ-1387. No email or price changes. One screen changes: a public page that fails.

## For Admin
- Fixes reach the site sooner: one run checks a release and puts it live, without a second start by hand.
- A public page that fails and has no saved copy says "Busy for a moment" and tries again by itself. Before, a visitor saw a raw server error.

## For developers
- The website is built once per run, as the company's server runs it. Six browser jobs, the page speed job and the entry check start that one build. The Cloudflare Worker is no longer built for tests.
- `db-fresh` runs every migration once and hands the database to the base tests and the release tests, which run side by side.
- Each release test file (99_) runs on its own copy of that database, in one job. Before, six slices shared databases and ran a second time in reverse order to find a file that leaned on another's data. Seven files did; they make their own data now.
- Base test files 12 to 98 also run side by side, each on its own copy of the database that files 01 to 11 leave. A file that uses what another one makes says so in a line `-- needs: <file>`. No test can fail because of rows another test left.
- Release tests that lean on files 01 to 11 are listed in `supabase/tests/needs-base.txt`.
- ci.yml starts deploy-vps.yml after the database deploy. guides.yml and gsc.yml start after the website is live.
- The browser jobs install system libraries only when the browser does not start. The job that only builds the website installs none, and the build no longer writes a cache nobody reads.
- The website image goes to the server as a zstd file, about a tenth of the gzip one. Docker reads it itself.
- The deploy's fee check says whether every owner invoice matches, or how many do not, and where Admin sees them. It no longer writes amounts, owners or invoice numbers in the run's log, which is public (REQ-1296).
- The deploy names the guide chapters it publishes (REQ-1378).
- A download from GitHub that stands still is dropped after 30 seconds and tried again. One hung for five minutes and held a release.
- App builds and films wait in one line, whatever their branch.
- `web/scripts/vps-server.mjs` answers that page with status 503, so a search engine comes back later. The test makes a page fail through a path that exists only when the test starts the server (`E2E_FAULTS=1`, from the same machine).
- A browser test no longer fails when another company's address is down.
- `scripts/preflight.sh` follows the same order and the same build.

## Guides
No guide change: nobody does anything different on a screen.
