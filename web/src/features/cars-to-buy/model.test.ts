import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demandOf, rankCarTypes, rankClasses, type CarTypeRow } from './model.ts';

const row = (o: Partial<CarTypeRow>): CarTypeRow => ({ make: 'Toyota', model: 'RAV4', class: 'suv', cars: 1, views: 0, requests: 0, offers: 0, bookings: 0, calls: 0, messages: 0, emails: 0, leads: 0, days: 0, ...o });

test('REQ-853: every signal is weighted', () => {
  assert.equal(demandOf(row({ views: 10, requests: 1, offers: 1, bookings: 1, calls: 1, messages: 1, emails: 1, leads: 1 })), 10 + 8 + 10 + 15 + 6 + 4 + 4 + 8);
});

test('REQ-853: types rank by demand per car with buy, hold, pass and too-little advice', () => {
  const r = rankCarTypes([
    row({ model: 'RAV4', cars: 2, bookings: 10, requests: 10, days: 150 }),
    row({ model: 'Corolla', class: 'economy', cars: 2, bookings: 3, requests: 3, views: 20 }),
    row({ model: 'Civic', class: 'economy', cars: 2, views: 25, days: 5 }),
    row({ model: 'Fiat', class: 'economy', cars: 1, views: 3 })
  ], 90);
  assert.deepEqual(r.map((x) => x.model), ['RAV4', 'Corolla', 'Civic', 'Fiat']);
  assert.deepEqual(r.map((x) => x.verdict), ['buy', 'hold', 'pass', 'few']);
});

test('REQ-853: heavy demand on an idle car is not Buy more', () => {
  const r = rankCarTypes([row({ model: 'CTS', cars: 1, views: 600, requests: 40, days: 5 }), row({ model: 'Civic', cars: 1, views: 25, days: 20 })], 90);
  assert.equal(r[0]!.model, 'CTS');
  assert.equal(r[0]!.verdict, 'hold');
});

test('REQ-853: a class adds up its types', () => {
  const c = rankClasses([row({ cars: 1, views: 5 }), row({ model: 'CR-V', cars: 2, views: 7 })], 30);
  assert.equal(c.length, 1);
  assert.equal(c[0]!.make, 'suv');
  assert.equal(c[0]!.cars, 3);
  assert.equal(c[0]!.views, 12);
});
