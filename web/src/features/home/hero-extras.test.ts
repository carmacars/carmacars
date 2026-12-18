import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGES, PORTALS, rankItems } from '../search/index-items.ts';

const all = [...PORTALS, ...PAGES];
const top = (q: string) => rankItems(all, q).map((i) => i.h);

test('REQ-199: a visitor and an investor searching "investor" reach the investor portal', () => {
  assert.ok(top('investor').includes('/investor'));
  assert.ok(top('investor portal').includes('/investor'));
});
test('REQ-199: a renter finds their account, an owner the owner portal, staff the staff sign-in', () => {
  assert.equal(top('my booking')[0], '/account');
  assert.ok(top('owner login').includes('/owner'));
  assert.ok(top('staff').includes('/staff'));
});

// REQ-1185 (owner Dec 15: the cars driving by on the home page shrank): the parade's slot padding is a % of the PARADE width
// (2 x n car widths), so a fixed % grows with the car count and ate the car. The car's share of its slot must stay above 90%
// for any n. node --test (npm run test:unit)
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../../styles/pages.css', import.meta.url), 'utf8');
const rule = /\.slot-cars__slot\s*\{[^}]*padding-inline:\s*([^;]+);/.exec(css);

test('the parade slot padding shrinks with the car count', () => {
  assert.ok(rule, 'rule .slot-cars__slot with padding-inline exists');
  const m = /^calc\(\s*([\d.]+)%\s*\/\s*var\(--n\)\s*\)$/.exec(rule![1]!.trim());
  assert.ok(m, `padding-inline must be calc(X% / var(--n)), got ${rule![1]}`);
  for (const n of [1, 5, 20, 60, 200]) {
    const W = 2 * n; // parade width in car widths
    const pad = (Number(m![1]) / 100 / n) * W; // one side, in car widths
    const share = 1 - 2 * pad; // the slot is one car width wide
    assert.ok(share > 0.9, `n=${n}: the car keeps ${(share * 100).toFixed(0)}% of its slot`);
  }
});
