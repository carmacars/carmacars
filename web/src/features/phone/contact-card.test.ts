import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactCardVcf } from './contact-card.ts';

test('REQ-549: the contact card is named CarmaCars.ca, carries the number and the logo', () => {
  const v = contactCardVcf('+16475550100');
  assert.ok(v);
  assert.match(v, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/);
  assert.match(v, /FN:CarmaCars\.ca\r\n/);
  assert.match(v, /TEL;TYPE=WORK,VOICE,MSG:\+16475550100\r\n/);
  assert.match(v, /PHOTO;ENCODING=b;TYPE=PNG:iVBOR/);
  assert.ok(v.endsWith('END:VCARD\r\n'));
});

test('REQ-549: lines are folded at 75 characters and a ten digit number gets +1', () => {
  const v = contactCardVcf('(647) 555-0100') ?? '';
  assert.match(v, /\+16475550100/);
  assert.ok(v.split('\r\n').every((l) => l.length <= 75));
});

test('REQ-549: no number, no card', () => {
  assert.equal(contactCardVcf(null), null);
  assert.equal(contactCardVcf('abc'), null);
});
