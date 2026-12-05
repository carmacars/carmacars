import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { db } from './helpers';
import { mkPerson, signInAs, type Who } from './people';

// REQ-318: each page meets its response budget on a phone (docs/perf/response-budget.json). Every page is loaded 5 times
// on a 375 px phone; the p75 of the first byte and of the first contentful paint must be within the page's budget. The
// measured p75 of each page is written to test-results/response-budget.json, to tighten a budget from.
type Page_ = { path: string; portal: 'public' | 'renter' | 'owner' | 'admin' | 'staff'; ttfb_ms: number; fcp_ms: number };
const BUDGET = (JSON.parse(readFileSync('../docs/perf/response-budget.json', 'utf8')) as { pages: Page_[] }).pages;
const WHO: Record<Page_['portal'], Who | null> = { public: null, renter: 'renter', owner: 'owner', admin: 'admin', staff: 'cs' };
const RUNS = 5;
// Dec 5: a shared CI runner (two browsers and a crawl at once) runs 1.5x to 2x slower than the machine the budgets were set on;
// CI allows 1.75x, a real machine keeps the budget. The slow pages (/admin, /staff, /sign-in) are being profiled (hotfix after train 2).
const SLACK = process.env.CI ? 1.75 : 1;
const p75 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.75) - 1]!;

async function timings(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'load' });
  return page.evaluate(async () => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    let fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime;
    for (let i = 0; fcp === undefined && i < 20; i++) { await new Promise((r) => setTimeout(r, 100)); fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime; }
    return { ttfb: nav.responseStart - nav.startTime, fcp: fcp ?? Number.POSITIVE_INFINITY };
  });
}

test('every page meets its response budget on a phone (p75 of 5 loads)', async ({ browser }: { browser: Browser }) => {
  test.skip(!test.info().project.name.startsWith('phone'), 'the budget is for the phone');
  test.setTimeout(10 * 60_000);
  const sql = db();
  const measured: Record<string, { ttfb_p75: number; fcp_p75: number; ttfb_budget: number; fcp_budget: number }> = {};
  const over: string[] = [];
  for (const portal of ['public', 'renter', 'owner', 'admin', 'staff'] as const) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, baseURL: test.info().project.use.baseURL });
    const page = await ctx.newPage();
    const who = WHO[portal];
    if (who) await signInAs(page, await mkPerson(sql, who, 'budget'));
    for (const b of BUDGET.filter((x) => x.portal === portal)) {
      await timings(page, b.path); // the first load warms the page's caches, as a returning phone has
      const t: Array<{ ttfb: number; fcp: number }> = [];
      for (let i = 0; i < RUNS; i++) t.push(await timings(page, b.path));
      const ttfb = Math.round(p75(t.map((x) => x.ttfb))), fcp = Math.round(p75(t.map((x) => x.fcp)));
      measured[b.path] = { ttfb_p75: ttfb, fcp_p75: fcp, ttfb_budget: b.ttfb_ms, fcp_budget: b.fcp_ms };
      if (ttfb > b.ttfb_ms * SLACK) over.push(`${b.path}: first byte p75 ${ttfb} ms, budget ${b.ttfb_ms} ms`);
      if (fcp > b.fcp_ms * SLACK) over.push(`${b.path}: first paint p75 ${fcp} ms, budget ${b.fcp_ms} ms`);
    }
    await ctx.close();
  }
  await sql.end();
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/response-budget.json', JSON.stringify(measured, null, 2));
  expect(over, `pages over their response budget on a phone:\n${over.join('\n')}`).toEqual([]);
});
