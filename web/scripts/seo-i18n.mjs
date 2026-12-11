// The language versions' strings (release 36, part 2; migration 2004; .github/workflows/seo-i18n.yml).
//   node --experimental-strip-types web/scripts/seo-i18n.mjs sources > load.json        the catalog as {sources, missing: true}
//   MISSING=<file> MAX=<n> node ... seo-i18n.mjs translate > strings.json               machine translation of what is missing
// REQ-732: the translation is the server's own model, through the site's job route (/api/jobs/translate, started in the
// background and asked after every 15 seconds; slow is fine: MAX strings a run, at most DEADLINE_MIN minutes). A translation that loses or adds a placeholder is refused (the page keeps the English string, and the
// language stays noindex until enough strings are translated). A person can replace any string later (status reviewed).
import fs from 'node:fs';
import { createHmac } from 'node:crypto';
import { CATALOG, protect, restore, validTranslation } from '../src/features/i18n/catalog.ts';

const cmd = process.argv[2];
if (cmd === 'sources') {
  process.stdout.write(JSON.stringify({ sources: Object.entries(CATALOG).map(([key, text]) => ({ key, text })), missing: true }));
} else if (cmd === 'translate') {
  const missing = JSON.parse(fs.readFileSync(process.env.MISSING ?? 'missing.json', 'utf8')) ?? [];
  const out = [];
  let refused = 0, failed = 0;
  const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
  const key = process.env.LINK_SIGNING_KEY;
  if (!base || !key) console.error('::notice title=seo-i18n::no site address or link key: the pages keep their English strings for now');
  else {
    const auth = { authorization: `Bearer ${createHmac('sha256', key).update('carmacars-listing-worker-v1').digest('hex')}` };
    const until = Date.now() + Number(process.env.DEADLINE_MIN ?? 300) * 60_000;
    const todo = missing.slice(0, Number(process.env.MAX ?? 800));
    for (let i = 0; i < todo.length && Date.now() < until; i += 10) {
      const batch = todo.slice(i, i + 10).map((m, j) => ({ m, id: String(i + j), p: protect(m.text) }));
      try {
        const start = await fetch(`${base}/api/jobs/translate?async=1`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ items: batch.map((b) => ({ id: b.id, text: b.p.text, code: b.m.mt_code })) }), signal: AbortSignal.timeout(60_000) });
        if (!start.ok) { failed += batch.length; continue; }
        const { job } = await start.json();
        let done = null;
        while (Date.now() < until + 600_000) {
          await new Promise((r) => setTimeout(r, 15_000));
          const r = await fetch(`${base}/api/jobs/translate?job=${job}`, { headers: auth, signal: AbortSignal.timeout(60_000) });
          if (r.status === 202) continue;
          if (r.ok) done = await r.json();
          break;
        }
        if (!done) { failed += batch.length; continue; }
        for (const b of batch) {
          const t = (done.results ?? []).find((x) => x.id === b.id)?.text;
          if (!t) { failed++; continue; }
          const text = restore(String(t), b.p.names);
          if (validTranslation(b.m.text, text)) out.push({ lang: b.m.lang, key: b.m.key, text: text.trim(), source_hash: b.m.hash, status: 'machine' }); else refused++;
        }
      } catch { failed += batch.length; }
    }
  }
  console.error(`::notice title=seo-i18n::${out.length} translated, ${refused} refused (placeholders), ${failed} failed, ${Math.max(0, missing.length - out.length - refused - failed)} left for the next run`);
  process.stdout.write(JSON.stringify({ strings: out }));
} else { console.error('usage: seo-i18n.mjs sources|translate'); process.exit(2); }
