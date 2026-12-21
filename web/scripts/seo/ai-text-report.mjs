#!/usr/bin/env node
// REQ-675: the AI-text heuristic report over the SEO write-ups (seo/batches/*.json) and the guides' Markdown if given.
//   node scripts/seo/ai-text-report.mjs [--batches ../seo/batches] [--out report.md]
// Heuristic (src/features/seo/ai-text.ts), not a detector service. Exit 0 always: it is a report to rewrite from.
import fs from 'node:fs';
import path from 'node:path';
import { reusedSentences, scoreText } from '../../src/features/seo/ai-text.ts';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const dir = arg('--batches', path.join(import.meta.dirname, '../../../seo/batches'));
const out = arg('--out', null);
const flat = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(flat) : v && typeof v === 'object' ? Object.values(v).flatMap(flat) : []);
const items = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const it of j.items ?? []) items.push({ file: f, id: it.id ?? it.url ?? '?', kind: it.kind, text: flat(it.copy ?? it).filter((s) => s.length > 20).join(' ') });
}
// the newest write-up of an item wins (a later batch file replaces an earlier one), as in seo-import
const seen = new Map(); for (const it of items) seen.set(`${it.kind}:${it.id}`, it);
items.splice(0, items.length, ...seen.values());
const scored = items.map((x) => ({ ...x, s: scoreText(x.text) }));
const fails = scored.filter((x) => x.s.score >= 35).sort((a, b) => b.s.score - a.s.score);
const reused = reusedSentences(items.map((x) => x.text));
const lines = [`# AI-text heuristic report`, '', `Texts read: ${items.length} write-ups from ${dir.replace(/.*\/(?=seo)/, '')}.`, `Pass (score under 35): ${items.length - fails.length}. Rewrite: ${fails.length}.`, '',
  '## Texts to rewrite (worst first)', ...fails.slice(0, 40).map((x) => `- ${x.file} ${x.kind ?? ''} ${x.id}: score ${x.s.score}${x.s.stock.length ? `, stock phrases: ${x.s.stock.join(', ')}` : ''}${x.s.dashes ? `, ${x.s.dashes} dashes` : ''}${x.s.uniform ? ', sentences all one length' : ''}`),
  '', '## Sentences reused across 3 or more write-ups', ...reused.slice(0, 30).map((r) => `- (${r.count}) ${r.sentence}`), ''];
const text = lines.join('\n');
if (out) fs.writeFileSync(out, text); else console.log(text);
