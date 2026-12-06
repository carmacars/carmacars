import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telnyxFax } from './telnyx.ts';
import { fakeFax, sentFaxes } from './fake.ts';

test('REQ-694: Telnyx is asked for the fax with the link to the PDF and answers queued', async () => {
  const real = globalThis.fetch; let seen: { url: string; body: Record<string, unknown>; auth: string } | null = null;
  globalThis.fetch = (async (url: string, init: RequestInit) => { seen = { url, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).authorization) };
    return new Response(JSON.stringify({ data: { id: 'tx-1', status: 'queued' } }), { status: 200 }); }) as typeof fetch;
  try {
    const r = await telnyxFax({ apiKey: 'k', connectionId: 'c1', from: '+16475550100' }).send({ to: '+14165550123', mediaUrl: 'https://example.test/d/t' });
    assert.deepEqual([r.ok, r.id, r.status], [true, 'tx-1', 'queued']);
    assert.equal(seen!.url, 'https://api.telnyx.com/v2/faxes'); assert.equal(seen!.auth, 'Bearer k');
    assert.deepEqual([seen!.body.to, seen!.body.from, seen!.body.connection_id, seen!.body.media_url], ['+14165550123', '+16475550100', 'c1', 'https://example.test/d/t']);
  } finally { globalThis.fetch = real; }
});
test('REQ-694: a refusal from the provider is a failed fax with its reason', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ errors: [{ detail: 'Invalid destination' }] }), { status: 422 })) as typeof fetch;
  try { const r = await telnyxFax({ apiKey: 'k', connectionId: 'c', from: '+1' }).send({ to: '+1', mediaUrl: 'u' }); assert.deepEqual([r.ok, r.status, r.error], [false, 'failed', 'Invalid destination']); }
  finally { globalThis.fetch = real; }
});
test('the fake records each fax and fails a number ending 0000', async () => {
  const f = fakeFax();
  assert.equal((await f.send({ to: '+14165550123', mediaUrl: 'u' })).ok, true);
  assert.equal(sentFaxes.length, 1);
  assert.equal((await f.send({ to: '+14165550000', mediaUrl: 'u' })).ok, false);
});

import { faxNumber } from './number.ts';
test('REQ-694: a fax number is made into +1 and ten digits, or refused', () => {
  assert.equal(faxNumber('(416) 555-0123'), '+14165550123');
  assert.equal(faxNumber('1 416 555 0123'), '+14165550123');
  assert.equal(faxNumber('+44 20 7946 0958'), '+442079460958');
  assert.equal(faxNumber('555-0123'), null);
});

import { faxReceipt, verifyTelnyx } from './webhook.ts';
test('REQ-694: a Telnyx delivery is trusted only with a valid Ed25519 signature, fresh', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const pub = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))));
  const raw = JSON.stringify({ data: { event_type: 'fax.delivered', payload: { fax_id: 'tx-1' } } });
  const now = 1_800_000_000;
  const sign = async (ts: string, body: string) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, kp.privateKey, new TextEncoder().encode(`${ts}|${body}`)))));
  assert.equal(await verifyTelnyx(raw, await sign(String(now), raw), String(now), pub, now), true);
  assert.equal(await verifyTelnyx(raw + ' ', await sign(String(now), raw), String(now), pub, now), false, 'a changed body');
  assert.equal(await verifyTelnyx(raw, await sign(String(now - 600), raw), String(now - 600), pub, now), false, 'too old');
  assert.equal(await verifyTelnyx(raw, null, String(now), pub, now), false);
  assert.equal(await verifyTelnyx(raw, await sign(String(now), raw), String(now), '', now), false, 'no key set');
});
test('REQ-694: delivered, failed and sending events become receipts; others are ignored', () => {
  const ev = (event_type: string, payload: Record<string, unknown>) => ({ data: { event_type, payload } });
  assert.deepEqual(faxReceipt(ev('fax.delivered', { fax_id: 'a' })), { id: 'a', status: 'delivered', error: null });
  assert.deepEqual(faxReceipt(ev('fax.failed', { fax_id: 'a', failure_reason: 'busy' })), { id: 'a', status: 'failed', error: 'busy' });
  assert.equal(faxReceipt(ev('fax.sending.started', { fax_id: 'a' }))?.status, 'sent');
  assert.equal(faxReceipt(ev('fax.queued', { fax_id: 'a' })), null);
  assert.equal(faxReceipt({ data: { event_type: 'message.sent', payload: {} } }), null);
});
