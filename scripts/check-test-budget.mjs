// The test suite stays small (REQ-789, docs/testing.md). Counts the browser specs and tests, the database release files and
// the unit test files, and fails when a count is over its budget. Over budget: merge into an existing file or remove a
// test that guards nothing on the mandatory list (money, security and privacy, migrations and data, sign-in and roles,
// owner rules, the critical flows), never raise the budget to make room. Usage: node scripts/check-test-budget.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const BUDGET = { e2eSpecs: 32, e2eTests: 100, dbReleaseFiles: 215, unitFiles: 400 };
const root = new URL('..', import.meta.url).pathname;
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

const specs = readdirSync(join(root, 'web/tests/e2e')).filter((f) => f.endsWith('.spec.ts'));
const e2eTests = specs.reduce((n, f) => n + (readFileSync(join(root, 'web/tests/e2e', f), 'utf8').match(/^\s*test(\.(skip|fixme))?\(/gm) ?? []).length, 0);
const have = {
  e2eSpecs: specs.length,
  e2eTests,
  dbReleaseFiles: readdirSync(join(root, 'supabase/tests')).filter((f) => /^99_.*\.sql$/.test(f)).length,
  unitFiles: walk(join(root, 'web/src')).filter((f) => f.endsWith('.test.ts')).length
};
let bad = 0;
for (const [k, max] of Object.entries(BUDGET)) {
  const ok = have[k] <= max;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'OVER'} ${k}: ${have[k]} of ${max}`);
}
if (bad) { console.error('test budget: over (docs/testing.md says what to keep)'); process.exit(1); }
