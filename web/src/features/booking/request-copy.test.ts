import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { REQUEST_NEXT, REQUEST_ONE_LINE, REQUEST_POINTS, REQUEST_TITLE } from './request-copy.ts';

// REQ-822: the three points every request touchpoint must carry, and the rules for the wording.
const all = [REQUEST_TITLE, REQUEST_ONE_LINE, ...REQUEST_POINTS, ...REQUEST_NEXT.flat()].join(' ');
describe('request wording (REQ-822)', () => {
  it('says: not a booking, an estimate that may go up or down, a salesperson sends an offer', () => {
    assert.match(REQUEST_TITLE, /not a booking/i);
    assert.match(REQUEST_POINTS.join(' '), /estimate/i);
    assert.match(REQUEST_POINTS.join(' '), /higher or lower/i);
    assert.match(REQUEST_POINTS.join(' '), /salesperson .*offer/i);
    assert.match(REQUEST_ONE_LINE, /estimate .*up or down/i);
  });
  it('has no dash characters, no email address and no phone number (REQ-613)', () => {
    assert.doesNotMatch(all, /[–—]/);
    assert.doesNotMatch(all, /@|\d{3}[ -]?\d{3}[ -]?\d{4}/);
  });
});
