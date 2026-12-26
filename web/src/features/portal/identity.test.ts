import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identityMode } from './identity.ts';
import { identityWord } from './identity-word.ts';

test('a renter edits the name and date of birth until a licence is verified, then asks for a correction', () => {
  assert.equal(identityMode({ identity_locked: false, pending: null }), 'edit');
  assert.equal(identityMode({ identity_locked: true, pending: null }), 'request');
  assert.equal(identityMode({ identity_locked: true, pending: { requested_name: 'X' } }), 'pending');
});

test('REQ-1456: a verified person whose licence ran out does not read as Verified', () => {
  assert.equal(identityWord('verified', '2026-12-26', '2026-12-26'), 'Verified');
  assert.match(identityWord('verified', '2026-12-25', '2026-12-26'), /^Licence expired/);
  assert.equal(identityWord('verified', null, '2026-12-26'), 'Verified');
  assert.equal(identityWord('not_started', '2020-01-01', '2026-12-26'), 'Not verified yet');
});
