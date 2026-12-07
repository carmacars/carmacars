// REQ-558: a check-in or check-out skips its photos, with the skip recorded.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKIP_REASON, skipPayload, skipProblem, skipReason } from './skip.ts';

test('the skip says why; the database gets "Photos skipped: ..." (5 characters at least)', () => {
  assert.equal(skipReason('  no time  '), 'Photos skipped: no time');
  assert.ok(skipReason(SKIP_REASON).length > 5);
  assert.match(skipProblem('', '', '') ?? '', /why/);
  assert.match(skipProblem('ab', '', '') ?? '', /why/);
  assert.equal(skipProblem('no time', '', ''), null);
});

test('the readings are optional, but not wrong', () => {
  assert.equal(skipProblem('no time', '45,210', '75'), null);
  assert.match(skipProblem('no time', '45k', '') ?? '', /kilometres/);
  assert.match(skipProblem('no time', '', '120') ?? '', /0 to 100/);
  assert.match(skipProblem('no time', '', 'half') ?? '', /0 to 100/);
});

test('the request: the record-now path, the time and readings when given, the pickup extras kept', () => {
  assert.deepEqual(skipPayload({ booking: 'CC-1', kind: 'return', typed: 'no time', km: '', fuel: '' }),
    { booking: 'CC-1', kind: 'return', at: null, odometer_km: null, fuel_pct: null, reason: 'Photos skipped: no time' });
  assert.deepEqual(skipPayload({ booking: 'CC-1', kind: 'pickup', at: '2026-12-04T15:00:00.000Z', typed: 'no time', km: '45,210', fuel: '75', extra: { deposit_pending_reason: 'tomorrow' } }),
    { deposit_pending_reason: 'tomorrow', booking: 'CC-1', kind: 'pickup', at: '2026-12-04T15:00:00.000Z', odometer_km: '45210', fuel_pct: '75', reason: 'Photos skipped: no time' });
});
