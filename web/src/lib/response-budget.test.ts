import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// REQ-318: every page of the budget has numbers, the numbers keep to the limits unless the page says why not, and the
// portals are all covered. web/tests/lint/response-budget.mjs measures the live public pages against this file every night,
// and each portal page (`as` its role) on the local stack in the crawl jobs of audits.yml.
const root = new URL('../../../', import.meta.url);
const B = JSON.parse(readFileSync(new URL('docs/perf/response-budget.json', root), 'utf8')) as {
  limits: { ttfb_ms: number; fcp_ms: number };
  pages: Array<{ path: string; portal: string; as?: string; ttfb_ms: number; fcp_ms: number; baseline: string; above_limit?: boolean; note?: string }>;
};

test('response budget: every page has a first byte and a first paint budget within the limits, or says why not', () => {
  assert.ok(B.pages.length >= 12);
  for (const p of B.pages) {
    assert.ok(Number.isInteger(p.ttfb_ms) && p.ttfb_ms > 0 && Number.isInteger(p.fcp_ms) && p.fcp_ms > 0, p.path);
    assert.ok(p.baseline, `${p.path} names its baseline`);
    if (p.above_limit) assert.ok(p.note, `${p.path} over the limit needs its reason`);
    else { assert.ok(p.ttfb_ms <= B.limits.ttfb_ms, `${p.path} first byte`); assert.ok(p.fcp_ms <= B.limits.fcp_ms, `${p.path} first paint`); }
  }
  assert.equal(new Set(B.pages.map((p) => p.path)).size, B.pages.length, 'one budget per page');
});
test('response budget: public, renter, owner, admin, staff and investor are all covered, and each page exists', () => {
  assert.deepEqual([...new Set(B.pages.map((p) => p.portal))].sort(), ['admin', 'investor', 'owner', 'public', 'renter', 'staff']);
  for (const p of B.pages) {
    assert.equal(Boolean(p.as), p.portal !== 'public', `${p.path}: a portal page names the role that opens it, so it is measured`);
    const dir = p.path === '/' ? 'app' : `app${p.path.split('?')[0]!.replace(/^(\/[^/]+)\/.*$/, '$1').replace(/\/$/, '')}`;
    assert.ok(existsSync(new URL(`web/src/${dir}`, root)) || p.path.startsWith('/cars/'), `${p.path} has a folder under web/src/app`);
  }
});
test('REQ-318: the nightly live check fails a page whose first byte p75 is over its budget', async () => {
  const { overBudget, p75 } = await import('./response-budget.ts');
  assert.equal(p75([100, 400, 120, 110, 130]), 130);
  const pages = B.pages.filter((p) => p.path === '/' || p.path === '/cars');
  assert.deepEqual(overBudget(pages, { '/': [90, 95, 100, 110, 900], '/cars': [250, 260, 240, 300, 210] }), [{ path: '/cars', what: 'first byte', p75: 260, budget: 200 }]);
  assert.deepEqual(overBudget(pages, { '/': [1900, 1900, 1700, 1900, 1900] }, 'fcp_ms'), [{ path: '/', what: 'first paint', p75: 1900, budget: 1800 }]);
  assert.deepEqual(overBudget(pages, {}), []);
});
