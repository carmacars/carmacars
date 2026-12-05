import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AGREEMENT_PARTS } from '../agreement/source.generated.ts';

// REQ-534: rideshare and delivery driving are allowed. No renter text may forbid them.
// The rental agreement's prohibited uses (10.2) are the only place a ban list lives, and it carves them out.
const FORBIDS = [
  /\b(no|not for|never for|cannot be used for|can't be used for|must not (be used|drive|use)[^.\n]{0,20}for)\s+(uber|lyft|doordash|rideshare|ride-?hailing|delivery (driving|work|apps?)|gig work)\b/i,
  /\b(uber|lyft|doordash|rideshare|ride-?hailing|delivery (driving|work|apps?))\b[^.\n]{0,40}\b(not allowed|not permitted|prohibited|forbidden|banned)\b/i,
  /\b(personal use only|private use only|no commercial use|not for commercial use|for hire is not)\b/i,
];

function files(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(tsx?|md)$/.test(n) && !/\.test\.ts$/.test(n) && !/generated|updates-data/.test(n)) out.push(p);
  }
  return out;
}

test('no renter page, kit text or flow text forbids rideshare or delivery driving', () => {
  const roots = ['src/app', 'src/features/kit', 'src/features/booking', 'src/features/booking-sections', 'src/features/coverage',
    'src/features/protection', 'src/features/services', 'src/features/rideshare', 'src/features/walkthrough'];
  const hits: string[] = [];
  for (const r of roots) for (const f of files(r)) {
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((l, i) => { if (FORBIDS.some((re) => re.test(l))) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`); });
  }
  assert.deepEqual(hits, []);
});

test('the rental agreement and the source text allow it, and the ban list carves it out', () => {
  const all = Object.values(AGREEMENT_PARTS).map((p) => p.body).join('\n');
  assert.match(all, /\*\*10\.3 Rideshare and delivery driving are welcome\.\*\*/);
  assert.match(all, /other than the rideshare and delivery driving that section 10\.3 welcomes/);
  for (const re of FORBIDS) assert.doesNotMatch(all, re);
  assert.match(readFileSync('../docs/source/v2_rental.md', 'utf8'), /10\.3 Rideshare and delivery driving are welcome/);
});
