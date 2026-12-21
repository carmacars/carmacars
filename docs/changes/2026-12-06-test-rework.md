# REQ-789: only mandatory tests, and an AI review and fix in CI

Owner, Dec 6: "U need to implement in the cicd, an ai code review to do all testing and fix them all before deployment.
The test suite is also insane, u need to cut it down a lot and make sure only the mandatory rules. The whole testing
process needs a thorough review"

## What changed

- The review and the rules: docs/testing.md. CLAUDE.md rules 16 and 17.
- Tests kept only where they guard money, security and privacy, migrations and data, sign-in and roles, owner rules or
  the critical flows. Browser: 206 specs and 597 tests to 30 specs and 91 tests. Database: 610 files to 274 (70 base, 204
  release). Unit: 529 files and 3,155 tests to 390 files and 2,292 tests. scripts/check-test-budget.mjs keeps it there.
- Three hidden links between test files found by the local run and cut: 43_rates_form_sample_delete now clears its own
  leftover events (48_discount_games used to); 60_usage_guard_assistant stays (72_audit3_fixes reads its setting);
  99_r33_fleet_supplier no longer checks printed government form fields that 79_form_fillers set up.
- ci.yml: 4 browser jobs (was 16); the crawls, link check, copy lint and SEO audit moved to audits.yml (nightly report).
  New jobs ai-review and ai-fix (Claude Code GitHub Action on the owner's subscription; .github/ai/review.md, fix.md;
  scripts/ai-guard.sh). deploy needs ai-review.
- docs/owner/services.md records the CI-only Claude Code use. Requirements whose test was retired say so in their Test line.

## Local proof (Dec 6, this branch)

- Database base phase (every migration, 70 base files): 5,466 passed, 0 failed, 11 min 45 s.
- Database release files in 3 slices: 1,759 + 2,023 + 2,006 = 5,788 passed, 0 failed, 4 min 13 s wall.
- Unit: 2,292 passed, 0 failed, 54 s. Lint: 0 problems. Test types: tsc passes.
- CI before (run 47597212231, train 2): 21,883 database checks; 16 browser jobs; 50 min wall; 600 runner minutes.
- Not run locally: the browser suite (unchanged spec code; its first run is the train 3 CI run).

## Guides

No guide change: the change is to how the code is tested and released, and no screen changes.
