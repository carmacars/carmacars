# Engineering rules

Release 35 (security audit). The rules every change to CarmaCars follows, whoever writes it: a person, Claude Code or a
helper agent. They come from this repository's own audit and from current guidance on the usual faults of AI-assisted
("vibe") coding: missing database access control (row-level security left off is the most common critical finding in
apps built that way), permissive defaults, secrets in client code, code accepted without running the checks, tests that
are skipped or retried until green, duplicated logic, dead code, and fixes that edit history instead of adding to it.

Each rule says how it is enforced. "Test" means it fails CI; "review" means nothing checks it automatically yet.

## Security

| Rule | Enforced by |
| --- | --- |
| Every table in `public` and `app` has row-level security. A new table also gets the `admin_all` policy and nothing for `anon` or `PUBLIC`. | Test: `supabase/tests/99_r35sec_security.sql`, `04_rls.sql` |
| No policy applies to `anon` or `PUBLIC`; no insert, update or delete policy is a plain `true`. | Test: `99_r35sec_security.sql`, `99_r48sec_security.sql` |
| The anonymous role reads one relation (`public_vehicle_listings`) and writes none; browser roles have nothing in `app` except reading their own rate limit hits. | Test: `99_r35sec_security.sql`, `04_rls.sql` |
| Every view a browser session reads is `security_barrier` (or `security_invoker`). | Test: `99_r35sec_security.sql` |
| Every `SECURITY DEFINER` function sets `search_path` with `pg_temp` last (`set search_path = public, app, pg_temp`; r48 audit). None is executable by `PUBLIC`: end each migration by revoking from `public, anon, authenticated` and granting `service_role` (and a browser role only on purpose). PostgreSQL grants execute to `PUBLIC` by default, and `alter default privileges in schema ...` cannot take that away. | Test: `99_r35sec_security.sql` |
| The door allow-list: the functions the API serves to a visitor, and the ones it adds for a signed-in session, are listed in the test. Adding one is a decision, with its reason in the migration. Staff, owners and investors go through `public.door` from the server only. | Test: `99_r35sec_security.sql` (names any extra function) |
| A new door call is a branch added in place to `app.door` (`pg_temp.door_add`, 7050), never a new `door_preNNNN` wrapper: each wrapper is a stack frame, and the assistant's Confirm runs the door inside the door (Dec 13: 369 wrappers passed the 2 MB stack limit). | Test: `60_usage_guard_assistant.sql` (Confirm: it runs) |
| A visitor-callable function that writes checks `app.public_rate_check` (or is token-gated). | Test: `99_r35sec_security.sql` |
| Business rules and role checks live in the database; the UI only mirrors them. Every rule has a DB test, role checks included. | Review; DB tests per release |
| The service role key, the database driver and every secret stay on the server: server modules import `server-only`; `postgres` is imported only through `src/lib/db/repo.ts`; only `NEXT_PUBLIC_*` values reach the browser and none of them is a secret. | Lint: `no-restricted-imports`; build fails on `server-only` in a client bundle |
| Every write (POST, PUT, PATCH, DELETE, server actions included) from another site is refused before the app runs. Senders that sign their requests (webhooks, jobs, tracker, OAuth and MCP, one-click unsubscribe) are listed in `SIGNED_SENDER_PREFIXES` and must verify their own signature or bearer token in constant time. | Unit test: `src/lib/security/request-guard.test.ts` |
| Webhooks verify the provider's signature on the raw body, with a time tolerance, and fail closed without a secret (Stripe, Quo, Twilio, Supabase's SMS hook, the tracker). | Unit tests per provider |
| Uploads: the size is capped, the type is read from the file's bytes (`src/lib/file-sniff.ts`), never from its name or the browser's claim, and the storage key is built by the server (ids and random UUIDs), never from user input. | Review; `file-sniff.test.ts` |
| Return paths (`next=`) go through `safeNext` (relative paths only); outside redirects only to a fixed allow-list (OAuth: claude.ai and loopback). | Review |
| Security headers come from `src/lib/security/csp.ts` on every response: CSP with a per-response nonce, HSTS with preload, `frame-ancestors 'none'` (the partner widget alone may be framed), `nosniff`, referrer policy, permissions policy. | Review; e2e header checks |
| No personal data in URLs or logs: logs carry ids and masked text (`maskPersonal`), never emails, phone numbers or bodies. | Lint: `no-console` allows only `warn` and `error`; review |
| No string is ever run as code. | Lint: `no-eval`, `no-implied-eval`, `no-new-func` |
| Dependencies: `npm audit --omit=dev` has no high or critical finding at release time; a finding is fixed by upgrading, or mitigated and listed in the release notes. Only packages that exist and are maintained are added (check the registry page before adding a name an assistant suggested). | Review at each release |

