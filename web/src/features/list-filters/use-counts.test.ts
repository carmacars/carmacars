import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterUseRows, newlyUsed } from './use-counts.ts';

test('REQ-453: only a filter whose value is new counts as a use', () => {
  const cur: Record<string, string> = { status: 'paid', sort: '', q: 'abc' };
  assert.deepEqual(newlyUsed(['status', 'sort', 'q'], (n) => cur[n] ?? null, {}), ['status', 'q']);
  assert.deepEqual(newlyUsed(['status', 'sort', 'q'], (n) => cur[n] ?? null, { status: 'paid', q: 'abc' }), []);
  assert.deepEqual(newlyUsed(['status'], (n) => cur[n] ?? null, { status: 'open' }), ['status']);
});
test('REQ-453: the report lists the most used filter first', () => {
  const r = filterUseRows([{ list: 'b', filter: 'x', uses: 1, days: 1 }, { list: 'a', filter: 'y', uses: 5, days: 2 }, { list: 'a', filter: 'x', uses: 1, days: 1 }]);
  assert.deepEqual(r.map((x) => `${x.list}.${x.filter}`), ['a.y', 'a.x', 'b.x']);
});
