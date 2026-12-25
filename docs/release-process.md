# How a CarmaCars release ships (REQ-783)

the owner, Dec 5: "Fix how long this is taking permanently".

## What went wrong in train 2

41 branches were merged into release/train2 and the first full run happened at the end. Run 9 then showed 108
database failures and about 100 browser failures. The deploy slipped by hours while the owner waited. The numbers below come from
GitHub runs 47477713415, 47485059087 and 47496761329 (Dec 5).

| Where the time went | Evidence |
| --- | --- |
| Each of the 16 browser jobs ran 25 to 53 minutes, so one full run took 40 to 60 minutes | job durations of the three runs |
| The browser jobs started even when the 20-second text check had failed, so a typo cost 40 minutes of 16 jobs | run 47485059087: `fast` failed in 19 s, e2e jobs ran 25 to 46 min |
| The database base (every migration, base tests) took 16 to 21 minutes, then the 6 slices took 1 to 20 more | db base 15.9 to 20.7 min, slices up to 20 min |
| Each full run found new failures, so there were 9+ runs on the train | run numbers 2342 to 2367 on Dec 5 |
| Failures were not ours to find early: wording changed by other branches, vehicle pages 500, tests that depend on the date | project files train2/e2e-failures-run3.md, db-failures-run9.txt |

The cause is not the machines. A giant train finds every break at once, at the end, when no one can tell which branch caused it.

## Why tests passed for threads and failed in CI (Dec 5, measured)

the owner: "your tests only fail when they're running through the CI". Reproduced on the train 2 head (5b1773a23), on this
repo's own tooling:

- Database: with a fresh database from all 1120 migrations, the base files passed in 22 minutes and the 99_ files named in
  run 9 gave 35 failed assertions locally. 29 of the 32 failed assertions in the CI file reproduce by name; the rest are the
  same files with a different count. So these failures are not CI quirks. They were never run on the merged head.
- Browser: the same head on the real Worker build fails vehicle-pages and seo-coverage locally (14 failed in the two files,
  phone width), the same specs that fail in CI.
- Why nobody saw it before CI: (1) threads tested their branch alone, and the failures are between branches (one branch's
  test against another branch's code, for example sales offer rules against the Sales walk test); (2) the browser tests need
  a local stack and a Worker build (about 8 minutes the first time here), so threads skipped them and the first browser run
  of the train was the CI run; (3) tests that read today's date pass on the day they are written and fail later (owner money
  cut-off tests, statements permanent); (4) the rule "targeted tests per thread" had no definition of targeted, so it meant
  only the files the thread wrote.

`scripts/preflight.sh` closes (1), (2) and (4): it merges the train head into a throwaway copy of the branch, builds the database
fresh, runs the CI gates, the touched database tests and the touched browser tests on the real build. The date check closes (3).

## The rules

