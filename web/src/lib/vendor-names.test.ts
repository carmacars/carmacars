import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error a plain script, no types
import { VENDOR, check, sentences } from '../../../scripts/check-vendor-names.mjs';

// REQ-198: customers and staff never read the name of a software vendor.
test('vendor names: flags the company, not the verb', () => {
  for (const s of ['Sent with Resend', 'Your emails go through Cloudflare', 'We are on Supabase', 'Resend emails are paused']) assert.ok(VENDOR.test(s), s);
  for (const s of ['Resend email', 'Please resend a document', 'Resend the invoice to the owner']) assert.ok(!VENDOR.test(s), s);
});
test('vendor names: code inside a template literal is not a sentence', () => {
  assert.deepEqual(sentences('const u = `${env.SUPABASE_URL}/auth/v1`;'), []);
  assert.equal(sentences('const m = "Hosted on Supabase today";').length, 1);
});
test('vendor names: no email template or screen text in the repository names a vendor', () => {
  assert.deepEqual(check(), []);
});
