import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchCss } from './css';

// REQ-1323: the site hides a part and shows it again on a phone (the scorecard's weeks): the app shows it too
test('a later rule that shows a part undoes display: none', () => {
  assert.equal(matchCss('div', ['wkg-phone']).hide, false);
  assert.equal(matchCss('div', ['wkg-wide']).hide, true);
});

// REQ-1323: a row's button the sheet puts under its words stays under them (it was one word a line in the mark's column)
test('a cell the sheet puts in the second column keeps its column', () => {
  assert.equal(matchCss('span', ['ob-step__act']).h.start, 2);
});
