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

## Still open (named, not hidden)
- Detect database test order leaks before the train: run the database suite in CI order on every branch that touches `supabase/tests`.
- Build the site once per run and hand the build to the e2e jobs; today a build failure turns 12 jobs red.
- `/cars` TBT over 200 ms and the partner photos already stored large (bucket `vehicle-public/partners`).

## Added in the second pass (Dec 12 11:30Z)
- e2e cascade: a stack that fails to build or start now fails each e2e job once (the full-stack step) and says so; the e2e, emails and SEO steps are skipped instead of failing three more times (`steps.stack.outcome` in ci.yml).
