# How CarmaCars is tested (REQ-789, Dec 6 2026)

the owner, Dec 6: "U need to implement in the cicd, an ai code review to do all testing and fix them all before deployment.
The test suite is also insane, u need to cut it down a lot and make sure only the mandatory rules. The whole testing
process needs a thorough review"

## 1. Review: what was wrong

Measured on train 2 (release/train2, Dec 5 03:36 to Dec 6 03:04 UTC) and its deploy run 47597212231.

| Finding | Evidence |
| --- | --- |
| 70 CI runs on one train in 24 hours, 37 of them full runs started by hand. Every full run found a few new failures. | GitHub runs list for release/train2 |
| One full run used 600 runner minutes and took 50 minutes: 16 browser jobs of 25 to 49 minutes, the database base 14 minutes, 6 slices up to 14 minutes. | jobs of run 47597212231 |
| In the browser jobs, the page crawls, link check, copy lint and SEO audit took 5 to 30 minutes each, more than the browser tests themselves. | step times of run 47597212231 (crawl va_cs 30 min, anon 24, va_finance 23, va_fleet 21) |
| The failures that kept the train red were mostly in specs that guard no money, access or data: SEO coverage (30 failures across runs), vehicle pages (29), view-as (18), local SEO (15), pull to refresh (10), ads, portal design, motion. | project files train2/e2e-failures-run*.txt |
| The suite had grown to 597 browser tests in 206 specs, 21,429 database checks in 610 files and 3,035 unit tests in 529 files. A test was added for every feature, including games, academy, townhall, marketing, SEO pages and page design, and nothing ever removed one. | counts on a72cf429 |
| Many database base files (00_ to 98_) leave data that later files silently depend on (for example, 48_discount_games cleared events left by 43_rates_form_sample_delete). Removing an unrelated test could break an unrelated suite. Since Dec 25 (REQ-1387) only files 01 to 11 share a database; every other file has its own copy. | local base run, Dec 6 |
| When a run went red, a person or a thread read the logs, fixed, pushed and started the 50-minute run again. Nobody fixed reds automatically. | train 2 history |

## 2. What is tested now

A test stays only if it guards one of these. Everything else was removed (git keeps it).

1. Money: prices, fees, tax, deposits, refunds, payouts, statements, invoices, debits, e-Transfer, card providers, insurer
   money, tips, gift cards, wallet, commissions.
2. Security and privacy: row-level security, definer functions, grants, the door allow-list, roles, contact guard
   (REQ-613), no owner names, test accounts, passkeys, two-step sign-in, activity log, call recordings.
3. Migrations and data integrity: every migration applied to a fresh database, generated types, self-heal, required
   settings, the outbox.
4. Sign-in and roles: every portal refuses the wrong person; view-as is read only.
5. Owner rules on money and agreements: owner terms, exit terms, Schedule A override, statements permanent, owner
   visibility.
6. Critical flows: request to book, offer, pay (e-Transfer box while cards are off), sign (renter, owner, returning
   renter, phone), handover and return, staff call (caller pop-up, call screen, extensions, Quo webhook alert).

| Suite | Before | After | Run time |
| --- | --- | --- | --- |
| Browser (e2e) | 206 specs, 597 tests, 16 jobs of 25 to 49 min (page audits included) | 30 specs, 91 tests, 4 jobs | before: 520 job minutes a run; after: estimated 12 to 15 min a job |
| Database release files (99_) | 500 files | 204 files | 2,833 s before, 1,034 s after |
| Database base files (00_ to 98_) | 110 files | 70 files | local base phase with every migration: 11 min 45 s |
| Database checks run | 21,883 (CI run 47597212231) | 11,254 (local, 0 failed) | release files locally: 2 min 32 s, each on its own database (Dec 25) |
| Unit | 529 files, 3,155 tests (1 min 10 s locally) | 390 files, 2,292 tests | 54 s locally |
| Page audits (crawl every role, links, copy, SEO) | in every deploy run | nightly report, audits.yml | not on the deploy path |

The browser specs kept: auth, signin, signup, oauth-signin, phone-signin, phone (SMS hook), admin, portal, staff, owner,
request, offers-and-rentals, send-offer-flow, handover-signing-licence, sign-on-phone, signed-pdf-signature,
returning-renter-sign, owner-signing, card-off, deposit-guard, req294-pay-box, booking-money-panels, debit,
finance-invoices-record, caller-popup, r50h2-call-screen, mcp-connector, mobile-api, stale-on-error, audit (consent and
unsubscribe).

