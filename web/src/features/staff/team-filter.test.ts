import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterStaff, hiddenCount, isVerifyAccount } from './team-filter.ts';

const rows = [
  { id: '1', full_name: 'Ana Example', email: 'ana@example.test', status: 'active', roles: ['va'] },
  { id: '2', full_name: 'Bo Example', email: 'bo@example.test', status: 'inactive' },
  { id: '3', full_name: 'Cy Example', email: 'cy@example.test', status: 'pending' },
  { id: '4', full_name: 'Verify Bot', email: 'verify@example.test', status: 'active' }];

test('REQ-611: only current staff and live approvals by default', () => {
  assert.deepEqual(filterStaff(rows, { waiting: new Set(['3']) }).map((r) => r.id), ['1', '3']);
  assert.equal(hiddenCount(rows, new Set(['3'])), 2);
});
test('REQ-611: previous hires and verify accounts show when asked', () => {
  assert.equal(filterStaff(rows, { all: true }).length, 4);
  assert.ok(isVerifyAccount(rows[3]!)); assert.ok(!isVerifyAccount(rows[0]!));
});
test('REQ-708: search finds a person, hidden or not', () => {
  assert.deepEqual(filterStaff(rows, { q: ' BO@ ' }).map((r) => r.id), ['2']);
  assert.deepEqual(filterStaff(rows, { q: 'ana@' }).map((r) => r.id), ['1']);
});

import { filterApprovals } from './team-filter.ts';
test('REQ-611: the search filters the approvals section too', () => {
  const rows = [{ name: 'Ana Example', functions: ['cs'] }, { name: 'Bo Example', functions: ['sales'] }];
  assert.equal(filterApprovals(rows, '').length, 2);
  assert.deepEqual(filterApprovals(rows, 'bo').map((r) => r.name), ['Bo Example']);
  assert.deepEqual(filterApprovals(rows, 'cs').map((r) => r.name), ['Ana Example']);
});
