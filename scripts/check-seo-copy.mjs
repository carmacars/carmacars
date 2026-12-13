#!/usr/bin/env node
// The positive-copy check of the SEO templates (release 36; web/src/features/seo/copy-lint.ts): fails when a search
// page template says what we lack ("not available", "we don't have", "we don't offer", "no car matches" ...). Comments
// are skipped. Runs in CI with the text check (scripts/check-text.sh). REQ-675: also the AI-text detector over the SEO
// write-ups and the public copy, with its pass report line (AI TEXT CHECK).
//
//   node --experimental-strip-types --no-warnings scripts/check-seo-copy.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AI_FAIL, scoreText } from '../web/src/features/seo/ai-text.ts';
import { claimSource, lintSource, PUBLIC_COPY_GLOBS, PUBLIC_COPY_SKIP, SEO_TEMPLATE_GLOBS, SEO_TEMPLATE_SKIP } from '../web/src/features/seo/copy-lint.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = execFileSync('git', ['ls-files', '-z', '--', ...SEO_TEMPLATE_GLOBS.map((g) => `:(glob)${g}`), ':(glob)supabase/migrations/20??_r36s_*.sql'], { cwd: ROOT })
  .toString('utf8').split('\0').filter(Boolean).filter((f) => !SEO_TEMPLATE_SKIP.test(f));
let hits = 0;
for (const f of files) {
  const full = path.join(ROOT, f);
  if (!fs.existsSync(full)) continue;
  for (const h of lintSource(fs.readFileSync(full, 'utf8'), f.endsWith('.sql'))) {
    console.log(`${f}:${h.line}: "${h.hit.phrase}" (${h.hit.say})`);
    hits++;
  }
}
// REQ-1093: no exaggerated claims in any public page, email or app text (Google rater guidelines, Dec 10 2026)
const pub = execFileSync('git', ['ls-files', '-z', '--', ...PUBLIC_COPY_GLOBS.map((g) => `:(glob)${g}`)], { cwd: ROOT })
  .toString('utf8').split('\0').filter(Boolean).filter((f) => !PUBLIC_COPY_SKIP.test(f));
for (const f of pub) {
  const full = path.join(ROOT, f);
  if (!fs.existsSync(full)) continue;
  for (const h of claimSource(fs.readFileSync(full, 'utf8'))) { console.log(`${f}:${h.line}: "${h.hit.phrase}" is an exaggerated claim (${h.hit.say})`); hits++; }
}
// REQ-675: the AI-text detector (web/src/features/seo/ai-text.ts) over every SEO write-up (seo/batches) and every sentence of
// public copy (one-line strings and page text of 40 or more letters); a text scoring AI_FAIL or more fails, with a pass report.
const flat = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(flat) : v && typeof v === 'object' ? Object.values(v).flatMap(flat) : []);
const texts = [];
const batches = path.join(ROOT, 'seo/batches');
for (const f of fs.existsSync(batches) ? fs.readdirSync(batches).filter((x) => x.endsWith('.json')) : []) {
  for (const it of JSON.parse(fs.readFileSync(path.join(batches, f), 'utf8')).items ?? []) texts.push({ where: `seo/batches/${f} ${it.id ?? it.url ?? ''}`, text: flat(it.copy ?? it).filter((x) => x.length > 20).join(' ') });
}
for (const f of pub) {
  const full = path.join(ROOT, f);
  if (!fs.existsSync(full)) continue;
  const src = fs.readFileSync(full, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of src.matchAll(/'((?:[^'\\\n]|\\.){40,})'|"((?:[^"\\\n]|\\.){40,})"|>([^<>{}\n]{40,})</g)) {
    const t = m[1] ?? m[2] ?? m[3];
    if (/[a-z]{2,} [a-z]{2,} [a-z]{2,}/i.test(t)) texts.push({ where: f, text: t });
  }
}
let aiFails = 0;
for (const t of texts) {
  const sc = scoreText(t.text);
  if (sc.score >= AI_FAIL) { console.log(`${t.where}: reads as machine-written (AI-text score ${sc.score}${sc.stock.length ? `, ${sc.stock.join(', ')}` : ''}): "${t.text.slice(0, 80)}"`); aiFails++; hits++; }
}
console.log(`AI TEXT CHECK: ${texts.length} texts read, ${texts.length - aiFails} pass, ${aiFails} to rewrite (score ${AI_FAIL} or more fails)`);
if (hits) { console.log(`SEO COPY CHECK FAILED: ${hits} negative phrase(s) or claim(s) in ${files.length} SEO template and ${pub.length} public files`); process.exit(1); }
console.log(`SEO COPY CHECK PASSED (${files.length} SEO files, ${pub.length} public files)`);
