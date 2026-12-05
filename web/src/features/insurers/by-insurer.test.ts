import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byInsurer } from './by-insurer.ts';

test('REQ-577: insurer rows add up by company, the rate weighted by days', () => {
  const r = byInsurer([
    { insurer_id: 'a', insurer: 'A', bookings: 2, days: 10, average_rate_cents: 6000, billed_cents: 70000, paid_cents: 50000, outstanding_cents: 20000 },
    { insurer_id: 'a', insurer: 'A', bookings: 1, days: 5, average_rate_cents: 9000, billed_cents: 50000, paid_cents: 50000, outstanding_cents: 0 },
    { insurer_id: 'b', insurer: 'B', bookings: 1, days: 3, average_rate_cents: null, billed_cents: 10000, outstanding_cents: 10000 }]);
  assert.deepEqual(r.map((x) => [x.insurer_id, x.bookings, x.days, x.average_rate_cents, x.billed_cents, x.paid_cents, x.outstanding_cents]),
    [['a', 3, 15, 7000, 120000, 100000, 20000], ['b', 1, 3, null, 10000, 0, 10000]]);
});
