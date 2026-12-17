import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ourPlace } from './our-place.ts';

// REQ-571: when delivery is removed the offer shows the CarmaCars pickup address.
test('the delivery address is kept while there is one', () => {
  assert.equal(ourPlace('12 King St, Toronto', '1 Main St, Toronto'), '12 King St, Toronto');
});
test('the CarmaCars address shows once delivery is removed', () => {
  assert.equal(ourPlace(null, '1 Main St, Toronto, ON'), 'Our location, 1 Main St, Toronto, ON');
});
test('no address on file gives null so the old wording stays', () => {
  assert.equal(ourPlace(null, null), null);
});
