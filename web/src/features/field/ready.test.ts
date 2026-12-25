import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingAtDoor, moneyLines } from './ready.ts';

const all = { signed: true, drivers_accepted: true, coverage: true, calendar: true, identity: true, deposit: 'taken' };
const door = { match: true, stopped: false, unattended: false };
const keys = (r: Partial<typeof all>, d: Partial<typeof door> = {}) => missingAtDoor({ ...all, ...r }, { ...door, ...d }).map((m) => m.key);

test('REQ-1367: good to go only with nothing missing', () => {
  assert.deepEqual(keys({}), []);
  assert.deepEqual(keys({ deposit: 'waived' }), []);
});
test('REQ-1367: an ID approved earlier still needs the match at the door, except unattended', () => {
  assert.deepEqual(keys({}, { match: false }), ['id']);
  assert.deepEqual(keys({}, { match: false, unattended: true }), []);
  assert.deepEqual(keys({ identity: false }), ['id']);
});
test('REQ-1367: only what is missing is listed', () => {
  assert.deepEqual(keys({ signed: false, deposit: 'declined' }), ['agreement', 'deposit']);
  assert.deepEqual(keys({ calendar: false, coverage: false, drivers_accepted: false }), ['drivers', 'payment', 'coverage']);
});
test('REQ-1367: not a match stops everything', () => {
  assert.deepEqual(keys({ deposit: 'not_taken' }, { stopped: true }), ['stopped']);
});
test('REQ-1367: unpaid money is listed with its amount; reported, pay later and insurer are not "unpaid"', () => {
  const m = { open_cents: 87950, deposit_cents: 100000, pay_later: false, insurer: false, reported: null };
  const k = (over: object) => missingAtDoor(all, door, { ...m, ...over }).map((x) => x.text);
  assert.deepEqual(k({}), ['Rental not paid: $879.50']);
  for (const over of [{ reported: 'rental' }, { pay_later: true }, { insurer: true }, { plan: true }, { open_cents: 0 }]) assert.deepEqual(k(over), []);
  assert.deepEqual(moneyLines({ ...m, open_cents: 0 }, 'taken'), ['Rental: paid', 'Deposit: $1,000.00 received']);
});
test('REQ-1367: a silent tracker is not good to go', () => {
  assert.deepEqual(missingAtDoor(all, { ...door, tracker: false }).map((x) => x.key), ['tracker']);
});
