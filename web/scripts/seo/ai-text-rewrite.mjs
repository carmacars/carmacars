#!/usr/bin/env node
// REQ-675 rewrite loop. Finds sentences reused across 3+ write-ups (and texts that score 35+) in seo/batches/*.json, asks the
// site's paid AI API (REQ-836: Workers AI, AI_API_KEY with CLOUDFLARE_ACCOUNT_ID or AI_API_BASE) to reword each one, checks
// the answer (src/features/seo/ai-text.ts acceptRewrite), and writes seo/batches/<date>-ai-rewrite.json for the seo-import flow.
//   AI_API_KEY=... CLOUDFLARE_ACCOUNT_ID=... node scripts/seo/ai-text-rewrite.mjs [--batches ../seo/batches] [--limit 200] [--tries 3] [--dry]
// One request at a time, about US$0.0003 each. Safe to re-run: reworded sentences are no longer reused.
import fs from 'node:fs';
import path from 'node:path';
import { apiChat, apiConfFrom } from '../../src/integrations/ai/api.ts';
import { acceptRewrite, reusedSentences, rewritePrompt, scoreText, sentenceKey, splitSentences } from '../../src/features/seo/ai-text.ts';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const dir = arg('--batches', path.join(import.meta.dirname, '../../../seo/batches'));
const limit = Number(arg('--limit', 200)), tries = Number(arg('--tries', 3)), dry = process.argv.includes('--dry');
const conf = apiConfFrom(process.env);
if (!conf && !dry) { console.error('Set AI_API_KEY and CLOUDFLARE_ACCOUNT_ID (or AI_API_BASE): the site\'s AI API (REQ-836).'); process.exit(1); }

const files = fs.readdirSync(dir).filter((x) => x.endsWith('.json')).sort();
const items = files.flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).items ?? []);
// the newest write-up of an item wins (a later batch replaces an earlier one)
const latest = new Map(); for (const it of items) latest.set(`${it.kind}:${it.id ?? it.url}`, it);
const live = [...latest.values()];
const slots = (it) => { // every rewritable string: [holder, key] pairs in the copy
  const c = it.copy ?? it, out = [];
  const add = (h, k) => { if (typeof h[k] === 'string' && h[k].split(/\s+/).length >= 6) out.push([h, k]); };
  add(c, 'intro'); add(c, 'description'); add(c, 'body_md');
  for (const q of c.faq ?? []) add(q, 'answer');
  (c.good_for ?? []).forEach((_, i) => add(c.good_for, i));
  for (const s of c.sections ?? []) add(s, 'body');
  return out;
};
const textOf = (it) => slots(it).map(([h, k]) => h[k]).join(' ');
const reused = new Map(reusedSentences(live.map(textOf)).map((r) => [r.sentence, r.count]));
const taken = new Set(live.flatMap((it) => slots(it).flatMap(([h, k]) => splitSentences(h[k]).map(sentenceKey))));
let stopped = false;
const changed = new Map(); let asked = 0, done = 0, kept = 0;
for (const it of live) {
  if (asked >= limit) break;
  const need = scoreText(textOf(it)).score >= 35;
  for (const [h, k] of slots(it)) {
    const parts = splitSentences(h[k]); let touched = false;
    for (let i = 0; i < parts.length && asked < limit; i++) {
      if (!reused.has(sentenceKey(parts[i])) && !need) continue;
      if (dry) { asked++; continue; }
      asked++;
      let got = null;
      for (let t = 0; t < tries && !got; t++) {
        const p = rewritePrompt(parts[i], h[k]);
        // apiChat waits through rate limits itself (background work: 3 tries)
        const r = await apiChat(conf, conf.textModel, { ...p, format: 'json', maxTokens: 120, temperature: 0.8 + t * 0.1, priority: 'background' }, 120_000);
        if (!r.ok) { console.error(`stop: ${r.message}`); stopped = true; asked = limit; break; }
        let text = r.content; try { const j = JSON.parse(text); text = typeof j === 'string' ? j : Object.values(j)[0] ?? ''; } catch { /* plain text */ }
        got = acceptRewrite(parts[i], String(text), taken);
      }
      if (got) { taken.add(sentenceKey(got)); parts[i] = got; touched = true; done++; } else kept++;
    }
    if (touched) { h[k] = parts.join(' '); changed.set(`${it.kind}:${it.id ?? it.url}`, it); }
  }
}
console.log(`${dry ? 'would ask' : 'asked'} ${asked}, reworded ${done}, kept ${kept}, items changed ${changed.size}`);
if (!dry && changed.size) {
  const f = path.join(dir, `${new Date().toISOString().slice(0, 10)}-ai-rewrite.json`);
  fs.writeFileSync(f, `${JSON.stringify({ batch: 'ai-rewrite', items: [...changed.values()] }, null, 2)}\n`);
  console.log(`wrote ${f}`);
}
if (stopped) process.exitCode = 1; // the batch written above is partial: the workflow reports it, a re-run continues
