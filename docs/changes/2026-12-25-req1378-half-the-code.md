# The repository is about 44% smaller

REQ-1378. No screen, email or price changes, but one link: the jobs in a staff calendar feed opened a missing page and now open the field portal.

## For Admin
- Nothing to do. A test database is ready in seconds instead of minutes, so releases are checked faster.

## For developers
- The next app build (iPhone and Android) contains the website's rule files instead of its own copies. No screen of the app changes.
- The 1,464 migrations up to 7301 are folded into `0001_baseline_schema.sql`, `0002_baseline_data.sql` and `0003_baseline_rules.sql`. Their names are in `supabase/migrations-folded.txt`, their text in git history (`git show 51f9fbc4:supabase/migrations/<name>`).
- The live database never runs the baseline. The deploy stops if its history lacks a folded migration.
- A new server is restored from a backup. The baseline is for test databases.
- The next fold: `node scripts/squash-migrations.mjs <database url> <NNNN> --apply`, with a number that is live, and compare a database built each way.
- A test reads the baseline with `web/src/lib/db/baseline-sql.ts` (`baselineFn`, `baselineRows`).
- The phone app imports the website's rule files instead of copies of them (14 files and about 2,150 lines gone). `apps/carmacars-native/src/logic/copies.test.ts` fails when a rule is copied again.
- The 134 one-off generators in `supabase/seed` are gone; `gen-guides.mjs` and `gen-catalogue.mjs` stay.

## Guides
No guide change: nothing a person does on a screen is different.
