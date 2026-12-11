import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cash, day, dollars } from './owner-money.ts';

// The amounts and dates an owner reads on a statement or an invoice match the website's.
test('money is written with cents and a minus sign, as the site writes it', () => {
  assert.equal(cash(123456), '$1,234.56');
  assert.equal(cash(-500), '−$5.00');
  assert.equal(cash(0), '$0.00');
  assert.equal(dollars(2500), '$25');
  assert.equal(dollars(2550), '$25.50');
});
test('a statement date is the calendar day, whatever the phone time zone', () => {
  assert.equal(day('2026-11-20'), 'Fri, Nov 20, 2026');
  assert.equal(day('2026-11-01T04:00:00Z'), 'Sun, Nov 1, 2026');
  assert.equal(day(null), '');
});
