# Why GitHub runs went red (Dec 5 to 12 2026), the cause of each class, and its guard

REQ-1075. 66 red `ci` runs and about 60 red runs of other workflows in 7 days. The `ci` count by where it failed: `fast` gates in 41 runs (13 of them only `fast`), the database suite in 43, end to end in 16, deploy self-check in 3. Most were found after 20 to 60 minutes by a run that a 10 second check could have refused. Add a row here in the commit that fixes a new class.

| Class | Runs | Cause | Fix | Guard |
|---|---|---|---|---|
| `fast` gates red on a train (text, types, train size, test budget, date-safe, guides, lint) | 41 | Each gate was run by CI only, after the train was cut | `scripts/train-precheck.sh` runs them first (REQ-857) | Same gates in CI `fast`; precheck is the first step of every train |
| Security definer function without `pg_temp` last (99_r48sec, train 4w) | 4 | The rule lived only in a database test, 20+ minutes in | Migrations 6600 and 6604 | `scripts/check-definer-search-path.mjs` in CI `fast`, precheck and preflight (self-test included); it flags exactly the two 4w functions on the failing commit |
| Database tests that pass alone and fail in CI order (lead_first_calls_check, duplicate car_code, search path, grants, sitemap rule) | 43 suite runs | A file leaves rows or settings a later file reads; local runs use a different order | Per-file fixes on each train | Open: no automatic detector; see "Still open" |
| Build over the worker size budget (train 4w: 58.1 of 58 MiB) | 5 e2e jobs, 12 more cascaded | Every e2e job builds the site; one budget breach made 12 jobs red | Budget 58 to 60 MiB (owner card) | Open: build once and share the build (see "Still open") |
| Deploy self-check: sitemap listed removed pages (410, `/body-shop/...`) | 3 | The sitemap and the page rule disagreed | REQ-858 sitemap rule; the self-check that caught it stays | `verify-live.mjs --selfqa` fails on a moved or removed sitemap page |
| PageSpeed red on `/cars` | 6 | TBT 260 ms (limit 200) and a 4.9 MB partner photo: a partner's photo was stored as their CRM sent it, up to 8 MB | `shrinkPartnerPhoto` (REQ-1076) keeps copied photos at most 1600 px as WebP | `shrink.test.ts`; `pagespeed.yml` keeps measuring. Existing large partner files and the TBT are still open |
| Android release build out of memory (R8), 15 runs on Dec 7 to 11 | 15 | R8 heap too small on the runner | Fixed in the app thread; runs green since Dec 11 23:53Z | `apps-native.yml` run is the guard |
| Guide upkeep failed on one owner guide page | 14 | Screenshot upkeep read a guide page that was not ready | Green on every train since 4s | The upkeep run records `failed` with the page tree |
| vps-health red | 8 | Real: database load 12 or more (load 14.56 on Dec 11). The alert is correct | REQ-846, REQ-847, REQ-1053, REQ-1059 | Stays red on a real overload: that is its job |
| req-live-audit red | 9 | Real regressions found on live (12 REQs), plus a workflow still on its own branch | Each regression is its REQ's owner's | The audit is the guard |
| wa-relay pair action red | 1 | Nobody scanned the code within 10 minutes: a person's step | none needed | Message says what to do |

## Second pass (Dec 12, later)
- DB tests that need another 99_ file: `CARMACARS_TEST_ORDER=reverse` runs each slice's release files the other way round on the same base database (`db-order` job in ci.yml, trains only). A local full pass found 6 of 215 files that fail in reverse. Five are fixed at their cause (the file before them left settings, presence rows, shifts or repair costs behind; each now cleans up, or counts only its own rows; r33f declares `-- slice-with:`). One remains in `supabase/tests/order-leaks.txt`. `scripts/check-order-leaks.mjs` fails the run on any file not on that list, so no new leak can land, and says when the listed one is fixed.
- e2e cascade: a stack that fails to build or start fails each e2e job once and says so; the e2e, emails and SEO steps are skipped (`steps.stack.outcome` in ci.yml).
- Android R8 out of memory: fixed by the 6 GB Gradle heap in the prebuild plugin (45f816e9c); `gradle-heap.test.ts` fails if it is lowered or dropped.
- Deploy self-check 410 on listed pages: fixed by REQ-1014 (the server answers 410 for an off region only after it has read the market); a test in `node-edge.test.ts` fails if a region removal is used without it.
- Partner photos already stored: `server_partner_photos_oversized` and `server_partner_photo_resized` (migration 6656) and the 15-minute CRM job shrink three a run, same address and format.

## Still open (named, not hidden)
- `99_fleet_on_behalf_handover.sql` still fails after `99_r35t_field_assign_gate.sql` in reverse order (its last check: the closed job stays unassigned); the cause is not found yet.
- Every e2e job still builds the site itself (about 4 minutes each); a shared build artifact is not done.
- `/cars` TBT over 200 ms (260 on Dec 12) is a page-code job: PageSpeed keeps measuring it.
- Types out of date (`fast`, 10 runs) and change notes not in a release (`fast`, 11 runs) are caught in 7 minutes by `fast` and in seconds by `train-precheck.sh`; the types check needs a database, so precheck does not run it.

## Scheduled jobs on our own server (REQ-1078, Dec 12)
Every workflow with a cron schedule uses `runs-on: ${{ vars.OPS_RUNNER || 'ubuntu-24.04' }}` (scripts/check-scheduled-runner.mjs fails otherwise).
Owner steps: run `LABELS=carma-ci sudo infra/vps/scripts/install-ci-runner.sh <token>` on the VPS (token: repo Settings > Actions > Runners), then set
the repo variable OPS_RUNNER to `carma-ci`. CI and deploy jobs stay on GitHub's runners. iOS builds stay on xcode-27/macos.
