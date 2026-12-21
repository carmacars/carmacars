import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEEP_MS, fieldKey, snapshot, toRestore, type Field } from './keep-input.ts';

// REQ-721: what a person typed survives the reload for a new build: same page, empty fields only, never secrets.
const f = (o: Field): Field => ({ tagName: 'INPUT', type: 'text', value: '', ...o });

test('the fields kept: typed text and ticked boxes; never passwords, cards, codes, licences, files or disabled fields', () => {
  const k = snapshot([f({ name: 'note', value: 'call back at 5' }), f({ name: 'password', type: 'password', value: 'x' }), f({ name: 'card_number', value: '4242' }),
    f({ name: 'otp', value: '123456' }), f({ name: 'licence_no', value: 'A1' }), f({ name: 'email', value: 'a@b.ca', autocomplete: 'email' }), f({ name: 'x', type: 'file', value: 'c:\\f' }),
    f({ name: 'off', value: 'v', disabled: true }), f({ name: 'agree', type: 'checkbox', checked: true }), f({ name: 'empty', value: '' }), f({ id: 'free', value: 'by id' }),
    f({ name: 'ro', value: 'r', readOnly: true }), f({ name: 'pay', type: 'radio', value: 'etransfer', checked: true }), f({ name: 'cc', value: '1', autocomplete: 'cc-number' })], '/staff/bookings/CC-1', 1000);
  assert.deepEqual(k?.fields.map((x) => x.k), ['note', 'email', 'agree', 'free', 'pay=etransfer']);
  assert.equal(snapshot([f({ name: 'a', value: '' })], '/x', 1), null);
  assert.equal(fieldKey(f({})), null, 'no name or id: not kept');
  assert.equal(snapshot([f({ name: 'long', value: 'x'.repeat(4001) })], '/x', 1), null);
});

test('put back: the same page within 10 minutes, into empty fields only, a box only when it is not ticked', () => {
  const k = snapshot([f({ name: 'note', value: 'call back at 5' }), f({ name: 'agree', type: 'checkbox', checked: true }), f({ name: 'city', value: 'Toronto' })], '/staff/leads/1', 1000)!;
  const now = 1000 + 60_000;
  const after = [f({ name: 'note', value: '' }), f({ name: 'agree', type: 'checkbox', checked: false }), f({ name: 'city', value: 'Ottawa' }), f({ name: 'other', value: '' })];
  const jobs = toRestore(k, after, '/staff/leads/1', now);
  assert.deepEqual(jobs.map((j) => [(j.el as Field).name, j.v, j.c]), [['note', 'call back at 5', false], ['agree', '', true]], 'a field the person filled again is left alone');
  assert.deepEqual(toRestore(k, after, '/staff/leads/2', now), [], 'another page');
  assert.deepEqual(toRestore(k, after, '/staff/leads/1', 1000 + KEEP_MS + 1), [], 'too old');
  assert.deepEqual(toRestore(null, after, '/staff/leads/1', now), []);
  assert.deepEqual(toRestore(k, [f({ name: 'agree', type: 'checkbox', checked: true })], '/staff/leads/1', now), [], 'already ticked');
});
