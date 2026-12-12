import test from 'node:test';
import assert from 'node:assert/strict';
import { groupFanout } from './group.ts';
import type { AlertItem } from './types.ts';

// REQ-865 (Abbas Dec 11): a notice to many people is one entry named by its group, with the names behind a tap
const item = (id: string, who: string, at: string, what = 'Your November statement: $600.00'): AlertItem =>
  ({ id, code: 'staff_alert_digest', tier: 'digest', title: `Sent to ${who}: ${what}`, body: null, url: '/x', created_at: at, read_at: null, snoozed_until: null, group: 'Owners' });

test('copies of one notice become one entry named by the group', () => {
  const r = groupFanout([item('a', 'Olivia', '2026-12-11T15:00:00Z'), item('b', 'Fiona', '2026-12-11T15:01:00Z'), item('c', 'Omar', '2026-12-11T15:02:00Z')]);
  assert.equal(r.length, 1);
  assert.equal(r[0]!.title, 'Sent to All owners: Your November statement: $600.00');
  assert.deepEqual(r[0]!.names, ['Olivia', 'Fiona', 'Omar']);
  assert.deepEqual(r[0]!.ids, ['a', 'b', 'c']);
});
test('one person keeps the name, and a different notice stays separate', () => {
  const r = groupFanout([item('a', 'Olivia', '2026-12-11T15:00:00Z'), item('b', 'Fiona', '2026-12-11T15:01:00Z', 'Payout sent: $5.00')]);
  assert.equal(r.length, 2);
  assert.equal(r[0]!.title, 'Sent to Olivia: Your November statement: $600.00');
});
