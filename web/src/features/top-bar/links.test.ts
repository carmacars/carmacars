import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_TOP, STAFF_TOP, TOP_MAX, staffTop, topCurrent } from './links.ts';
import { readFileSync } from 'node:fs';

// AdminNav.tsx (JSX) and server/portal-access.ts (server only) do not load in node: their source is read instead
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const insuranceFns = /insurance: \[([^\]]*)\]/.exec(src('../../server/portal-access.ts'))![1]!.match(/[a-z]+/g)!;

// REQ-143: a few direct buttons beside Alerts and Account, never more than fit a 375px phone
test('every portal top bar has 2 to 4 direct buttons, each with a label and an address', () => {
  for (const links of [ADMIN_TOP, ...Object.values(STAFF_TOP)]) {
    assert.ok(links.length >= 2 && links.length <= TOP_MAX, String(links.length));
    for (const l of links) assert.ok(l.label && l.href.startsWith('/'), l.href);
  }
});

// REQ-145: the insurance dashboard one tap away, for Admin and for each staff function that may open it
test('Insurance is a top bar button for Admin and for customer service and finance, and an Admin menu link', () => {
  assert.ok(ADMIN_TOP.some((l) => l.href === '/admin/insurance-replacements'));
  assert.match(src('../admin/nav-groups.ts'), /\{ \.\.\.hub\('insurers'\), label: 'Insurance' \}/);
  assert.deepEqual([...insuranceFns].sort(), ['cs', 'finance']);
  for (const fn of insuranceFns) assert.ok(staffTop(fn, [fn]).some((l) => l.href === '/staff/insurance-replacements'), fn);
  // a fleet person who also holds finance keeps it; fleet alone and sales alone do not get it
  assert.ok(staffTop('fleet', ['fleet', 'finance']).some((l) => l.href === '/staff/insurance-replacements'));
  assert.equal(staffTop('fleet', ['fleet', 'finance']).length, TOP_MAX);
  for (const fn of ['fleet', 'sales', 'field']) assert.ok(!staffTop(fn, [fn]).some((l) => l.href.includes('insurance')), fn);
});

test('the staff buttons follow the function the screens work in, else the first held', () => {
  assert.deepEqual(staffTop('sales', ['cs', 'sales']).map((l) => l.label), ['To do', 'Requests', 'Visitors', 'Insurance']);
  assert.equal(staffTop(null, ['field'])[0]!.href, '/staff/field');
  assert.deepEqual(staffTop(null, []), []);
});

test('the current button: the most specific address, the homes only exactly', () => {
  assert.equal(topCurrent(ADMIN_TOP, '/admin')?.label, 'To do');
  assert.equal(topCurrent(ADMIN_TOP, '/admin/bookings/123')?.label, 'Bookings');
  assert.equal(topCurrent(ADMIN_TOP, '/admin/insurance-replacements/7')?.label, 'Insurance');
  assert.equal(topCurrent(ADMIN_TOP, '/admin/cars'), null);
  assert.equal(topCurrent(STAFF_TOP.finance, '/staff/owner-money')?.label, 'Owners');
});
