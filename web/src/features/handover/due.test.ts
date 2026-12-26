// REQ-714: the Check-ins and check-outs tab groups what is due and filters it by kind.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapCounts, gapsOf, type GapRow } from '../car-gaps/model.ts';
import { isOdometerDoubt } from './skip.ts';
import { dueGroup, dayGlance, dueCounts, groupDue, needWords, showOf, type DueRow, KEEPING } from './due.ts';

const row = (n: string, kind: 'pickup' | 'return', at: string, late = false): DueRow => ({ booking_number: n, kind, at, vehicle: 'Car', plate: 'ABC', renter: 'R', late, minutes_late: late ? 90 : 0 });
const dayOf = (iso: string) => iso.slice(0, 10);
const rows = [row('A', 'return', '2026-12-06T15:00:00Z'), row('B', 'pickup', '2026-12-04T18:00:00Z'), row('C', 'return', '2026-12-03T15:00:00Z', true),
  row('D', 'pickup', '2026-12-05T14:00:00Z'), row('E', 'pickup', '2026-12-04T12:00:00Z', true), row('F', 'return', '2026-12-04T20:00:00Z')];

test('late first, then today, tomorrow and each later day, in time order', () => {
  const g = groupDue(rows, 'all', dayOf, '2026-12-04', '2026-12-05');
  assert.deepEqual(g.map(([k, v]) => `${k}: ${v.map((x) => x.booking_number).join('')}`), ['Late: CE', 'Today: BF', 'Tomorrow: D', '2026-12-06: A']);
});

test('the filter keeps one kind; the counts are for the whole list', () => {
  assert.deepEqual(groupDue(rows, 'pickup', dayOf, '2026-12-04', '2026-12-05').map(([k, v]) => `${k}: ${v.map((x) => x.booking_number).join('')}`), ['Late: E', 'Today: B', 'Tomorrow: D']);
  assert.deepEqual(groupDue(rows, 'return', dayOf, '2026-12-04', '2026-12-05').map(([k]) => k), ['Late', 'Today', '2026-12-06']);
  assert.deepEqual(dueCounts(rows), { all: 6, pickup: 3, return: 3 });
  assert.deepEqual(groupDue([], 'all', dayOf, '2026-12-04', '2026-12-05'), []);
});

test('an unknown filter shows everything', () => {
  assert.equal(showOf('pickup'), 'pickup');
  assert.equal(showOf('return'), 'return');
  assert.equal(showOf(undefined), 'all');
  assert.equal(showOf('x'), 'all');
});

test('REQ-1300: today and tomorrow in one line each: out, back, and how many need something', () => {
  const list: DueRow[] = [{ ...rows[1]!, needs: ['deposit', 'id'] }, { ...rows[2]!, needs: [] }, { ...rows[3]!, needs: [] }, { ...rows[5]!, needs: [] }, { ...rows[4]!, ended: true }];
  assert.deepEqual(dayGlance(list, dayOf, '2026-12-04', true), { out: 1, back: 2, need: 2 }, 'a late one counts on today and needs something; an ended booking does not count');
  assert.deepEqual(dayGlance(list, dayOf, '2026-12-05', false), { out: 1, back: 0, need: 0 });
  assert.deepEqual(needWords(list[0]!), ['No deposit', 'ID not verified']);
  assert.deepEqual(needWords({}), []);
});

test('REQ-1300: the refusal a tick answers, and the cars with something missing', () => {
  assert.equal(isOdometerDoubt('The odometer reads 369,000 km more than at check-in, in 3 days. Check the number.'), true);
  assert.equal(isOdometerDoubt('The deposit is not taken'), false);
  const g: GapRow[] = [{ vehicle_id: '1', name: 'A', plate: null, published: true, gaps: ['value', 'seats'] }, { vehicle_id: '2', name: 'B', plate: 'X', published: false, gaps: ['value'] }];
  assert.deepEqual(gapCounts(g), [['all', 'All', 2], ['value', 'Value', 2], ['seats', 'Seats', 1]]);
  assert.deepEqual(gapsOf(g, 'seats').list.map((r) => r.name), ['A']);
  assert.equal(gapsOf(g, 'nonsense').kind, 'all');
});

test('REQ-1466: a car kept past its return time is waiting for payment, not late and not today', () => {
  assert.equal(dueGroup({ late: false, keeping_until: '2026-12-29T05:00:00Z' }, '2026-12-26', '2026-12-26', '2026-12-27'), KEEPING);
});
