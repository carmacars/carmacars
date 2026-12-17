// Date-safe tests (REQ-783). Run 9 of train 2 failed in tests that depended on the day, the clock or the time zone.
//   node scripts/check-date-safe.mjs [--base origin/main] [--all]
// Looks at the test files a branch changed (--all: every test file) and fails on the patterns that broke:
//   SQL tests (supabase/tests/*.sql): current_date, now() or current_timestamp used for a due date, a cutoff, a day
//     count or an interval, with no 'America/Toronto' on the same line. Use a fixed timestamp:
//     (date '2026-03-10' + time '10:00') at time zone 'America/Toronto'. A day at 10:00 never lands on a DST gap.
//   e2e specs (web/tests/e2e/*.spec.ts): new Date() or Date.now() used to build a calendar day or a weekday check.
// A line that is safe for a reason says so: end it with the comment  date-safe: <reason>  (-- in SQL, // in TypeScript).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'origin/main';
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
const files = (args.includes('--all') ? git('ls-files', 'supabase/tests', 'web/tests/e2e') : git('diff', '--name-only', '--diff-filter=AM', `${base}...HEAD`))
  .split('\n').filter((f) => /^supabase\/tests\/.*\.sql$|^web\/tests\/e2e\/.*\.spec\.ts$/.test(f));

const SQL = /\b(current_date|current_timestamp|now\(\))\b.*(interval|\+|-|::date|date_trunc|extract)|(interval|date_trunc|extract).*\b(current_date|current_timestamp|now\(\))\b/i;
const TS = /\b(new Date\(\)|Date\.now\(\))\s*(\)|\.|\+|-)?.*(setDate|getDay|getDate|toISOString\(\)\.slice|86_?400|24 \* 60)|(setDate|getDay|getDate|86_?400).*(new Date\(\)|Date\.now\(\))/;
const bad = [];
for (const f of files) {
  let src; try { src = readFileSync(`${root}/${f}`, 'utf8'); } catch { continue; }
  const sql = f.endsWith('.sql');
  src.split('\n').forEach((line, i) => {
    if (/date-safe:/.test(line) || /^\s*(--|\/\/)/.test(line)) return;
    if (sql ? SQL.test(line) && !/America\/Toronto/.test(line) : TS.test(line)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 140)}`);
  });
}
if (bad.length) {
  console.error(`date-safe: ${bad.length} line(s) depend on today's date or the clock. Use a fixed date at 10:00 America/Toronto, or end the line with "date-safe: <reason>".`);
  console.error(bad.slice(0, 60).join('\n')); process.exit(1);
}
console.log(`date-safe: ${files.length} test file(s) checked, none depend on the day or the clock`);
