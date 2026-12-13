import test from 'node:test';
import assert from 'node:assert/strict';
import { isBait, names } from './filter-safe.mjs';

test('ad filter bait names are found, prefixed names pass', () => {
  for (const n of ['ad', 'ad-card', 'ad__rail', 'ads-chart', 'banner', 'promo', 'sponsored-row', 'Advert']) assert.equal(isBait(n), true, n);
  for (const n of ['adm', 'adm-card', 'adm__rail', 'addon', 'admin', 'ph-banner', 'sk-promo', 'adventure']) assert.equal(isBait(n), false, n);
});

test('names reads css selectors and tsx class names and ids', () => {
  assert.deepEqual(names('.adm-a .ad-b:hover { background: url(x.ad-c.png) }', 'a.css').map((x) => x.name), ['adm-a', 'ad-b']);
  const got = new Set(names('<p className="x ad-y" id="ad-z" />', 'a.tsx').map((x) => x.name));
  assert.deepEqual([...got].sort(), ['ad-y', 'ad-z', 'x']);
});
