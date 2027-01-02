import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_INBOUND_BYTES, MAX_RECEIPT_BYTES, inboundSecret, routeInbound, signInbound, signInboundStream, verifyInbound, verifyInboundStream, type InboundPost } from './inbound-email.ts';

const NOW = 1_800_000_000;

test('the forwarder secret is derived from the key and is not the key', async () => {
  const s = await inboundSecret('link-key');
  assert.match(s, /^[0-9a-f]{64}$/);
  assert.equal(s, await inboundSecret('link-key'));
  assert.notEqual(s, await inboundSecret('another-key'));
});

test('a signed message verifies; a changed message, envelope, time or secret does not', async () => {
  const s = await inboundSecret('link-key');
  const h = await signInbound(s, NOW, 'a@example.test', 'trips@in.carmacars.ca', 'Subject: x\r\n\r\nbody');
  assert.equal(await verifyInbound(s, h, 'a@example.test', 'trips@in.carmacars.ca', 'Subject: x\r\n\r\nbody', NOW + 10), true);
  assert.equal(await verifyInbound(s, h, 'a@example.test', 'trips@in.carmacars.ca', 'Subject: x\r\n\r\nother', NOW), false);
  assert.equal(await verifyInbound(s, h, 'b@example.test', 'trips@in.carmacars.ca', 'Subject: x\r\n\r\nbody', NOW), false);
  assert.equal(await verifyInbound(s, h, 'a@example.test', 'help@in.carmacars.ca', 'Subject: x\r\n\r\nbody', NOW), false);
  assert.equal(await verifyInbound(s, h, 'a@example.test', 'trips@in.carmacars.ca', 'Subject: x\r\n\r\nbody', NOW + 301), false);
  assert.equal(await verifyInbound('wrong', h, 'a@example.test', 'trips@in.carmacars.ca', 'Subject: x\r\n\r\nbody', NOW), false);
  for (const bad of [null, '', 't=1,v1=zz', `v1=${'a'.repeat(64)}`]) assert.equal(await verifyInbound(s, bad, 'a', 'b', 'c', NOW), false);
  assert.equal(await verifyInbound('', h, 'a@example.test', 'trips@in.carmacars.ca', 'Subject: x\r\n\r\nbody', NOW), false);
});

const poster = (answers: Record<string, { status: number; json: unknown }>) => {
  const calls: string[] = [];
  const post: InboundPost = async (path) => { calls.push(path); return answers[path] ?? { status: 500, json: null }; };
  return { calls, post };
};

test('trips@ goes straight to the Turo reader', async () => {
  const p = poster({ '/api/inbound/turo': { status: 200, json: { ok: true } } });
  assert.deepEqual(await routeInbound({ from: 'a@example.test', to: 'trips@in.carmacars.ca', raw: 'x' }, p.post), { status: 200, reply: null });
  assert.deepEqual(p.calls, ['/api/inbound/turo']);
});

test('receipts@ goes only to the receipt intake (REQ-977), never an answer; its failure is retried', async () => {
  const p = poster({ '/api/inbound/receipts': { status: 200, json: { ok: true, added: 1 } } });
  assert.deepEqual(await routeInbound({ from: 'a@example.test', to: 'Receipts@in.carmacars.ca', raw: 'x' }, p.post), { status: 200, reply: null });
  assert.deepEqual(p.calls, ['/api/inbound/receipts']);
  assert.equal((await routeInbound({ from: 'a@example.test', to: 'receipts@in.carmacars.ca', raw: 'x' }, poster({}).post)).status, 502);
});

test('an inbox with automatic answers is answered and never reaches the Turo reader', async () => {
  const p = poster({ '/api/inbound/store': { status: 200, json: { stored: true } }, '/api/inbound/ask': { status: 200, json: { handled: true, reply: { subject: 'Hours', text: 'We are open.', in_reply_to: 'id@x' } } } });
  assert.deepEqual(await routeInbound({ from: 'a@example.test', to: 'help@in.carmacars.ca', raw: 'x' }, p.post), { status: 200, reply: { subject: 'Hours', text: 'We are open.', in_reply_to: 'id@x' } });
  assert.deepEqual(p.calls, ['/api/inbound/store', '/api/inbound/ask']);
});

test('an address that is not such an inbox falls through to the Turo reader', async () => {
  const p = poster({ '/api/inbound/store': { status: 200, json: { stored: true } }, '/api/inbound/ask': { status: 404, json: { handled: false } }, '/api/inbound/turo': { status: 200, json: {} } });
  assert.equal((await routeInbound({ from: 'a@example.test', to: 'other@in.carmacars.ca', raw: 'x' }, p.post)).status, 200);
  assert.deepEqual(p.calls, ['/api/inbound/store', '/api/inbound/ask', '/api/inbound/turo']);
});