1. **Small trains, shipped daily.** A train is at most 12 branches (`scripts/check-train-size.mjs`, enforced on every
   release/* push; release/train2 is the one exception). Ship what is green now. Anything not ready waits for the next
   train, which starts the same day. A deploy hold never holds the build of the next train.
2. **A branch is accepted only after its own gate.** Before a thread sends its head, it runs `scripts/preflight.sh` (PREFLIGHT PASSED), then `branch-check.yml` on its
   branch (`gh workflow run branch-check.yml --ref <branch> -f base=<train or main>`). It runs the text, migration, date-safe
   and notification checks, lint, types and unit tests, then only the database tests and browser tests the change touches
   (`scripts/affected-tests.mjs`). When it touches a shared file it says so, and the thread runs ci.yml with full=true
   instead. The deploy thread merges a head only when `scripts/head-accepted.sh <branch>` says accepted.
   A branch that changes what a visitor is served from memory (`web/scripts/vps-server.mjs`, `web/src/lib/edge/page-cache.ts`,
   `web/src/lib/platform/node-edge.ts`, the shared reads) also runs signin.spec.ts and admin.spec.ts
   (`scripts/preflight.sh` serves the build the server runs, and so does ci.yml since REQ-1387).
3. **A nightly full run.** `nightly.yml` runs the full suite (no deploy) at 01:30 Toronto on the newest release/* branch. A
   break is found the morning after it was merged, by the branch that caused it.
4. **Date-safe tests.** A changed test must not depend on today's date or the clock (`scripts/check-date-safe.mjs`, run in
   `fast` and in branch-check). Use a fixed date at 10:00 America/Toronto, for example
   `(date '2026-03-10' + time '10:00') at time zone 'America/Toronto'`. A line that is safe for a reason ends with
   `date-safe: <reason>`. Old tests have 132 such lines (`node scripts/check-date-safe.mjs --all`): fix them when a test
   is touched.
5. **Wording and data in tests.** A change that renames a label, heading or button updates every test that reads it, found
   by searching `web/tests` and `supabase/tests` before the head is sent. A test never depends on rows another test leaves.
6. **Full suite green before production deploy (unchanged, the owner's rule).** The deploy run is ci.yml with deploy=true. The
   rules above make that run the confirmation, not the first look.

## What the CI changes do

- e2e waits for `fast` (cheap gates stop the 16 expensive jobs).
- e2e stops a shard after 40 failures, so a wholesale break ends in minutes.
- The base database is cached by the hash of the migrations, the base tests and test.sh: when none changed, 16 to 21
  minutes are skipped. A cache made on one branch is visible to that branch and to main, not to other branches.
- branch-check.yml runs one to three of the 16 browser jobs' worth of tests, not all.

## Dec 6: the suite cut and the AI review (REQ-789)

the owner asked for the cut on Dec 6. The browser suite is now 6 jobs of the critical flows on one shared build; page crawls, links, copy and SEO
moved to the nightly audits.yml; the AI review and AI fix jobs in ci.yml fix reds before a deploy. docs/testing.md has the
review, the before and after counts and the rules.

## Not changed on Dec 5, with the cost (superseded by REQ-789 above)

- The 16 browser jobs still take 25 to 50 minutes each, because every job builds its own stack (about 4 minutes) and runs
  1/8 of the browser tests at 2 widths plus an audit. Cutting that further needs cutting tests or runners, which the owner has not
  asked for. Next measure: the slowest shard is "crawl admin" in 6 parts, each 38 to 46 minutes.

## Standing rule: fold in every ready head (REQ-798, the owner Dec 6)

"If you're redeploying right now, then you may as well merge the other stuff in and then deploy." Any redeploy or rerun of a
release first merges every ready branch head (affected tests, a CI-order database run and a webpack e2e of the touched
screens green locally). Heads that arrive later wait for the next train. Test and CI speed improvements ship in the first
release after they are ready. The release owner names a cut-off time to the threads and merges heads as they arrive, one
integrator only. Continuous small trains (the owner Dec 6, 04:59): everything built deploys right away. Train 3 takes every ready head at its
cut-off and deploys itself when green. After that, a new train starts within 30 minutes of any head arriving, with the
fast CI (about 20 minutes), and is never held to batch with later heads. Each thread that sent a head is told what is live
the moment its train deploys.

A build-script fix that only changes how the image builds (docker build context is `web/` alone) is the one
change that may go out on its own.

## Helpers, models and usage (REQ-090, the owner Oct 24 to Nov 29)

"Run ur builds in parallel and with a bunch of agents" (Oct 24), "be a little bit mindful of when you use each model" (Nov 20),
"don't stop work" (Nov 29).

- Build in parallel: 4 or 5 helpers at once (Nov 20: "Use 4 or 5 helpers it's fine"; this replaces the Nov 1 limit of 3).
- Model split: Opus for new features, money, security, privacy and tricky debugging; Sonnet for merges, test fixes, guides,
  small bugs and routine browser checks; Haiku for trivial lookups; Fable never.
- One short report per helper. Helpers do not dispatch ci.yml; branch-check.yml is the one gate a thread runs (rule 2 above).
  One full CI run per train. Screenshots only when a look changed. New owner requests join the next train. A fresh session per
  release. No check is weakened to save usage.
- During a rush, send only done notices and click requests. Give a timeline when asked.
- Saving usage never drops work. Near the usage limit, pause helpers unless a deploy is about to finish, and resume after the
  reset.

## After-live checklist (REQ-801, the owner Dec 6)

"I shouldn't be reminding you of everything that you've said will wait until the deployment is live. You should just be doing it."

1. Every "after deploy / once live" promise is added to the release's after-live checklist (/mnt/project-files/after-live-<release>.md) the moment it is made, with an owner and the exact action.
2. The release owner runs the whole checklist the moment a deploy is live. Items owned by a live thread get a message to that thread; items with no owner are done by the release owner.
3. Only items that need the owner's hands (passwords, codes, payments, final account clicks) go to him, in one short numbered list.
4. Standing items: tell every waiting thread it is live; post the team update in the CarmaCars Team WhatsApp (web.whatsapp.com in the CarmaCars Chrome only); run the live smoke test and report it; apply data steps (resends, revives, settings, imports) through the Admin connector (preview, then confirm); dispatch post-deploy workflows (seo-data, map tiles, imports).
5. The fix library learns from every fix (REQ-196). For each production problem a release fixes by hand, the release owner either saves the fix as a playbook (Admin > Self-healing > Save as a fix on the incident: app.heal_save_fix, one action of the whitelist) or writes in the release notes one line on why no whitelisted action can repair it (a code bug, money, data only a person can judge). The site then repairs that kind of failure by itself next time (app.job_heal every minute).

## Role agents learn each day's rules (REQ-1071)
In each train run `node scripts/agent-rules-digest.mjs` and commit office-agent/briefs/recent.md: it copies the "Rule:" line of every REQ asked in the last 2 days into the role agents' brief. A rule that is lasting also goes into office-agent/briefs/rules.md (and the role's brief) by hand, with a line in office-agent/agent.test.mjs.
## Guides reach production with the deploy (REQ-1378, Dec 25)

Edit the chapter in docs/guides/src/guides, export it to docs/guides/content, and it is done: the deploy's Seed step (web/scripts/seed-guides.mjs) publishes every chapter whose text changed since its last release. No migration carries guide text (scripts/check-migrations.mjs refuses one from 7800 on). An Admin's edit on the site stays until that chapter changes in the repo; then it goes to the history, with Revert.

## From merge to live (REQ-1387, Dec 25 2026)

the owner, Dec 25: "The CI/DC has to always be good, has to always be clean and work quickly, right?"

One run of ci.yml with deploy=true does it all; nobody starts the website by hand.

| Minute (estimate until the first real run) | What runs |
| --- | --- |
| 0 | `fast`, `db-fresh` (every migration, then a database dump), `site` (one build, as the server runs it) and the AI review, side by side |
| 1 | `db-base` and `db` side by side, each on the dump; in `db` every release file runs on its own copy of it |
| 5 | 6 browser jobs and the page speed job, each starting the one build with its database |
| 11 | the database deploy, then deploy-vps.yml starts by itself (`tested=<commit>`: that build was just tested; it stops when the branch has moved on) |
| 17 | live and checked; then guides.yml and gsc.yml |

- Base files 01 to 11 run in order; 12 to 98 each on their own copy of that database. A release file (99_) that needs data of files 01 to 11
  is listed in `supabase/tests/needs-base.txt`. A file that uses what a later file makes names it near its top: `-- needs: 82_handover_signing_licence.sql`.
  Better: the test makes its own data and stays off the list. The list only shrinks.
- A browser test never fails because another company's address is down (`watch` in web/tests/e2e/helpers.ts).
- `web=false` on ci.yml deploys the database alone. deploy-vps.yml by hand still tests its own build first.
- App builds and films (apps-native.yml) wait in one line, so they never take the runners of a release.
