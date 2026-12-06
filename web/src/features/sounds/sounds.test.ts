import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, merge, pick, playedId, readPrefs, TONES, KINDS, type Marks } from './sounds.ts';

// REQ-724: which sound a read plays, the mute, and the shared key that stops two tabs playing the same thing.
const base: Marks = { lead: 100, visitor: 100, chat: 7, alert: { at: 100, kind: 'alert' } };
const seen = merge(null, base);

test('the first read is the start: no sound when a tab opens', () => {
  assert.equal(pick(null, base, DEFAULT_PREFS), null);
});

test('nothing new, nothing plays', () => {
  assert.equal(pick(seen, { ...base }, DEFAULT_PREFS), null);
});

test('each kind plays its own sound', () => {
  assert.equal(pick(seen, { ...base, lead: 101 }, DEFAULT_PREFS), 'lead');
  assert.equal(pick(seen, { ...base, visitor: 101 }, DEFAULT_PREFS), 'visitor');
  assert.equal(pick(seen, { ...base, chat: 8 }, DEFAULT_PREFS), 'chat');
  assert.equal(pick(seen, { ...base, alert: { at: 101, kind: 'alert' } }, DEFAULT_PREFS), 'alert');
});

test('a mark that falls back (a notification read, a lead closed) or goes away plays nothing, now or later', () => {
  assert.equal(pick(seen, { ...base, alert: { at: 50, kind: 'alert' } }, DEFAULT_PREFS), null);
  assert.equal(pick(seen, { ...base, lead: null, alert: null }, DEFAULT_PREFS), null);
  const after = merge(seen, { ...base, lead: null, alert: { at: 50, kind: 'alert' } });
  assert.equal(pick(after, base, DEFAULT_PREFS), null);
  assert.equal(pick(after, { ...base, lead: 120 }, DEFAULT_PREFS), 'lead');
});

test('a notification about a lead plays the lead sound; one sound a read, chat first', () => {
  assert.equal(pick(seen, { ...base, alert: { at: 101, kind: 'lead' } }, DEFAULT_PREFS), 'lead');
  assert.equal(pick(seen, { lead: 101, visitor: 101, chat: 8, alert: { at: 101, kind: 'alert' } }, DEFAULT_PREFS), 'chat');
  assert.equal(pick(seen, { ...base, visitor: 101, alert: { at: 101, kind: 'alert' } }, DEFAULT_PREFS), 'alert');
});

test('muted: nothing; one kind off: the next kind still plays', () => {
  assert.equal(pick(seen, { ...base, chat: 8 }, { on: false, off: [] }), null);
  assert.equal(pick(seen, { ...base, visitor: 101 }, { on: true, off: ['visitor'] }), null);
  assert.equal(pick(seen, { ...base, chat: 8, lead: 101 }, { on: true, off: ['chat'] }), 'lead');
});

test('the saved choices: unreadable or missing is all on; unknown kinds are dropped', () => {
  assert.deepEqual(readPrefs(null), { on: true, off: [] });
  assert.deepEqual(readPrefs('not json'), { on: true, off: [] });
  assert.deepEqual(readPrefs('{"on":false,"off":["visitor","ring"]}'), { on: false, off: ['visitor'] });
});

test('two tabs that see the same new thing share one played key', () => {
  const now: Marks = { ...base, lead: 101 };
  assert.equal(playedId('lead', now), playedId('lead', { ...now }));
  assert.notEqual(playedId('lead', now), playedId('lead', { ...now, lead: 102 }));
});

test('every kind has a short sound of its own', () => {
  const shapes = new Set(KINDS.map((k) => JSON.stringify(TONES[k])));
  assert.equal(shapes.size, KINDS.length);
  for (const k of KINDS) assert.ok(Math.max(...TONES[k].map(([, at, len]) => at + len)) <= 0.6, k);
});
