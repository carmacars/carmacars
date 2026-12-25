// A guide chapter changed in docs/guides/content must be published by a migration in the same train (Dec 12: 38 chapters
// sat edited in the repo and never reached production, because only a migration with a GUIDES block publishes a guide).
//   node scripts/check-guides-published.mjs [--base origin/main]
// For every chapter whose text differs from the base, some migration added since the base must call
// app.guide_release_section for that portal and slug. Fix: add a migration with GUIDES markers and run
// node supabase/seed/gen-guides.mjs NNNN (it publishes every chapter that differs from its base).
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
const a = process.argv.slice(2);
const base = a.includes('--base') ? a[a.indexOf('--base') + 1] : 'origin/main';
const git = (...x) => execFileSync('git', x, { encoding: 'utf8', maxBuffer: 1 << 28 });
const added = git('diff', '--name-only', '--diff-filter=A', `${base}...HEAD`, '--', 'supabase/migrations').split('\n').filter((f) => f.endsWith('.sql'));
const sql = added.map((f) => readFileSync(f, 'utf8')).join('\n');
// Dec 25: a 3.5 MB guides migration passed every test and was refused by the live database's API ("Request body is too large"; 3.0 MB went through)
const MAX = 2_600_000;
const big = added.filter((f) => statSync(f).size > MAX);
if (big.length) {
  console.error(`guides: too big to send to the live database in one piece (over ${MAX / 1e6} MB): ${big.join(', ')}\nSplit it: GUIDES_BASE=<the live commit> GUIDES_ONLY=portal/slug,... node supabase/seed/gen-guides.mjs NNNN in two migrations.`);
  process.exit(1);
}
const missing = [];
for (const portal of ['renter', 'owner', 'admin', 'va', 'field', 'investor']) {
  const f = `docs/guides/content/${portal}.json`;
  let before;
  try { before = JSON.parse(git('show', `${base}:${f}`)); } catch { continue; }
  const now = JSON.parse(readFileSync(f, 'utf8'));
  for (const s of now.sections) {
    const b = before.sections.find((x) => x.slug === s.slug);
    if (b && b.body_md === s.body_md && b.title === s.title) continue;
    if (!sql.includes(`guide_release_section('${portal}', '${s.slug}'`)) missing.push(`${portal}/${s.slug}`);
  }
}
if (missing.length) {
  console.error(`guides: ${missing.length} chapter(s) changed since ${base} and published by no migration added since:\n  ${missing.join('\n  ')}\nAdd a migration with GUIDES markers and run node supabase/seed/gen-guides.mjs NNNN.`);
  process.exit(1);
}
console.log(`guides: every changed chapter is published by a migration since ${base}`);
