import { test } from 'node:test';
import { railPick, railPool } from './rail-pool.ts';
import { pinnedFirst } from '../fleet/pinned.ts';
import { firstFree, STEP } from '../live/clear-of.ts';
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

test('REQ-318: the home rail gets a short pool of cars, every car within a day, featured first when chosen by hand', () => {
  const fleet = Array.from({ length: 180 }, (_, i) => ({ id: i, is_featured: i >= 170 }));
  const seen = new Set<number>();
  for (let h = 0; h < 24; h++) { const p = railPool(fleet, true, h); assert.equal(p.length, 21); p.forEach((c) => seen.add(c.id)); }
  assert.equal(seen.size, 180);
  assert.deepEqual(railPool(fleet, false, 5, 12).map((c) => c.id), [170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 0, 1]);
  assert.equal(railPool(fleet.slice(0, 5), true, 9).length, 5);
  // REQ-1017: cars with a studio (edited) first photo lead, and the others still get their turn
  const mixed = fleet.map((c) => ({ ...c, cover: { generated: c.id % 11 === 0 } })), all = new Set<number>();
  for (let h = 0; h < 24; h++) { const p = railPool(mixed, true, h); assert.equal(p.length, 21); assert.equal(p.filter((c) => c.cover.generated).length, 7); p.forEach((c) => all.add(c.id)); }
  assert.equal(all.size, 180);
  assert.deepEqual(railPick([4, 0, 3, 1, 2, 5, 6], (i) => i > 1 && i < 6, 5), [4, 3, 2, 5, 0]);
  // REQ-197, REQ-1317: no example car while there are real ones, and a car with a sample photo comes last
  const odd = fleet.slice(0, 8).map((c) => ({ ...c, is_sample: c.id === 2, cover: { placeholder: c.id === 0 } }));
  assert.deepEqual(railPool(odd, true, 3).map((c) => c.id), [1, 3, 4, 5, 6, 7, 0]);
  // an Admin's pinned car stands first at every hour, and stays first when the pool is shuffled
  const pins = fleet.map((c) => ({ ...c, pinned: c.id === 90 }));
  for (const random of [true, false]) { const p = railPool(pins, random, 3); assert.equal(p[0]!.id, 90); assert.equal(p.length, 21); assert.equal(p.filter((c) => c.id === 90).length, 1); }
  assert.deepEqual(railPick([4, 0, 3, 1, 2], (i) => i > 1, 3, (i) => i === 0), [0, 4, 3]);
  const cars = ['a', 'b', 'c'].map((slug) => ({ slug }));
  assert.deepEqual(pinnedFirst(cars, [{ slug: 'c', pinned: true }, { slug: 'b', pinned: true }, { slug: 'a' }]).map((c) => c.slug), ['c', 'b', 'a']);
  assert.equal(pinnedFirst(cars, [{ slug: 'c' }]), cars);
});

test('REQ-1317: the chat button moves up to the first place with no control under it, or waits out of sight', () => {
  assert.equal(firstFree(() => false), 0);
  assert.equal(firstFree((up) => up < 2 * STEP), 2 * STEP);
  assert.equal(firstFree(() => true), null);
});

// REQ-1400 (reel DhUZ49IRRj7): a mistyped email says what is wrong, and recent picks are pages only, newest first.
import { emailHint } from '../../portable/motion/feedback.ts';
import { addRecent, readRecent } from '../search/index-items.ts';

test('REQ-1400: the email hint names the mistake and passes a good address', () => {
  assert.equal(emailHint('alex@gmailcom'), 'Missing a dot after the @');
  assert.equal(emailHint('alex.example.test'), 'Missing the @');
  assert.equal(emailHint('alex@'), 'Missing the part after the @');
  assert.equal(emailHint('alex@example.test'), null);
  assert.equal(emailHint(''), null);
});
test('REQ-1400: recent picks keep five, newest first, and only same-site paths', () => {
  let list = readRecent(null);
  for (const n of [1, 2, 3, 4, 5, 6, 3]) list = addRecent(list, { label: `P${n}`, href: `/p${n}` });
  assert.deepEqual(list.map((r) => r.href), ['/p3', '/p6', '/p5', '/p4', '/p2']);
  assert.deepEqual(readRecent('[{"label":"x","href":"//evil.example"},{"label":"y","href":"javascript:1"}]'), []);
  assert.deepEqual(readRecent('not json'), []);
});
