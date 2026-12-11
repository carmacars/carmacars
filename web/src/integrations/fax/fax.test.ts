import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faxNumber } from './number.ts';
test('REQ-694: a fax number is made into +1 and ten digits, or refused', () => {
  assert.equal(faxNumber('(416) 555-0123'), '+14165550123');
  assert.equal(faxNumber('1 416 555 0123'), '+14165550123');
  assert.equal(faxNumber('+44 20 7946 0958'), '+442079460958');
  assert.equal(faxNumber('555-0123'), null);
});