## Database and migrations

| Rule | Enforced by |
| --- | --- |
| Migrations are history: once on `main`, a migration is never edited, renamed or removed. A fix is a new migration. The one exception is a fold (REQ-1378): `scripts/squash-migrations.mjs` replaces every migration up to a number that is live by the baseline (`0001_baseline_schema.sql`, `0002_baseline_data.sql`, `0003_baseline_rules.sql`) and lists them in `supabase/migrations-folded.txt`. The baseline builds test databases only; the live one never runs it, the deploy stops if its history lacks a folded migration, and a new server is restored from a backup. The old text is in git history. | CI: `scripts/check-migrations.mjs` |
| No real person's email address or phone number, and no company owner's name, in the repository: made-up people use `name@example.test` and 555 numbers, a migration finds one person by id, and a person in a note is `[person N]` or their role (the owner, the co-owner) (REQ-1382). | CI: `scripts/check-personal-details.mjs` |
| Migration file names are `NNNN_lower_snake.sql` with a number no other file uses; each helper works in its own number range. | CI: `scripts/check-migrations.mjs` |
| `web/src/lib/db/types.ts` is generated (`npm run db:types`), never edited by hand. | CI: regenerates and fails on a diff |
| A migration never reads back a column default of `program_settings`, nor inserts a row by a few columns: the live table keeps none (`scripts/deploy/settings-defaults.sql`, REQ-1059). | CI: `scripts/check-migrations.mjs` |
| In a migration, what locks a table that exists already (`alter table`, `drop trigger`, a policy) comes last; updates, deletes and guide sections go before it, or in the next file when they need the change. The table stays locked until the file ends, and pages wait (REQ-1059, Dec 24). | CI: `scripts/check-migrations.mjs` |
| Our own counts on the live database (vps-ops, a diagnosis) never slow the site: `docker exec -e PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=5s -c max_parallel_workers_per_gather=0"`, one query at a time, and not while a deploy runs. A count that needs longer reads a smaller window (REQ-1059, Dec 23). | Review |
| Every join-path foreign key has an index. Columns that only record who acted (`created_by`, `approved_by` and the like) are exempt. | Test: `99_r35sec_security.sql` (names any missing) |
| Lists read in one query, never one query per row (no N+1). A page that needs several reads makes them in parallel, and a read asked twice in one render is cached for the request (`door()` does this). | Review |
| Prices, fees, thresholds, limits and wording an Admin may change are Program settings (or settings tables), never constants in code. Constants in code are for facts that cannot change (a file signature, a unit). | Review |

## Code

| Rule | Enforced by |
| --- | --- |
| Run the checks before calling work done: type check, lint, unit tests, and the DB suite for SQL changes. "It should work" is not done. | CI on every push |
| No dead code: a component or module nothing imports is deleted, not left "for later" (git keeps it). | Review (r35 removed five) |
| One implementation of a rule: before writing a helper, search for the one that exists (`file-sniff`, `safeNext`, `money`, `clock`). Copies drift: the upload checks had grown nine variants, some reading two bytes, some four. | Review |
| Fake adapters (payments, email, phone) load only where they are used, by a dynamic `import()`, so they never reach the production Worker. | Review |
| Keep components small enough to read: a file over about 600 lines is split by screen or section when it is next changed. | Review |
| Commits are one change each, with a message that says what and why; no unrelated refactor inside a fix. | Review |
| APP+WEB (REQ-844, Dec 7): a change to a page or a portal screen changes the native app (apps/carmacars-native) in the same branch, and the words live once (web/src/features/site-pages/copy.ts or the mobile API) for both. The app never opens the website for a screen it should have. | docs/apps/parity.md, review |

## What's new (REQ-1042)

