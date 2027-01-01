// Which tests does a branch's change touch? (REQ-783)
//   node scripts/affected-tests.mjs [--base origin/main] [--github-output]
// Prints JSON { db: [99_*.sql files], e2e: [web/tests/e2e/*.spec.ts files], full: bool, reasons: [] } and, with
// --github-output, writes db=, e2e=, full= lines to $GITHUB_OUTPUT. A branch must pass these before its head is accepted
// into a train (docs/release-process.md). Heuristic on purpose: a changed test file always counts; a changed migration
// counts every 99_ test that names a function, table or view it creates or alters; a changed page, route or feature
// counts every e2e spec that names its path or folder; words taken out of web/src count every e2e spec that reads them. A change to shared files (package.json, global styles,
// the Playwright config, the seed, test helpers) sets full = true: run the whole suite.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'origin/main';
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);

const dbDir = join(root, 'supabase/tests');
const e2eDir = join(root, 'web/tests/e2e');
const dbFiles = readdirSync(dbDir).filter((f) => /^99_.*\.sql$/.test(f));
const specs = existsSync(e2eDir) ? readdirSync(e2eDir).filter((f) => f.endsWith('.spec.ts')) : [];
const text = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const dbText = new Map(dbFiles.map((f) => [f, text(join(dbDir, f))]));
const specText = new Map(specs.map((f) => [f, text(join(e2eDir, f))]));

const db = new Set(), e2e = new Set(), reasons = [];
let full = false;
const FULL = [/^web\/package(-lock)?\.json$/, /^web\/playwright\.config\.ts$/, /^web\/src\/app\/globals\.css$/, /^web\/src\/app\/layout\.tsx$/,
  /^supabase\/seed\//, /^web\/tests\/(fixtures|tools)\//, /^web\/tests\/e2e\/(helpers|support)/, /^\.github\/(workflows|actions)\//, /^scripts\/test/];

for (const f of changed) {
  if (FULL.some((r) => r.test(f))) { full = true; reasons.push(`shared file changed: ${f}`); continue; }
  let m;
  if ((m = /^supabase\/tests\/(99_.*\.sql)$/.exec(f))) { if (dbText.has(m[1])) db.add(m[1]); continue; }
  if ((m = /^web\/tests\/e2e\/(.*\.spec\.ts)$/.exec(f))) { if (specText.has(m[1])) e2e.add(m[1]); continue; }
  if (/^supabase\/migrations\/.*\.sql$/.test(f)) {
    const names = new Set();
    for (const x of text(join(root, f)).matchAll(/(?:function|table|view)\s+(?:if\s+not\s+exists\s+)?(?:[\w"]+\.)?"?(\w{6,})"?/gi)) names.add(x[1]);
    for (const [t, body] of dbText) for (const n of names) if (body.includes(n)) { db.add(t); break; }
    for (const [s, body] of specText) for (const n of names) if (body.includes(n)) { e2e.add(s); break; }
    continue;
  }
  if ((m = /^web\/src\/app\/(.+)\/(?:page|route|layout)\.tsx?$/.exec(f))) {
    const path = '/' + m[1].split('/').filter((p) => !p.startsWith('(') && !p.startsWith('[')).join('/');
    if (path !== '/') for (const [s, body] of specText) if (body.includes(`'${path}`) || body.includes(`"${path}`) || body.includes(`\`${path}`)) e2e.add(s);
    continue;
  }
  if ((m = /^web\/src\/features\/([^/]+)\//.exec(f))) {
    for (const [s, body] of specText) if (body.includes(`features/${m[1]}`) || s.includes(m[1])) e2e.add(s);
    continue;
  }
}
// Words that a change takes away and a browser test still reads (Jan 1: the view-as bar got other words, its test in
// signin.spec.ts named neither the file nor the folder, and the release run was the first to fail on it).
const diff = git('diff', '-U0', `${base}...HEAD`, '--', 'web/src').split('\n');
const side = (c) => diff.filter((l) => l[0] === c && !l.startsWith(c.repeat(3))).map((l) => l.slice(1)).join('\n');
const gone = side('-'), now = side('+');
for (const [s, body] of specText) for (const m of body.matchAll(/'([^'\n]{8,})'|"([^"\n]{8,})"|`([^`$\n]{8,})`/g)) {
  const words = m[1] ?? m[2] ?? m[3];
  if (gone.includes(words) && !now.includes(words)) { e2e.add(s); reasons.push(`words changed that ${s} reads: ${words.slice(0, 60)}`); break; }
}
const out = { db: [...db].sort(), e2e: [...e2e].sort().map((s) => `tests/e2e/${s}`), full, reasons };
console.log(JSON.stringify(out, null, 1));
if (args.includes('--github-output') && process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `db=${out.db.join(' ')}\ne2e=${out.e2e.join(' ')}\nfull=${full}\n`);
}
