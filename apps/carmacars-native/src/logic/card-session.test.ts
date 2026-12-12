// Money (REQ-789): the native card sheet charges the same intent, the same way, as the website's Drop-in token says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropInToken } from '../../../../web/src/integrations/payments/airwallex-token.ts';
import { sessionOf } from './card-session.ts';

const tok = (o: Partial<Parameters<typeof dropInToken>[0]> = {}) => dropInToken({ env: 'prod', intent: 'int_1', secret: 'sec_1', currency: 'CAD', mode: 'auto', save: false, customer: null, ...o });

test('card sheet: the intent, secret, amount and capture of the token; a saved card is a merchant-triggered consent', () => {
  const a = sessionOf(tok(), 12345);
  assert.ok(a && a !== 'site');
  assert.deepEqual({ env: a.env, intent: a.intent, s: a.session }, { env: 'production', intent: 'int_1',
    s: { type: 'OneOff', paymentIntentId: 'int_1', clientSecret: 'sec_1', currency: 'CAD', countryCode: 'CA', amount: 123.45, autoCapture: true, paymentMethods: ['card'], isBillingRequired: false } });
  const b = sessionOf(tok({ env: 'demo', mode: 'manual', save: true, customer: 'cus_1' }), 5000);
  assert.ok(b && b !== 'site');
  assert.equal(b.env, 'demo');
  assert.deepEqual([b.session.type, (b.session as { customerId?: string }).customerId, (b.session as { autoCapture?: boolean }).autoCapture, (b.session as { nextTriggeredBy?: string }).nextTriggeredBy], ['RecurringWithIntent', 'cus_1', false, 'merchant']);
});
test('card sheet: a 30-day hold goes to the website (the native sheet has no pre_auth); a bad token loads nothing', () => {
  assert.equal(sessionOf(tok({ mode: 'preauth' }), 100), 'site');
  assert.equal(sessionOf('pi_123_secret_x', 100), null);
});
