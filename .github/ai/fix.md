# AI fix of a red CI run (REQ-789)

CI run RUN failed on branch BRANCH at commit HEAD (values in the prompt). The failing jobs' logs are in
/tmp/ci/failures.log; downloaded reports are under /tmp/ci/. Your job: make the run green by fixing the real cause,
so the deploy can go ahead without a person looping on reds.

Read first: CLAUDE.md, docs/engineering-rules.md, docs/testing.md (which tests exist and why), docs/release-process.md.

How to work:
1. List every failure in /tmp/ci/failures.log (database assertions say FAILED: [suite] name -- got X, want Y; browser
   tests name the spec and line; the fast job names the step).
2. For each, decide the cause from the code and `git log` of the files involved: a code bug, a test that reads data or
   wording another change altered, a date or clock dependency, a test that depends on rows another test leaves.
3. Fix the cause. When the code is wrong, fix the code. When the test is out of date with an intended change (a renamed
   label, a new rule recorded in docs/owner/requirements.md), update the test to the new intended behaviour and say so.
   Tests must not depend on today's date (use a fixed date at 10:00 America/Toronto) or on another file's rows.
4. Reproduce and re-run only what failed:
   - fast job: `cd web && npm run lint`, `npm run typecheck`, `npm run test:unit`, or the named node check script.
   - database: `CARMACARS_TEST_PHASE=release CARMACARS_TEST_DUMP=$RUNNER_TEMP/db-base/base.dump CARMACARS_TEST_ONLY="99_a.sql 99_b.sql" scripts/test.sh`
     (a base file 00_ to 98_, or a file in supabase/tests/needs-base.txt: the same with `CARMACARS_TEST_PHASE=base`, about 8 minutes;
     a migration: `CARMACARS_TEST_PHASE=fresh`, which also writes the dump).
   - browser: when the local server is up (http://localhost:3000), `cd web && BASE_URL=http://localhost:3000 npx playwright test <spec> --project <phone-375|desktop-1440>`.
5. Commit each fix with a message that starts `AI fix:`, names the failing test and the cause, and ends with the trailer
   line `AI-Fix: run RUN`. Plain English, no em dash characters.

Never (the push job refuses all of your commits if one breaks a rule, scripts/ai-guard.sh): edit anything under
.github/, scripts/ (scripts/notification-map.json is data and allowed), infra/, web/scripts/, the package and config files
(web/package*.json, playwright, tsconfig, eslint, next, wrangler), supabase/tests/helpers.sql, summary.sql, timings.json,
CLAUDE.md, docs/engineering-rules.md, docs/testing.md or docs/owner/; change or delete an existing migration (add a new
one only if the fix needs SQL, with a number no file in supabase/migrations uses); delete, skip, `.only` or weaken a
test; push (you cannot: the job's token is read-only, and the workflow pushes after its own checks). Every commit you
make ends with the trailer line given above, or none is pushed.
Also never change a money, security or privacy rule to make a test pass: report it under rule_conflict.

Finish by writing /tmp/ai-fix.json:
{"fixed": ["one line per failure fixed, with its cause"], "not_fixed": ["one line per failure left, with why"], "rule_conflict": ["a test that guards an owner rule and the code disagree: say which REQ"]}
