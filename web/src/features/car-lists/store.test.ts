import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPS, parseList, pick, pushRecent, toggle } from './store.ts';

test('a stored list is cleaned: only slugs, no repeats, never past the cap', () => {
  assert.deepEqual(parseList('["a-1","b","a-1"]', 4), ['a-1', 'b']);
  assert.deepEqual(parseList('["ok","<script>","x y",5,null]', 4), ['ok']);
  assert.deepEqual(parseList('["a","b","c"]', 2), ['a', 'b']);
  assert.deepEqual(parseList('not json', 4), []);
  assert.deepEqual(parseList('{"a":1}', 4), []);
  assert.deepEqual(parseList(null, 4), []);
});

test('compare holds 4 and refuses the 5th; a second tap takes a car out', () => {
  let l: string[] = [];
  for (const s of ['a', 'b', 'c', 'd']) l = toggle(l, s, CAPS.compare).list;
  assert.equal(l.length, 4);
  const r = toggle(l, 'e', CAPS.compare);
  assert.equal(r.full, true);
  assert.deepEqual(r.list, l);
  assert.deepEqual(toggle(l, 'b', CAPS.compare).list, ['a', 'c', 'd']);
  assert.deepEqual(toggle([], 'bad slug', 4), { list: [], full: false });
});

test('recently viewed puts the newest first, keeps each car once and drops the oldest', () => {
  assert.deepEqual(pushRecent(['a', 'b', 'c'], 'b', 3), ['b', 'a', 'c']);
  assert.deepEqual(pushRecent(['a', 'b', 'c'], 'd', 3), ['d', 'a', 'b']);
  assert.deepEqual(pushRecent(['a'], 'bad slug', 3), ['a']);
});

test('pick keeps the list order and leaves out a car that is gone', () => {
  const cars = [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }];
  assert.deepEqual(pick(cars, ['c', 'x', 'a']).map((c) => c.slug), ['c', 'a']);
});
