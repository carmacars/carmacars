import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// REQ-318: every page of the budget has numbers, the numbers keep to the limits unless the page says why not, and the
// portals are all covered. web/tests/e2e/response-budget.spec.ts measures against this file.
const root = new URL('../../../', import.meta.url);
const B = JSON.parse(readFileSync(new URL('docs/perf/response-budget.json', root), 'utf8')) as {
  limits: { ttfb_ms: number; fcp_ms: number };
  pages: Array<{ path: string; portal: string; ttfb_ms: number; fcp_ms: number; baseline: string; above_limit?: boolean; note?: string }>;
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
test('response budget: public, renter, owner, admin and staff are all covered, and each page exists', () => {
  assert.deepEqual([...new Set(B.pages.map((p) => p.portal))].sort(), ['admin', 'owner', 'public', 'renter', 'staff']);
  for (const p of B.pages) {
    const dir = p.path === '/' ? 'app' : `app${p.path.replace(/^(\/[^/]+)\/.*$/, '$1').replace(/\/$/, '')}`;
    assert.ok(existsSync(new URL(`web/src/${dir}`, root)) || p.path.startsWith('/cars/'), `${p.path} has a folder under web/src/app`);
  }
});