test('REQ-999: an e-Transfer notice is kept and matched, and never becomes a lead or a Turo email', async () => {
  const p = poster({ '/api/inbound/store': { status: 200, json: { stored: true, etransfer: true } } });
  assert.deepEqual(await routeInbound({ from: 'notify@payments.interac.ca', to: 'rent@in.carmacars.ca', raw: 'x' }, p.post), { status: 200, reply: null });
  assert.deepEqual(p.calls, ['/api/inbound/store']);
  const down = poster({ '/api/inbound/store': { status: 503, json: null } });
  assert.equal((await routeInbound({ from: 'a@example.test', to: 'rent@in.carmacars.ca', raw: 'x' }, down.post)).status, 502);
  assert.deepEqual(down.calls, ['/api/inbound/store']);
});

test('the app failing is a 502 (the sender tries again); too large is a 413', async () => {
  const down = poster({ '/api/inbound/turo': { status: 503, json: null } });
  assert.equal((await routeInbound({ from: 'a@example.test', to: 'trips@in.carmacars.ca', raw: 'x' }, down.post)).status, 502);
  const big = poster({});
  assert.equal((await routeInbound({ from: 'a@example.test', to: 'trips@in.carmacars.ca', raw: 'x'.repeat(MAX_INBOUND_BYTES + 1) }, big.post)).status, 413);
  assert.deepEqual(big.calls, []);
  const refused = poster({ '/api/inbound/turo': { status: 413, json: null } });
  assert.equal((await routeInbound({ from: 'a@example.test', to: 'trips@in.carmacars.ca', raw: 'x' }, refused.post)).status, 413);
});

test('tickets@ (REQ-1552) goes only to the ticket intake, never an answer, streamed like a receipt; its failure is retried', async () => {
  const p = poster({ '/api/inbound/tickets': { status: 200, json: { ok: false, reason: 'unknown_sender' } } });
  assert.deepEqual(await routeInbound({ from: 'stranger@example.test', to: 'Tickets@in.carmacars.ca', raw: 'x' }, p.post), { status: 200, reply: null });
  assert.deepEqual(p.calls, ['/api/inbound/tickets']);
  assert.equal((await routeInbound({ from: 'a@example.test', to: 'tickets@in.carmacars.ca', raw: 'x' }, poster({}).post)).status, 502);
  const k = await inboundSecret('k'.repeat(32));
  const h = await signInboundStream(k, 1_800_000_000, 'a@example.test', 'tickets@in.carmacars.ca', 4_000_000);
  assert.equal(await verifyInboundStream(k, h, 'a@example.test', 'tickets@in.carmacars.ca', 4_000_000, 1_800_000_000), true);
});

test('a streamed receipt (REQ-977): the signed size must match, only for receipts@, within 25 MB and the time window', async () => {
  const k = await inboundSecret('test-signing-key'); const now = 1_800_000_000;
  const h = await signInboundStream(k, now, 'a@example.test', 'receipts@in.carmacars.ca', 4_000_000);
  assert.equal(await verifyInboundStream(k, h, 'a@example.test', 'receipts@in.carmacars.ca', 4_000_000, now + 10), true);
  assert.equal(await verifyInboundStream(k, h, 'a@example.test', 'receipts@in.carmacars.ca', 4_000_001, now), false);
  assert.equal(await verifyInboundStream(k, await signInboundStream(k, now, 'a@example.test', 'help@in.carmacars.ca', 10), 'a@example.test', 'help@in.carmacars.ca', 10, now), false);
  assert.equal(await verifyInboundStream(k, await signInboundStream(k, now, 'a@example.test', 'receipts@in.carmacars.ca', MAX_RECEIPT_BYTES + 1), 'a@example.test', 'receipts@in.carmacars.ca', MAX_RECEIPT_BYTES + 1, now), false);
  assert.equal(await verifyInboundStream(k, h, 'a@example.test', 'receipts@in.carmacars.ca', 4_000_000, now + 3600), false);
  // a whole-message signature is not a stream signature
  assert.equal(await verifyInbound(k, h, 'a@example.test', 'receipts@in.carmacars.ca', 'x', now), false);
  // receipts@ takes up to 25 MB through routeInbound; other inboxes keep the 1 MB limit
  assert.equal((await routeInbound({ from: 'a', to: 'receipts@in.carmacars.ca', raw: 'x'.repeat(MAX_INBOUND_BYTES + 1) }, async () => ({ status: 200, json: {} }))).status, 200);
});

test('REQ-999: an Interac e-Transfer notice stops after the store even when its wording was not read', async () => {
  const p = poster({ '/api/inbound/store': { status: 200, json: { stored: true, etransfer: false } } });
  const from = '010d01a2-x-000000@mail.payments.interac.ca';
  assert.deepEqual(await routeInbound({ from, to: 'rent@in.carmacars.ca', raw: 'x' }, p.post), { status: 200, reply: null });
  assert.deepEqual(p.calls, ['/api/inbound/store']);
  const other = poster({ '/api/inbound/store': { status: 200, json: { stored: true } }, '/api/inbound/ask': { status: 404, json: {} }, '/api/inbound/turo': { status: 200, json: {} } });
  await routeInbound({ from: 'a@interac.ca.example.test', to: 'rent@in.carmacars.ca', raw: 'x' }, other.post);
  assert.deepEqual(other.calls, ['/api/inbound/store', '/api/inbound/ask', '/api/inbound/turo'], 'a longer domain is not Interac');
});
