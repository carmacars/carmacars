// A release train stays small (REQ-783). Counts the branches merged into HEAD since main and fails over the cap.
//   node scripts/check-train-size.mjs [--cap 12] [--base origin/main]
// Train 2 merged 41 branches into one run and then spent hours on 108 database and about 100 browser failures. The cap
// keeps a train to what one person can read and one run can explain. release/train2 and release/train3 are exceptions (ci.yml: the owner wanted one deploy, REQ-798).
import { execFileSync } from 'node:child_process';
const a = process.argv.slice(2);
const opt = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
const cap = Number(opt('--cap', 12)), base = opt('--base', 'origin/main');
const git = (...x) => execFileSync('git', x, { encoding: 'utf8' }).trim();
// joining the base again (its last fixes), or a branch again with its next commits, is not one more branch
const within = (sha, of) => { try { git('merge-base', '--is-ancestor', sha, of); return true; } catch { return false; } };
const heads = git('rev-list', '--merges', '--first-parent', '--parents', `${base}..HEAD`).split('\n').filter(Boolean).map((l) => l.split(' ')[2]);
const n = heads.filter((h, i) => !within(h, base) && !heads.some((later, k) => k < i && within(h, later))).length;
if (n > cap) { console.error(`train size: ${n} merges since main, the cap is ${cap}. Ship what is green now and start the next train.`); process.exit(1); }
console.log(`train size: ${n} merges since main (cap ${cap})`);
