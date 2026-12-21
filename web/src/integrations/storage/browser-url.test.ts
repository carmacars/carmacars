import test from 'node:test';
import assert from 'node:assert/strict';
import { siteOriginFor, storageLink } from './browser-url.ts';

test('a signed link starts with the site, not the API', () => {
  const u = storageLink('https://carmacars.ca/', '/object/sign/documents/a%20b.pdf?token=t');
  assert.equal(u, 'https://carmacars.ca/storage/v1/object/sign/documents/a%20b.pdf?token=t');
  assert.ok(!u.includes('api.carmacars.ca'));
});
test('a path without a leading slash still joins', () => assert.equal(storageLink('https://carmacars.ca', 'object/x'), 'https://carmacars.ca/storage/v1/object/x'));
test('only an https address is a site origin', () => {
  assert.equal(siteOriginFor('https://carmacars.ca/'), 'https://carmacars.ca');
  assert.equal(siteOriginFor('http://localhost:3000'), undefined);
});