119 requirements named a test that is now retired; docs/owner/requirements.md marks each as "retired by REQ-789 (file)".
Requirements whose only test was retired and that touch money or booking kept their test instead (99_r50h2_hotfix,
99_r50h2_winter_tire, 99_req511_sales_walk, finance-invoices-record).

Budget (scripts/check-test-budget.mjs, in the fast job and branch-check): 32 browser specs, 100 browser tests, 215
database release files, 400 unit files. To add a test over budget, merge it into an existing file or remove one that
guards less.

### Every change ships with a test (REQ-937, Dec 12 2026)

the owner, Dec 7: "why r u regressing? this is becoming more and more buggy". Each change (the commits that name one REQ, or one
commit with none) that touches code also touches a test that fails without it. A change of a kind section 2 gives no test
(wording, layout, style, SEO, docs, CI, tooling) says so in a commit message line: `Test: none (layout) the card padding`.
`node scripts/check-change-has-test.mjs --base <train base>` checks it in scripts/train-precheck.sh and branch-check.yml.
Generated files (requirements board, database types, schema marker) do not count. Commits before Dec 12 05:00 UTC are not judged.

## 3. The AI review and AI fix (ci.yml)

Choice: the Claude Code GitHub Action (anthropics/claude-code-action, pinned to v1.0.296) on the owner's Claude subscription
through an OAuth token, not the server's own model. Cost: no API bill; each review or fix uses the subscription's usage
limits (a review is a few minutes of Sonnet; a fix can be up to about an hour). The server's own model was rejected: it
runs on the production server (a CI job there competes with the live site), and it cannot read a codebase this size,
run tests and fix them reliably. The site itself still has no Claude key (REQ-681, REQ-732): the token lives only in
GitHub Actions secrets and is used only by CI.

- ai-review: runs beside the tests on every push and Run workflow on main, r50-hotfix2 and release/**. It reviews the
  commits since the last reviewed one (tag ai-reviewed/<branch>) against docs/engineering-rules.md for bugs, security,
  privacy, money and migration faults, and fixes the sure ones with a test. A pushed fix stops the run and starts it
  again on the fixed head; a sure defect it cannot fix fails the job, and the deploy waits.
- ai-fix: after the tests, only when fast, the database suite or the browser suite failed. It reads the failed logs,
  fixes the cause (code, or a test out of date with an intended change), re-runs only what failed, pushes and starts the
  same run again (a deploy run again deploys when green). At most 3 AI commits in a row; then the run stays red for a
  person.
- Who can push: the AI jobs have a read-only token, so Claude cannot push. Separate jobs (ai-review-push, ai-fix-push,
  .github/actions/ai-push) take the AI's commits as a git bundle, check them with scripts/ai-guard.sh as it is in the
  tested commit (the AI's copy never runs), push without force and start the run again with all the same inputs.
- The guard refuses every AI commit when one breaks a rule: no change to .github, scripts, infra, package and config
  files, test helpers, CLAUDE.md, the engineering rules, this file or docs/owner; no test deleted, skipped or focused; no
  existing migration changed; every commit carries the AI-Fix: trailer (the 3-in-a-row cap counts it); at most 20
  commits. The AI never changes a money, security or privacy rule to make a test pass: it reports the conflict.
- If Claude cannot run (secret expired, usage limit), the jobs warn and the tests alone gate the deploy. A review that
  ran but wrote no report fails, so the deploy waits.
- Remaining risk, accepted: Claude reads CI logs and commit text written by people and threads with write access. A
  crafted text could try to make it misuse the OAuth token in its own job; the token can only spend subscription usage,
  and the owner can revoke it in claude.ai at any time.
- Not on pull requests: a fork's code never meets the token. Without the secret both jobs pass with a notice.

Owner step (once): on his laptop, run `claude setup-token`, then add the token as the repository secret
CLAUDE_CODE_OAUTH_TOKEN (GitHub, carmacars/carmacars, Settings, Secrets and variables, Actions, New repository secret).
Optional repository variables AI_REVIEW_MODEL and AI_FIX_MODEL choose the model (default claude-sonnet-5-5).

## 4. The order of checks now

1. A thread runs scripts/preflight.sh (REQ-783) on its branch merged with the train.
2. Push to the train: fast (about 6 min), the database suite and the AI review run.
3. Run workflow deploy=true: fast, database, 6 browser jobs on one build, AI review; if red, AI fix and the run starts again; when
   green, deploy.
4. Every night: nightly.yml runs the full suite; audits.yml crawls a third of the pages (each one twice a week, by role) and runs the link, copy and
   SEO audits as a report.

## 5. Proof

See the REQ-789 change record (docs/changes/2026-12-06-test-rework.md) for the local runs on this branch.
