#!/usr/bin/env node
// Almash REQ-042 (owner: "Don't update that knowledge base doc for [the partner] and tell him about my other businesses,
// that's weird"): no document the CarmaCars partner and his Claude session read names the owner's other businesses.
// Scanned: every text file in docs/ (the partner handoff, the partner knowledge base, change records, runbooks, guides),
// CLAUDE.md (his session reads it first), and the sources of the decks he is shown (web/src/features/townhall/, the
// townhall deck screens; web/src/features/deck/, the investor and feature decks). The townhall slides themselves are
// built in the database (app.townhall_build) from live figures and the notes an Admin types; no file holds them.
// Fails with file:line on a hit. Exclusions are in scripts/check-partner-docs.allow.json, each with its reason; add a path
// there only when the file must name another business and is not meant for the partner.
//   node scripts/check-partner-docs.mjs
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// The brands and their domains. "Ajar" is case-sensitive (the English word "ajar" is fine) and so is "BuyBack"
// ("buyback" is a CarmaCars term for a car bought back from its owner).
export const BRANDS = [
  /\balmash\b/i, /\bzillions\b/i, /\bclean[\s-]?guys\b/i, /\bboook\b/i, /\bAjar\b/, /\bajar\.rent\b/i,
  /\bBuyBack\b/, /\bbuyback\s*program(?:\.ca)?\b/i, /\bad[\s-]?runners\b/i, /\btoken[\s-]?rocket\b/i, /\bpiggy[\s-]?bank\b/i
];
export const SCAN = ['docs', 'CLAUDE.md', 'web/src/features/townhall', 'web/src/features/deck'];

export function hitsIn(text) {
  const out = [];
  text.split('\n').forEach((line, i) => { const b = BRANDS.find((re) => re.test(line)); if (b) out.push([i + 1, line.match(b)[0], line]); });
  return out;
}

function walk(p, out = []) {
  if (!existsSync(p)) return out;
  const s = statSync(p);
  if (s.isFile()) { out.push(p); return out; }
  for (const n of readdirSync(p)) { if (n === 'node_modules' || n.startsWith('.')) continue; walk(join(p, n), out); }
  return out;
}

export function check(root = ROOT) {
  const allowFile = join(root, 'scripts/check-partner-docs.allow.json');
  const allow = existsSync(allowFile) ? JSON.parse(readFileSync(allowFile, 'utf8')) : [];
  const bad = allow.filter((a) => !a.path || !a.reason || !existsSync(join(root, a.path)));
  const hits = bad.map((a) => `scripts/check-partner-docs.allow.json: "${a.path}" needs a reason and must exist`);
  const allowed = (rel) => allow.some((a) => rel === a.path || (a.path.endsWith('/') && rel.startsWith(a.path)));
  for (const base of SCAN) {
    for (const f of walk(join(root, base))) {
      const rel = relative(root, f);
      if (allowed(rel) || statSync(f).size > 5_000_000) continue;
      const buf = readFileSync(f);
      if (buf.includes(0)) continue;   // images, PDFs and other binary files
      for (const [n, word, line] of hitsIn(buf.toString('utf8'))) hits.push(`${rel}:${n}: names "${word}": ${line.trim().slice(0, 140)}`);
    }
  }
  return hits;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const hits = check();
  if (hits.length) {
    console.error(`PARTNER DOCS CHECK FAILED: ${hits.length} line(s) name another business of the owner (Almash REQ-042):`);
    for (const h of hits) console.error(`  ${h}`);
    console.error('Remove the mention (say "another business" if the sentence needs it), or, for a file not meant for the partner, add it to scripts/check-partner-docs.allow.json with the reason.');
    process.exit(1);
  }
  console.log('partner docs: no other business named');
}
