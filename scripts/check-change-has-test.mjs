// REQ-937 (the owner, Dec 7 2026: "why r u regressing? this is becoming more and more buggy"): every change ships with a test.
//   node scripts/check-change-has-test.mjs [--base origin/release/trainNx]
// Looks at the commits in base..HEAD (merges left out) and groups them by the REQ ids their messages name (a commit with no
// REQ id, in its message or in the name of its migration, is its own group). A group that changes code (web/src, apps, supabase/migrations, scripts) must also change a
// test in one of its commits: a *.test.ts, a web/tests or supabase/tests file, or a scripts/*.test.mjs. REQ-789 keeps the
// suites to mandatory tests, so a change of a kind docs/testing.md says gets no test is let through when one of its
// commits says why, on its own line:  Test: none (copy|layout|style|seo|docs|ci|tooling) <what>.
// Commits made before the rule started (RULE_FROM) are not judged. Runs in scripts/train-precheck.sh and branch-check.yml.
import { execFileSync } from 'node:child_process';

const RULE_FROM = Date.parse('2026-12-12T05:00:00Z');
const args = process.argv.slice(2);
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'origin/main';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });

const CODE = /^(web\/src\/|apps\/[^/]+\/src\/|supabase\/migrations\/|scripts\/[^/]+\.(mjs|ts|sh)$)/;
// made by a script from other files (the requirements board, the database types, the schema marker): not a change of its own
const MADE = /^web\/src\/(generated\/|lib\/db\/types\.ts$|lib\/schema-marker\.ts$)/;
const TEST = /(\.test\.(ts|tsx|mjs)$|^web\/tests\/|^supabase\/tests\/|^apps\/[^/]+\/tests?\/)/;
const NONE = /^Test: none \((copy|layout|style|seo|docs|ci|tooling)\) \S/m;

const shas = git('rev-list', '--no-merges', '--reverse', `${base}..HEAD`).split('\n').filter(Boolean);
// a file that equals the base's is not a change of this train (a branch can bring the first version of a commit the base has)
const changed = new Set(git('diff', '--name-only', base, 'HEAD').split('\n').filter(Boolean));
const groups = new Map();
for (const sha of shas) {
  const [at, ...msg] = git('show', '-s', '--format=%cI%n%B', sha).split('\n');
  if (Date.parse(at) < RULE_FROM) continue;
  const body = msg.join('\n');
  const files = git('show', '--name-only', '--format=', sha).split('\n').filter(Boolean);
  let reqs = [...new Set(body.match(/REQ-\d+/g) ?? [])];
  // a message that names no REQ: a migration's own file name does (8001_req1550_...), so its change is judged with that REQ's tests
  if (!reqs.length) reqs = [...new Set(files.flatMap((f) => (/^supabase\/migrations\/\d+_(req\d+)_/.exec(f) ?? []).slice(1)).map((r) => r.toUpperCase().replace('REQ', 'REQ-')))];
  for (const key of reqs.length ? reqs : [sha.slice(0, 9)]) {
    const g = groups.get(key) ?? { code: [], test: false, none: false, shas: [] };
    g.code.push(...files.filter((f) => changed.has(f) && CODE.test(f) && !TEST.test(f) && !MADE.test(f)));
    g.test ||= files.some((f) => TEST.test(f));
    g.none ||= NONE.test(body);
    g.shas.push(sha.slice(0, 9));
    groups.set(key, g);
  }
}
const bad = [...groups].filter(([, g]) => g.code.length && !g.test && !g.none);
if (bad.length) {
  console.error(`change-has-test: ${bad.length} change(s) without a test (REQ-937). Add a test that fails without the change, or, for a change docs/testing.md gives no test, a line "Test: none (copy|layout|style|seo|docs|ci|tooling) <what>" in its commit message.`);
  for (const [k, g] of bad) console.error(`  ${k} (${g.shas.join(', ')}): ${[...new Set(g.code)].slice(0, 6).join(', ')}`);
  process.exit(1);
}
console.log(`change-has-test: ${groups.size} change(s) since ${base} checked, each with a test or a stated reason`);
