import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGES, PORTALS, rankItems } from '../search/index-items.ts';
import { extraIndex, heroExtras } from './hero-extras.ts';

test('REQ-894: the hero extra follows the scroll position, first at the top, last at the end', () => {
  assert.equal(extraIndex(0, 600, 4), 0);
  assert.equal(extraIndex(160, 600, 4), 1);
  assert.equal(extraIndex(599, 600, 4), 3);
  assert.equal(extraIndex(5000, 600, 4), 3);
  assert.equal(extraIndex(-20, 600, 4), 0);
  assert.equal(extraIndex(300, 0, 4), 0);
  assert.equal(extraIndex(300, 600, 1), 0);
});
test('REQ-894: the hero lists each add-on name once, up to six, from the catalogue only', () => {
  assert.deepEqual(heroExtras([{ name: 'Child seat' }, { name: 'Child seat' }, { name: ' Winter tires ' }, { name: 5 }, null, { name: 'A name that is much too long to fit in the hero line' }]), ['Child seat', 'Winter tires']);
  assert.deepEqual(heroExtras(null), []);
  assert.equal(heroExtras(Array.from({ length: 9 }, (_, i) => ({ name: `Extra ${i}` }))).length, 6);
});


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
