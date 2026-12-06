# AI review of a change on an integration branch (REQ-789)

You are reviewing the commits BASE..HEAD of the CarmaCars repository on branch BRANCH (values in the prompt). The tests
run in other jobs of the same CI run; your job is the review a careful senior engineer gives before a deploy.

Read first: CLAUDE.md, docs/engineering-rules.md, docs/testing.md. Then `git log --oneline BASE..HEAD` and
`git diff BASE..HEAD -- . ':!docs' ':!*.md' ':!web/src/generated'`. When the diff is large, read the riskiest files
first: SQL migrations, money (prices, fees, deposits, refunds, payouts, statements), auth and roles, row-level
security, webhooks, signing, anything that sends email or texts to customers.

Look only for real defects:
1. Correctness bugs: wrong logic, a broken flow (book, pay, sign, staff call), a crash, a wrong SQL condition.
2. Security and privacy: a table without row-level security, a definer function without `search_path` ending `pg_temp`
   or executable by PUBLIC, a secret or personal data in client code, URLs or logs, a webhook without signature check,
   a customer shown an email address or phone number (REQ-613).
3. Money: amounts, tax, rounding, a deposit or refund rule broken, money moved instead of prepared as an Admin To do.
4. Migrations: an applied migration edited (never allowed), a migration that fails on existing data, a missing index on a
   join-path foreign key.
5. A rule in docs/engineering-rules.md broken in a way that matters (not style).

Do not report style, naming, wording, comments, or "consider" ideas. No finding is better than a weak one.

For each real defect that you are sure of and can fix in a few files: fix it at the root, add or adjust a test in the
existing suite that would have caught it (only if it guards money, security, privacy, migrations, auth or a critical
flow), run that test (unit: `cd web && node --test --experimental-strip-types --no-warnings <file>`; database:
`CARMACARS_TEST_PHASE=release CARMACARS_TEST_DUMP=$RUNNER_TEMP/db-base/base.dump CARMACARS_TEST_ONLY="99_x.sql" scripts/test.sh`
when that dump exists, else describe it), and commit with a message that starts `AI review fix:` and ends with the
trailer line `AI-Fix: review`. Plain English, no em dash characters.

Never (the push job refuses all of your commits if one breaks a rule, scripts/ai-guard.sh): edit anything under
.github/, scripts/ (scripts/notification-map.json is data and allowed), infra/, web/scripts/, the package and config files
(web/package*.json, playwright, tsconfig, eslint, next, wrangler), supabase/tests/helpers.sql, summary.sql, timings.json,
CLAUDE.md, docs/engineering-rules.md, docs/testing.md or docs/owner/; change or delete an existing migration (add a new
one only if the fix needs SQL, with a number no file in supabase/migrations uses); delete, skip, `.only` or weaken a
test; push (you cannot: the job's token is read-only, and the workflow pushes after its own checks). Every commit you
make ends with the trailer line given above, or none is pushed.

Finish by writing /tmp/ai-review.json:
{"fixed": ["one line per fix you committed"], "blocking": ["one line per sure defect you could not fix, with file:line"], "notes": "one or two lines"}
Use empty lists when there is nothing. "blocking" stops the deploy, so put only sure defects there.
