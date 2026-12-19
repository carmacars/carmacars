import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinSpoken } from './speak-core.ts';

// REQ-1190: spoken words go to the end of what is typed, never replace it, and stop at the box's limit
test('spoken words are added after the typed ones', () => {
  assert.equal(joinSpoken('Renter called', 'wants an SUV'), 'Renter called wants an SUV');
  assert.equal(joinSpoken('', '  a quote for three days  '), 'a quote for three days');
  assert.equal(joinSpoken('kept', '   '), 'kept');
  assert.equal(joinSpoken('abcdef', 'ghijkl', 8), 'abcdef g');
});
