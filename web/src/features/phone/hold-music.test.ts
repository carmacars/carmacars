import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_GAIN, HOLD_NOTES, NOTE_MS, noteAt, startHoldMusic } from './hold-music.ts';

test('REQ-638: the hold tune loops forever through its notes', () => {
  assert.equal(noteAt(0), HOLD_NOTES[0]);
  assert.equal(noteAt(HOLD_NOTES.length), HOLD_NOTES[0]);
  assert.equal(noteAt(-1), HOLD_NOTES.at(-1));
  assert.ok(HOLD_NOTES.every((f) => f > 100 && f < 1500), 'every note is in the range of a phone line');
  assert.ok(NOTE_MS >= 400 && HOLD_GAIN > 0 && HOLD_GAIN < 0.3, 'slow and soft');
});

test('REQ-638: no Web Audio means no music, never an error', () => {
  assert.equal(startHoldMusic(), null);
});
