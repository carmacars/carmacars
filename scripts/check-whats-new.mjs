#!/usr/bin/env node
// REQ-1042: every change note dated FROM or later carries at least one "## For <portal>" line, so What's new and the
// Team WhatsApp post cover every release. A note that changes nothing for a portal says "- No change for staff".
//   node scripts/check-whats-new.mjs           checks docs/changes/*.md dated FROM or later
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sectionOf } from '../web/scripts/whats-new.mjs';

const CHANGES = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'changes');
const FROM = '2026-12-12';
const problems = [];
let checked = 0;
for (const f of readdirSync(CHANGES).filter((x) => /^\d{4}-\d{2}-\d{2}-.+\.md$/.test(x)).sort()) {
  if (f.slice(0, 10) < FROM) continue;
  checked++;
  let cur = null, lines = 0;
  for (const line of readFileSync(join(CHANGES, f), 'utf8').replace(/\r\n/g, '\n').split('\n')) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { cur = sectionOf(h[1]); continue; }
    if (cur && /^[-*]\s+\S/.test(line)) lines++;
  }
  if (!lines) problems.push(`${f}: no "## For staff" (or owners, renters, admins, partners, investors) list item. Write what changed in plain words, or "- No change for staff".`);
}
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`check-whats-new: ${problems.length} change note(s) of ${checked} lack What's new lines (the Team WhatsApp post and the pop-up read them)`);
  process.exit(1);
}
console.log(`check-whats-new: ${checked} change note(s) carry What's new lines`);
