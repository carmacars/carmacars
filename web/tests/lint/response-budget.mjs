// REQ-318: the live site's first byte, page by page, against docs/perf/response-budget.json. Each public page of the budget
// is asked TRIES times (5) as a phone; the p75 must be within its budget. Run every night by audits.yml (job budget).
// Portal pages need a session and are measured by the nightly crawl's own timings, not here.
//   BASE_URL=https://carmacars.ca node --experimental-strip-types tests/lint/response-budget.mjs
import fs from 'node:fs';
import { overBudget, p75 } from '../../src/lib/response-budget.ts';

const base = (process.env.BASE_URL || 'https://carmacars.ca').replace(/\/$/, '');
const tries = Number(process.env.TRIES || 5);
const B = JSON.parse(fs.readFileSync(new URL('../../../docs/perf/response-budget.json', import.meta.url), 'utf8'));
const pages = B.pages.filter((p) => p.portal === 'public');
const measured = {};
const ask = async (list) => {
  for (const p of list) {
    measured[p.path] = [];
    for (let i = 0; i < tries; i++) {
      const t0 = performance.now();
      const r = await fetch(base + p.path, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) carmacars-budget-check' } });
      measured[p.path].push(Math.round(performance.now() - t0)); // headers in: the first byte
      await r.body?.cancel();
    }
    console.log(`${p.path}: first byte p75 ${p75(measured[p.path])} ms, budget ${p.ttfb_ms} ms`);
  }
};
await ask(pages);
// a page over its budget is asked again a minute later: a busy moment (793 ms on Dec 25, 290 ms after it) is not a slow page
const slow = overBudget(pages, measured).map((b) => b.path);
if (slow.length) { await new Promise((r) => setTimeout(r, 60_000)); await ask(pages.filter((p) => slow.includes(p.path))); }
const bad = overBudget(pages, measured);
for (const b of bad) console.log(`::error title=response budget::${b.path} first byte p75 ${b.p75} ms, over its budget of ${b.budget} ms (docs/perf/response-budget.json)`);
process.exit(bad.length ? 1 : 0);
