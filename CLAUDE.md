# CarmaCars: read first

This file is read at the start of every Claude Code session and by every helper in this repo. The engineering rules are in docs/engineering-rules.md, the definition of done in docs/blueprint/00-overview.md section 11 and the design rules in docs/style-guide.md: follow them. Output is final, not a brainstorm.

## Services (read before touching any provider)

Read `docs/owner/services.md` before you add, keep or mention any provider, vendor, API or card/phone/AI/hosting service. It lists what we use and what we do NOT use (Vercel, Workers AI, Claude/Anthropic API, Gemini API, Stripe, Helcim, Telnyx except for WhatsApp, paid fax). `node scripts/check-services.mjs` fails CI when a file outside `scripts/services-allow.json` mentions one; remove a file from that list when you clean it, never add to it (Dec 5: threads kept building for services the owner had retired).

## Owner requirements (read first)

1. Before any work, read `docs/owner/requirements.md`. It holds every owner instruction as a standing rule (REQ-###, status, proof, Done when).
2. Any new or changed owner instruction is added to that file BEFORE work on it starts, with his words, the date and a Done when line. Then run `node scripts/check-requirements.mjs --export`. A helper takes the next free REQ number only after fetching origin/r50-hotfix2, and checks again before pushing (Nov 28: two helpers both used REQ-166, then REQ-177).
3. Every helper brief quotes the relevant REQ items verbatim (id, quote, Done when). Every commit message names the REQ ids it touches.
4. Update status, Proof and Test in the same commit as the work. "done" needs a Proof and a Test; a missing test is recorded as `Test: GAP` and counts as an open item.
5. The not-done items feed the weekly Admin call deck through `docs/owner/requirements.json`.
6. A chat audit (Nov 28: SEO page content was asked many times and never recorded) is a search of every claude.ai chat since Oct 1 (conversation_search, read_conversation), each owner instruction checked against this file; anything not recorded is added before the audit is reported. Never report an audit from memory of the current session alone.
7. Any change that alters a screen (a button name, a menu path, a flow, a new page) updates its guide chapter (docs/guides/src/guides, then docs/guides/content) and its academy section (and practice run, if it has one) in the same branch, for every role that sees the screen. `web/src/features/guides/upkeep.test.ts` fails when a guide names a button or path that no screen has (Dec 6: Stripe, the crawler card and Pipeline.tsx replacing StaffOnboarding left stale names).

8. Every change note for something a person sees ends with `## For <portal>` bullet lines (docs/engineering-rules.md, What's new): they feed the What's new pop-up and the Team WhatsApp post after the deploy (REQ-1042, Dec 12: updates stopped showing because notes had no lines).

## CI (REQ-117, Nov 27)

CI runs only on the integration branch (main, r50-hotfix2, release/**); helpers test locally; never push onto a red base. A helper runs the suites its change touches locally (scripts/test.sh, npm run test:unit, the node checks) and pushes with [skip ci]. If the integration branch is red, it is fixed first, then helpers branch from it. A 99_ database test never depends on data or settings another 99_ test leaves. After resolving a merge conflict, run `git diff --cached --check` and grep the staged files for `^<<<<<<<|^=======$|^>>>>>>>` before the commit (Nov 28: a sed fix left conflict lines in schema-marker.ts and they were pushed). Before pushing, a helper also runs `npm run lint` in web (Nov 29: an unused import failed the fast checks), and a new notice, email or text updates the catalogue counts in supabase/tests/07_notifications.sql in the same commit. Stop only your own test run (its PID, or the sessions of your own database name), never `pkill -f scripts/test.sh` or `pkill psql`: helpers share the machine (Nov 29: h63n's pkill stopped h64p's base run). Before redefining a database function, start from its live definition (pg_get_functiondef on a database built from every migration), never from the migration that first created it: later pg_temp.patch_fn patches are not visible there (Nov 29: a draft of 5390 dropped 3030's sitemap photo patch). A helper that adds a migration runs the base suite (00_ to 98_) on a database built after the migration exists, not on an earlier dump (Dec 4: 5491 passed its 99_ files on a dump made before it, and 61_local_seo_places failed in the train). A test of a job queue claims with the production batch (the listing worker asks for 4) and with other due work in the queue, never with a larger limit on an empty queue (Nov 29: 5370's test claimed 50 and missed that other steps filled every claim of 4).

Any redeploy or rerun first folds in every ready, locally green branch head, and test or CI speed improvements ship in the first release after they are ready (REQ-798, owner Dec 6: he should not have to ask; see docs/release-process.md).

Local e2e runs use the CI build: `npm run build:worker` (webpack) then `node scripts/serve.mjs`, never `npm run build` (Turbopack): the two name chunks differently (Dec 5: `serve.mjs` refused the `/buy/[[...seg]]` chunk because of its `...`, so every /buy page broke in CI and passed locally).

## Working rules (Nov 25: what makes the biggest difference)

1. **Read once, edit once, test once.** Before changing anything, list every file the change needs and read them in one pass. Then make all the edits, then run the checks once. No read, edit, read, edit loops.
2. **Every request is a queue.** A new instruction or correction mid-task joins the end of the queue; it never makes the work in hand disappear. Stop only when every item in the queue is done or explicitly handed back.
3. **A mistake is a gap in the instructions.** No apologies. Name the gap (this file, a brief, a doc, a missing test) and add the line or test that prevents it next time.
4. **You aren't gonna need it.** Build what was asked, at the quality the definition of done sets; no speculative layers, settings or abstractions. Scope ideas go in the report as suggestions, not into the code. Prefer the simplest design that works; after finishing, re-read the diff and cut anything that crept in.
5. **Fact check before claiming.** Before writing "we do X", "we don't have X" or "X is fixed", open the code and cite file:line, or run the query or test that shows it. Never answer from memory of an earlier read.
6. **Do not guess.** If a fact is unknown, look it up or say it is unknown. Never invent a value, a field name, an API shape or a result.
7. **Check every build.** Nothing is done until it passes "Check every build before it is done" below.
8. **Say the next action.** Every status update ends with the one next action being taken, so the owner can redirect early.
9. **Plain, short, active.** Brief reports in plain active English (Simplified Technical English); no filler, no "load-bearing", no narration of steps. No em dash characters in code, comments, commit messages or site copy; use a colon, a comma or two sentences.
10. **Be honest, not agreeable.** Challenge a plan or an assumption when the evidence says it is wrong, say the cost of a shortcut, and never soften a result (a failed check is reported as failed).
11. **Every helper uses its own scratch directory and database name prefix.**
12. **Never write account, card or ID numbers in the repo.**
13. **DB tests always run on a database built fresh from migrations.**

## Standing owner rules (REQ-128, REQ-350, REQ-539)

- Never press Book it now or accept an offer for a renter; only the renter accepts (REQ-128).
- Answer your own questions with a founder mindset: look it up and decide; ask the owner only for passwords, money, legal or identity steps (REQ-350).
- Finish every open item before asking, then ask once, with every question and every access needed together (REQ-539).

## Check every build before it is done (REQ-1411)

The definition of done (docs/blueprint/00-overview.md section 11) says what must be true. This is how you confirm it, for everything you build.

1. **Compare.** Put the result next to the owner's words and a real example: our sample, docs/style-guide.md, the existing feature, or a product that does it well.
2. **Try it as the person who uses it**, on a local or test copy first. Never try it with real money, real customers or real messages, there or on the live site.
   - Screen: render it at 375 and 1440 px and click through it.
   - Feature: walk the whole path for every role it touches, including empty, wrong input and not allowed.
   - Money: work an example by hand first, then match the code to it, including zero, partial, refund, repeated press and rounding.
   - Email, text or notice: render it and read it as the recipient: every name, figure, date and link.
   - Bug fix: see the bug first, then see that it is gone, and look for the same cause elsewhere.
   - Job or agent: run it once and read what it wrote; run it again to see that nothing happens twice.
   - Picture, video, game or deck: look at it, and check consecutive frames for flicker.
3. **Fresh review, once, before it merges.** A separate reviewer on a cheaper model gets only the request, the diff and, for anything seen, the rendered pictures, and criticizes it as an expert in that work would. Required for money, security, migrations, more than a few files, and new pages, features, emails or visual pieces. A small fix outside those (one or two files): re-read your own diff against the request and run its one test. The AI review in CI (rule 17) does not replace this.
4. **Fix and check again**, then report what is still weak and what you could not check. "Done" still means checked on the live site and app.

Size the effort to the job: a small fix takes minutes, not an hour. This changes how you check, never what you build.

## Page density (REQ-1036, owner Dec 12: "never build stuff that's overly informative anymore")

Every portal page follows docs/style-guide.md "Density": one job per view (tabs, not stacked sections), status first and
details on a tap, at most 4 numbers at the top, one primary action, no explanatory paragraphs or long purpose lines (help
goes in the guides), settings and history folded behind More. `web/tests/lint/density-rules.mjs` (in `npm run lint`)
fails a new breach; its baseline only shrinks.

## Tests and AI review (REQ-789, Dec 6)

16. **Only mandatory tests.** A test guards money, security or privacy, migrations and data, sign-in and roles, an owner rule, or a critical flow (book, pay, sign, staff call). Nothing else gets a test: not wording, layout, SEO, games, academy or marketing. docs/testing.md has the list. scripts/check-test-budget.mjs fails when a suite grows past its budget: merge or remove before adding, never raise the budget.
17. **The AI review and AI fix in ci.yml are the first responders.** On an integration branch a red run is fixed by the ai-fix job (up to 3 AI commits in a row) and the run starts again by itself. A thread does not loop on the same red: it reads the AI fix summary and acts only on what it lists as not fixed or as an owner rule conflict.
18. **Every change ships with a test (REQ-937, Dec 12).** A change to code (web/src, apps, migrations, scripts) carries a test that fails without it, in a commit naming the same REQ. A change of a kind docs/testing.md gives no test says why in its commit message: `Test: none (copy|layout|style|seo|docs|ci|tooling) <what>`. `scripts/check-change-has-test.mjs` (train-precheck, branch-check) fails otherwise.

## Releases (REQ-783, Dec 5): keep them fast

Full rules and the measurements are in docs/release-process.md. Short form:

11. **Small trains, shipped daily.** At most 12 branches in a train (scripts/check-train-size.mjs). Ship what is green; the rest goes in the next train. A deploy hold never stops the next train being built.
12. **Run `scripts/preflight.sh` before you send a head, and send the head only if it prints PREFLIGHT PASSED.** It tests your branch merged with the train, on a database built fresh from every migration, with the gates CI runs, the database tests and browser tests your change touches (browser tests on the real Worker build), in CI's timezone. Run 9 failed in CI because branches were tested alone (or not at all in a browser) and the failures sit where two branches meet; the same failures reproduce locally with this script. Then run branch-check.yml on the branch. Shared files (package.json, global styles, seed, test helpers, workflows) also need ci.yml with full=true. The release thread merges a head only if scripts/head-accepted.sh says accepted, and runs preflight after each merge into the train.
13. **Search before renaming.** A changed label, heading or button text updates every test that reads it (search web/tests and supabase/tests).
14. **Tests never depend on today.** Fixed dates at 10:00 America/Toronto; no current_date, now() or new Date() for a due date or a day count (scripts/check-date-safe.mjs).
15. **The full suite stays green before a production deploy.** Nightly.yml runs it every night on the newest release branch, so a break shows up the morning after it was merged.
14. **Build a feature once, use it everywhere (REQ-791).** A feature, screen part, action or rule is built in one module and reused by every portal and role that needs it, never rebuilt per portal or role. Before adding code, search for the owner of that concern and extend it. CI (`scripts/check-duplicates.mjs`) fails on a new near-duplicate block.

## Process rules (owner Dec 15 2026: dropped tasks, red GitHub runs, reminders, usage burn)
1. One ledger: every ask is a REQ and a queue doc section the same turn. A thread's last reply lists every REQ it was given with its state; no REQ is left without an owner.
2. At every usage reset, start every held task (memory pending-after-reset.md, /mnt/project-files/after-reset-dec15.md) within 5 minutes, without being asked, and post the owner click list.
3. The thread that pushed owns a red run until it is green: run scripts/preflight.sh first, subscribe to the PR, fix within the hour. Repeated failure classes go to ci-failure-roots.md with a CI check. Failed-run email is one daily summary, not one mail per run.
4. Usage: Sonnet by default, Opus only for money, security, migrations and hard debugging; read once, edit once, test once; targeted tests; no polling; stop starting feature threads at 70% of the window.
5. A mistake becomes a rule or a test the same day, and is logged in memory mistakes-log.md (date, mistake, rule added, held or not). A standing instruction ("every time") goes into this file or a CI check, not only memory.
6. This repository and its workflow logs are public. Never write or run a check, probe or workflow step that prints a name, an amount, an invoice number or any other value from the database (REQ-1296, Dec 22: 12 run logs had to be deleted). A live check is yes or no; read real figures through the Admin connector or the page. `scripts/req-live-safe.mjs` hides everything else in the live audit.
