import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error a plain script, no types
import { VENDOR, BOARD_VENDOR, check, sentences } from '../../../scripts/check-vendor-names.mjs';
// @ts-expect-error a plain script, no types
import { neutral } from '../../scripts/requirements-board.mjs';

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
test('vendor names: the progress board writes neutral words for the services', () => {
  assert.equal(neutral('Every text goes from our company number through Quo'), 'Every text goes from our company number through the phone service');
  assert.equal(neutral('Stripe dispute pack'), 'Card processor dispute pack');
  assert.equal(neutral('Stop paying for hosted Supabase'), 'Stop paying for hosted database');
  assert.equal(neutral('web integrations/photos/gemini.ts reports it'), 'web integrations/photos/ai-model.ts reports it');
  assert.equal(neutral('Quote Desk shows current quotes'), 'Quote Desk shows current quotes');
  assert.equal(neutral('iCal invites'), 'iCal invites');
  for (const s of ['Find why Gemini fails', 'Google review points', 'A Twilio line', 'Helcim only is rejected', 'via Resend', 'Cloudflare Workers', 'Airwallex account', 'Amazon SES'])
    assert.ok(!BOARD_VENDOR.test(neutral(s)), s);
});
