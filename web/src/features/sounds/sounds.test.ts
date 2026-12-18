// REQ-1192: a new lead, visitor, chat or notification shows a line on screen even when its sound cannot play. node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cue, KIND_LABEL } from './sounds.ts';

test('a new thing always shows its line, the sound only when the tab can play', () => {
  assert.deepEqual(cue('lead', true), { pill: KIND_LABEL.lead, sound: true });
  assert.deepEqual(cue('visitor', false), { pill: KIND_LABEL.visitor, sound: false });
  assert.deepEqual(cue(null, true), { pill: null, sound: false });
});
