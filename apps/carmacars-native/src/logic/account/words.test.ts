import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cents, num } from './words.ts';

test('money with cents and numbers, as the account pages write them', () => {
  assert.equal(cents(2500), '$25.00');
  assert.equal(cents(123456), '$1,234.56');
  assert.equal(cents(-5), '-$0.05');
  assert.equal(cents(null), '');
  assert.equal(num(12345), '12,345');
  assert.equal(num(-1200), '-1,200');
});
