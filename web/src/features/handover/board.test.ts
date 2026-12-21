import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardSteps, openSteps, type BoardRow } from './board.ts';

const row = (o: Partial<BoardRow> = {}): BoardRow => ({ booking_number: 'CC-1', vehicle: 'Car', renter: 'A', pickup_at: '2026-12-05T15:00:00Z', return_at: '2026-12-08T15:00:00Z', blocks_calendar: true,
  payment_open: true, due_cents: 45200, pickup_open: true, pickup_late: false, ...o });

test('REQ-190: a confirmed booking with no payment and no pickup shows two open steps', () => {
  const s = boardSteps(row());
  assert.deepEqual(s.map((x) => [x.key, x.open]), [['payment', true], ['pickup', true]]);
  assert.equal(s[0]!.label, 'Payment not recorded: $452.00 due');
  assert.equal(s[1]!.label, 'Pickup not recorded yet');
  assert.equal(openSteps([row()]), 2);
});

test('REQ-190: each step closes by itself, and a pickup past its time says so', () => {
  assert.deepEqual(boardSteps(row({ payment_open: false, due_cents: 0 })).map((x) => x.open), [false, true]);
  assert.equal(boardSteps(row({ payment_open: false, pickup_open: false }))[1]!.label, 'Picked up');
  const late = boardSteps(row({ pickup_late: true }))[1]!;
  assert.equal(late.late, true);
  assert.match(late.label, /time has passed/);
  assert.equal(openSteps([row(), row({ payment_open: false })]), 3);
  assert.equal(openSteps([]), 0);
});
