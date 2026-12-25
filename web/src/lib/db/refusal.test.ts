import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_WORDS, refusalMessage } from './refusal.ts';
import { newRowValues } from '../row-values.ts';

test('a database refusal is shown as written', () => { assert.equal(refusalMessage(new Error('ERROR: The car is not free')), 'The car is not free'); });
test('an error without words still says something', () => {
  assert.equal(refusalMessage(new Error('')), NO_WORDS);
  assert.equal(refusalMessage(null), NO_WORDS);
  assert.equal(refusalMessage(new Error('ERROR:   ')), NO_WORDS);
});

test('REQ-1323: an expense with no HST is saved: an empty field is left out of a new row, and kept in a change or a setting', () => {
  const v = { amount_cents: 2000, hst_cents: null };
  assert.deepEqual(newRowValues('company_expenses', v), { amount_cents: 2000 });
  assert.deepEqual(newRowValues('company_expenses', v, 'id'), v);
  assert.deepEqual(newRowValues('site_settings', v), v);
});