| Rule | Enforced by |
| --- | --- |
| A change note (docs/changes) for anything a person sees ends with `## For staff`, `## For admins`, `## For owners`, `## For renters`, `## For investors` or `## For partners`: `- ` lines in plain words, no long dashes, no customer details. Those lines are the What's new pop-up (one release a day) and the post to the Team WhatsApp group after the deploy. A note without them adds nothing to either. Run `node web/scripts/whats-new.mjs` and commit web/src/generated/whats-new.json. | Review; `node web/scripts/whats-new.mjs --check` in the build |

## Tests

| Rule | Enforced by |
| --- | --- |
| Tests assert behaviour a person or the database would notice (what is shown, refused, stored, charged), not how the code is written. | Review |
| No focused test (`test.only`) is committed. | Lint (`no-restricted-properties`) and Playwright `forbidOnly` in CI |
| An e2e spec that writes files the local server must serve puts them in `.local-storage` (what `serve.mjs` serves), never `public/_local`. Database test fixture labels belong to one test file each. | Review; `scripts/check-test-fixtures.mjs` |
| A test is skipped only for a project it does not apply to (a mouse test on the phone width), never because it fails. | Review |
| A flaky test is fixed at its root cause, not retried or slowed down. CI retries once, and a test that passed only on its retry is reported as flaky and treated as a failure to fix. Wait for a condition (`expect.poll`, an element's state, animations finished), never for a fixed time. | Review |
| Test data uses `example.test` addresses and made-up names; no real person, key, policy or account number. The repository is public. | Review |

## Removed pages (REQ-858)

The owner, Dec 11 2026: "Make sure that's done every single time from now on."

| Rule | Enforced by |
| --- | --- |
| A removed, merged or cut public page never just answers 404 or 410: it answers one permanent redirect (301, or 308 from a Next page) to its closest live page (the same page family one level up: the term at the country or province, the model page of a vehicle). 410 stays only when no relevant live page exists. | Test: `web/src/lib/edge/scraper-guard.test.ts` (REQ-858) |
| One hop only: a redirect target is never itself a removed or redirected page. | Test: `web/src/lib/edge/scraper-guard.test.ts` (REQ-858) |
| No sitemap lists a redirected or removed address. | Live check after each deploy: `web/scripts/verify-live.mjs` (`sitemap_page_moved`) |
| The same rule holds on every other build of the owner (shared kit rules). | Review |

## Worker size

The Worker's server bundle has a budget (`web/scripts/worker-size.mjs`, 50 MiB). Before adding a dependency to server code,
check its size; heavy libraries used by one route load with a dynamic `import()`. The r35 measurement (esbuild metafile
of the Nov 9 build): of 40.5 MiB, 30.7 MiB are Turbopack's server chunks, and 16.3 MiB of those are second and later
copies of the same modules compiled into each route's chunks. Removing that duplication is the large win (see
`docs/releases/r35.md`, security audit).

## Class and id names ad blockers hide (REQ-1126)

Ad blockers (EasyList, uBlock) hide any element whose class or id is an ad name. Admin and staff pages once used the prefix
`ad-` and looked blank in a browser with an ad blocker, although the data loaded. Never start a class or id name with `ad`,
`ads`, `advert`, `sponsor`, `banner` or `promo`. The admin prefix is `adm-`. `web/tests/lint/filter-safe.mjs` (part of
`npm run lint`) fails on these names. A branch made before the rename: run it with `--fix`, regenerate `css.gen.ts`
(`apps/carmacars-native/scripts/css-native.mjs`), commit, then merge.

## Standing owner rules (REQ-113, REQ-120, REQ-226, REQ-410, REQ-441, REQ-533)

- Every CarmaCars change is also built into each of the owner's other builds (REQ-120).
- Keep the scroll position: a tab, filter or same-page button never jumps the page to the top, in every portal (REQ-410).
- No page is wider than the screen at 375 and 390 px, with menus, chat and boxes open; pinch-zoom in stays allowed (REQ-441).
- The Quo call setup adds no recording notice for callers; do not change it (REQ-533).
- Browser work: use the CarmaCars Chrome profile for CarmaCars work, open your own tab, and close every tab you opened as soon as you are done with it (REQ-113).
- Every merch and promo item (pens, caps, stickers, air fresheners, labels, business cards, plate frames) is ordered for CarmaCars and every supplier message about it is signed as CarmaCars, never another brand (REQ-226).
