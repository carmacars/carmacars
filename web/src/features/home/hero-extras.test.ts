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
