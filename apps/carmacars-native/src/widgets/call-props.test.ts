import test from 'node:test';
import assert from 'node:assert/strict';
import { callProps } from './props.ts';

// REQ-1191: the call timer Live Activity follows the staff phone and never shows a name or a number
test('call timer: ringing has no clock, a connected call counts up from its start, idle ends it', () => {
  const now = Date.parse('2026-12-21T15:00:00Z');
  assert.equal(callProps('idle', undefined, now), null);
  assert.equal(callProps('problem', undefined, now), null);
  assert.deepEqual(callProps('ringing_in', undefined, now), { title: 'Incoming call', detail: 'CarmaCars line', since: '2026-12-21T15:00:00.000Z', connected: false });
  assert.equal(callProps('calling', undefined, now)?.title, 'Calling');
  const live = callProps('in_call', Date.parse('2026-12-21T14:58:00Z'), now)!;
  assert.equal(live.connected, true);
  assert.equal(live.since, '2026-12-21T14:58:00.000Z');
  assert.equal(JSON.stringify(live).includes('+1'), false);
});
