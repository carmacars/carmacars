#!/usr/bin/env node
// Services we do NOT use (docs/owner/services.md, owner Dec 4 and Dec 5 2026): code must not start referencing them.
//   node scripts/check-services.mjs            fails when a file outside scripts/services-allow.json mentions a retired provider
//   node scripts/check-services.mjs --update   rewrites the allow list to the files that mention one today (only to SHRINK it)
// The allow list holds the files that still mention a provider while it is being removed (REQ-689 Stripe and Helcim,
// REQ-743 Gemini). Telnyx is used for WhatsApp only (REQ-1536): its entries are the files of that one door and stay. Workers AI is in use again (REQ-836, Dec 7). A file that no longer mentions it is reported: delete its entry. Old migrations, database tests,
// docs and change records are history and are not scanned.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOW = join(ROOT, 'scripts', 'services-allow.json');
const PROVIDERS = {
  vercel: /vercel/i,
  anthropic: /api\.anthropic|ANTHROPIC_API|@anthropic-ai\//i,
  'gemini-api': /generativelanguage|GEMINI_API_KEY|GEMINI_VISION/i,
  stripe: /stripe/i,
  helcim: /helcim/i,
  telnyx: /telnyx/i,
};
const SCAN = /^(web\/src|scripts|infra|apps|emails\/src|\.github|seo)\//;
const SKIP = /(^scripts\/(check-services\.mjs|services-allow\.json)$)|\.(png|jpe?g|webp|pdf|woff2?|mp4|ico)$|(^web\/src\/lib\/db\/types\.ts$)|\.test\.[cm]?[jt]sx?$/;

const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter((f) => f && SCAN.test(f) && !SKIP.test(f));
const found = Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, []]));
for (const f of files) {
  let text; try { text = readFileSync(join(ROOT, f), 'utf8'); } catch { continue; }
  for (const [p, re] of Object.entries(PROVIDERS)) if (re.test(text)) found[p].push(f);
}
const counts = Object.entries(found).map(([p, l]) => `${p} ${l.length}`).join(', ');
if (process.argv.includes('--update')) {
  writeFileSync(ALLOW, JSON.stringify(Object.fromEntries(Object.entries(found).map(([p, l]) => [p, l.sort()])), null, 1) + '\n');
  console.log('services allow list written:', counts);
  process.exit(0);
}
const allow = existsSync(ALLOW) ? JSON.parse(readFileSync(ALLOW, 'utf8')) : {};
let bad = 0;
for (const [p, list] of Object.entries(found)) {
  const ok = new Set(allow[p] ?? []);
  for (const f of list) if (!ok.has(f)) { console.error(`${f}: mentions ${p}, a service we do not use (docs/owner/services.md)`); bad++; }
  for (const f of ok) if (!list.includes(f)) console.log(`notice: ${f} no longer mentions ${p}: delete it from scripts/services-allow.json`);
}
if (bad) { console.error(`check-services: ${bad} reference(s) to services we do not use`); process.exit(1); }
console.log(`check-services: no new references (files still being removed: ${counts})`);
