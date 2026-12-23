import test from 'node:test';
import assert from 'node:assert/strict';
import { messageFor, owed, MAX_LINES, pairExpired, PAIR_TTL_MS } from './compose.mjs';

const rel = (date, staff) => ({ date, seq: 0, summary: 's', sections: staff ? { staff } : { owners: ['x'] } });

test('a release with staff words becomes one short post', () => {
  const m = messageFor('u20261212', rel('2026-12-12', ['One', 'Two']));
  assert.equal(m.id, 'u20261212');
  assert.match(m.text, /^CarmaCars update, December 12\n\n• One\n• Two\n\nOpen What's new/);
  assert.ok(!/[\u2013\u2014]/.test(m.text));
});
test('a release with nothing for staff is not posted', () => {
  assert.equal(messageFor('u20261212', rel('2026-12-12', null)), null);
});
test('a long release is cut to the first lines with a count', () => {
  const items = Array.from({ length: MAX_LINES + 3 }, (_, i) => `Item ${i}`);
  const m = messageFor('u20261212', rel('2026-12-12', items));
  assert.match(m.text, /• and 3 more/);
  assert.ok(!m.text.includes(`Item ${MAX_LINES}`));
});
test('owed: only per-day releases since the date, not already on the server, oldest first', () => {
  const data = { releases: { r50: rel('2026-11-24', ['old']), u20261211: rel('2026-12-11', ['a']), u20261212: rel('2026-12-12', ['b']), u20261213: rel('2026-12-13', ['c']) } };
  assert.deepEqual(owed(data, '2026-12-12', ['u20261213']).map((m) => m.id), ['u20261212']);
  assert.deepEqual(owed(data, '2026-12-11', []).map((m) => m.id), ['u20261211', 'u20261212', 'u20261213']);
});
test('a pair request is dropped after one pair run, so the server stops asking WhatsApp for codes (REQ-1215)', () => {
  assert.equal(pairExpired(0, PAIR_TTL_MS), false);
  assert.equal(pairExpired(0, PAIR_TTL_MS + 1), true);
});
