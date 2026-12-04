import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, pick, playedId, readPrefs, TONES, KINDS, type Marks } from './sounds.ts';

// REQ-724: which sound a read plays, the mute, and the shared key that stops two tabs playing the same thing.
const base: Marks = { lead: 'l1', visitor: 'v1', chat: 'c1', alert: { id: 'n1', kind: 'alert' } };

test('the first read is the start: no sound when a tab opens', () => {
  assert.equal(pick(null, base, DEFAULT_PREFS), null);
});

test('nothing new, nothing plays', () => {
  assert.equal(pick(base, { ...base }, DEFAULT_PREFS), null);
  assert.equal(pick(base, { ...base, alert: { id: 'n1', kind: 'alert' } }, DEFAULT_PREFS), null);
});

test('each kind plays its own sound', () => {
  assert.equal(pick(base, { ...base, lead: 'l2' }, DEFAULT_PREFS), 'lead');
  assert.equal(pick(base, { ...base, visitor: 'v2' }, DEFAULT_PREFS), 'visitor');
  assert.equal(pick(base, { ...base, chat: 'c2' }, DEFAULT_PREFS), 'chat');
  assert.equal(pick(base, { ...base, alert: { id: 'n2', kind: 'alert' } }, DEFAULT_PREFS), 'alert');
});

test('a mark that goes away (nothing in the last day) plays nothing, its return does', () => {
  assert.equal(pick(base, { ...base, lead: null }, DEFAULT_PREFS), null);
  assert.equal(pick({ ...base, lead: null }, base, DEFAULT_PREFS), 'lead');
});

test('a notification about a lead plays the lead sound; one sound a read, chat first', () => {
  assert.equal(pick(base, { ...base, alert: { id: 'n2', kind: 'lead' } }, DEFAULT_PREFS), 'lead');
  assert.equal(pick(base, { lead: 'l2', visitor: 'v2', chat: 'c2', alert: { id: 'n2', kind: 'alert' } }, DEFAULT_PREFS), 'chat');
  assert.equal(pick(base, { ...base, visitor: 'v2', alert: { id: 'n2', kind: 'alert' } }, DEFAULT_PREFS), 'alert');
});

test('muted: nothing; one kind off: the next kind still plays', () => {
  assert.equal(pick(base, { ...base, chat: 'c2' }, { on: false, off: [] }), null);
  assert.equal(pick(base, { ...base, visitor: 'v2' }, { on: true, off: ['visitor'] }), null);
  assert.equal(pick(base, { ...base, chat: 'c2', lead: 'l2' }, { on: true, off: ['chat'] }), 'lead');
});

test('the saved choices: unreadable or missing is all on; unknown kinds are dropped', () => {
  assert.deepEqual(readPrefs(null), { on: true, off: [] });
  assert.deepEqual(readPrefs('not json'), { on: true, off: [] });
  assert.deepEqual(readPrefs('{"on":false,"off":["visitor","ring"]}'), { on: false, off: ['visitor'] });
});

test('two tabs that see the same new thing share one played key', () => {
  const now: Marks = { ...base, lead: 'l2' };
  assert.equal(playedId('lead', now), playedId('lead', { ...now }));
  assert.notEqual(playedId('lead', now), playedId('lead', { ...now, lead: 'l3' }));
});

test('every kind has a short sound of its own', () => {
  const shapes = new Set(KINDS.map((k) => JSON.stringify(TONES[k])));
  assert.equal(shapes.size, KINDS.length);
  for (const k of KINDS) assert.ok(Math.max(...TONES[k].map(([, at, len]) => at + len)) <= 0.6, k);
});
