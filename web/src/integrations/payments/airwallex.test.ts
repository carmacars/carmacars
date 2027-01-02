// REQ-741: unit tests for the Airwallex adapter, its API client and its webhook against a faked Airwallex: no network, no key.
//   node --test --experimental-strip-types src/integrations/payments/airwallex.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { airwallexApi, requestId, signAirwallexWebhook, verifyAirwallexWebhook, type AwxIntent } from './airwallex-api.ts';
import { cardStarted, payLinkSpent, payRefusal, renewPayLink } from '../../server/portal/intent-key.ts';
import { renterCustomer } from './renter-customer.ts';
import { dropInLapsed, dropInShown } from './airwallex-token.ts';
import { airwallexAdapter, cardOf, consentOf, readDropInToken, refundOf, riskParts, statusOf, toIntent } from './airwallex.ts';
import { cardProvider, holdWindowDays } from './provider.ts';
import { bankProblem, debitErrorCode, debitSetupRefusal, permanentRefusal } from '../../features/owner/debit-rules.ts';
import { AirwallexError } from './airwallex-api.ts';
import { airwallexStep, disputeStatus } from '../../server/airwallex-events.ts';
import { cadAvailableCents, findAirwallexPayments, payoutOf, walletView, type AirwallexKnown } from '../../features/api-access/airwallex-inspect.ts';
import { airwallexIssuingApi, fakeIssuingApi, txnForDb } from './airwallex-issuing.ts';
import { sweepPlan } from '../../features/money/airwallex-sweep-plan.ts';

const T0 = Date.parse('2026-12-04T15:00:00Z');

/** As live: the client secret comes when a payment is made or read by its id, never in the list. */
const listed = (i: AwxIntent): AwxIntent => ({ ...i, client_secret: undefined });

/** A faked Airwallex: sign-in, intents (request_id answers the first result), capture, cancel, confirm, refunds, customers. */
function fakeAirwallex(now: () => number) {
  const calls: Array<{ method: string; path: string; body: Record<string, unknown> | null; auth: string | null }> = [];
  const intents = new Map<string, AwxIntent>();
  const byRequest = new Map<string, unknown>();
  const attempts = new Map<string, unknown[]>();
  let logins = 0;
  let n = 0;
  const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const f = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    const h = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ method, path: u.pathname, body, auth: h.authorization ?? null });
    if (u.pathname === '/api/v1/authentication/login') {
      logins++;
      if (h['x-api-key'] !== 'key' || h['x-client-id'] !== 'cid') return json(401, { code: 'credentials_invalid', message: 'Invalid credentials' });
      return json(201, { token: `tok${logins}`, expires_at: new Date(now() + 30 * 60_000).toISOString() });
    }
    const rid = body?.request_id ? `${u.pathname}:${String(body.request_id)}` : null;
    if (rid && byRequest.has(rid)) return json(200, byRequest.get(rid));
    let out: unknown;
    const m = u.pathname.match(/^\/api\/v1\/pa\/payment_intents\/([^/]+)(?:\/(\w+))?$/);
    if (u.pathname === '/api/v1/pa/customers' && method === 'GET') out = { items: [], has_more: false };
    else if (u.pathname === '/api/v1/pa/payment_attempts' && method === 'GET') out = { items: attempts.get(u.searchParams.get('payment_intent_id') ?? '') ?? [], has_more: false };
    else if (u.pathname === '/api/v1/pa/payment_intents' && method === 'GET') out = { items: [...intents.values()].map(listed), has_more: false };
    else if (u.pathname === '/api/v1/pa/customers/create') out = { id: `cus_${++n}` };
    else if (u.pathname === '/api/v1/pa/payment_intents/create') {
      const i: AwxIntent = { id: `int_test${++n}abcdef`, status: 'REQUIRES_PAYMENT_METHOD', amount: Number(body!.amount), currency: String(body!.currency), client_secret: `sec${n}.a.b`,
        customer_id: body!.customer_id as string | undefined, metadata: body!.metadata as Record<string, string>, created_at: new Date(now()).toISOString() };
      intents.set(i.id, i);
      out = i;
    } else if (m && method === 'GET' && !m[2]) out = intents.get(m[1]!) ?? null;
    else if (m && m[2] === 'capture') {
      const i = intents.get(m[1]!)!;
      Object.assign(i, { status: 'SUCCEEDED', captured_amount: Number(body!.amount ?? i.amount) });
      out = { ...i };
    } else if (m && m[2] === 'cancel') { const i = intents.get(m[1]!)!; i.status = 'CANCELLED'; out = { ...i }; }
    else if (u.pathname === '/api/v1/pa/payment_consents/create') out = { id: `cst_${++n}`, status: 'PENDING_VERIFICATION', customer_id: body!.customer_id, metadata: body!.metadata };
    else if (/^\/api\/v1\/pa\/payment_consents\/[^/]+\/verify$/.test(u.pathname)) {
      const eft = (body!.payment_method as { eft_direct_debit: { account_number: string } }).eft_direct_debit;
      out = { id: u.pathname.split('/')[5], status: 'PENDING_VERIFICATION', payment_method: { type: 'eft_direct_debit', eft_direct_debit: { last4: eft.account_number.slice(-4), bank_name: 'Test Bank' } },
        ...(eft.account_number.endsWith('0002') ? { failure_reason: { code: 'verification_failed', message: 'The bank account was refused' } }
          : { next_action: { type: 'notify_micro_deposits', email: 'o@example.com', micro_deposit_count: 2 } }) };
    } else if (/^\/api\/v1\/pa\/payment_consents\/[^/]+$/.test(u.pathname) && method === 'GET') out = { id: u.pathname.split('/')[5], status: 'VERIFIED' };
    else if (m && m[2] === 'confirm' && body!.payment_consent_reference && !body!.payment_method_options) {
      const i = intents.get(m[1]!)!;
      if ((body!.payment_consent_reference as { id: string }).id === 'cst_closed') return json(400, { code: 'payment_consent_not_verified', message: 'The consent is not verified' });
      Object.assign(i, { status: 'PENDING', latest_payment_attempt: { id: 'att_eft', created_at: new Date(now()).toISOString(), payment_method: { type: 'eft_direct_debit' } } });
      out = { ...i };
    }
    else if (m && m[2] === 'confirm') {
      const i = intents.get(m[1]!)!;
      // as live (Dec 23): the account's API version reads only payment_consent_reference
      const cst = (body!.payment_consent_reference as { id: string } | undefined)?.id;
      if (!cst) return json(400, { code: 'validation_error', message: 'payment_method.card number should be valid' });
      if (cst === 'cst_declined') return json(400, { code: 'authorization_failed', message: 'The card was declined' });
      const auto = (body!.payment_method_options as { card?: { auto_capture?: boolean } }).card?.auto_capture !== false;
      Object.assign(i, { status: auto ? 'SUCCEEDED' : 'REQUIRES_CAPTURE', captured_amount: auto ? i.amount : 0, payment_consent_id: cst,
        latest_payment_attempt: { id: 'att_1', created_at: new Date(now()).toISOString(), payment_method: { card: { brand: 'visa', last4: '4242', card_type: 'CREDIT' } },
          payment_method_options: { card: { authorization_type: (body!.payment_method_options as { card?: { authorization_type?: string } }).card?.authorization_type ?? 'final_auth' } } } });
      out = { ...i };
    } else if (u.pathname === '/api/v1/pa/refunds/create') out = { id: `rfd_${++n}`, amount: body!.amount, status: 'RECEIVED', payment_intent_id: body!.payment_intent_id };
    else return json(404, { code: 'not_found', message: 'no route' });
    if (rid) byRequest.set(rid, out);
    return json(200, out);
  }) as typeof fetch;
  return { f, calls, intents, attempts, logins: () => logins };
}

function setup() {
  let now = T0;
  const fake = fakeAirwallex(() => now);
  const api = airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, fake.f, () => now);
  const a = airwallexAdapter(api, { env: 'demo', now: () => now });
  return { a, api, fake, tick: (ms: number) => { now += ms; } };
}

/** What Airwallex.js does when the renter pays in the Drop-in: here, the fake marks the intent paid or held. */
function renterPays(fake: ReturnType<typeof fakeAirwallex>, id: string, held: boolean, wallet = false) {
  const i = fake.intents.get(id)!;
  const card = { brand: 'mastercard', last4: '4444', card_type: 'credit', fingerprint: 'fp1' };
  Object.assign(i, { status: held ? 'REQUIRES_CAPTURE' : 'SUCCEEDED', captured_amount: held ? 0 : i.amount, payment_consent_id: 'cst_saved',
    latest_payment_attempt: { id: 'att_9', created_at: new Date(T0).toISOString(), payment_method: wallet ? { applepay: { tokenized_card: card } } : { card } } });
}

test('provider seam: airwallex needs both keys; holds last 7 days, 30 with a pre_auth', () => {
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'airwallex', AIRWALLEX_CLIENT_ID: 'c', AIRWALLEX_API_KEY: 'k' }), 'airwallex');
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'airwallex', AIRWALLEX_CLIENT_ID: 'c' }), 'off');
  assert.equal(cardProvider({ PAYMENTS_PROVIDER: 'airwallex' }), 'off');
  assert.equal(holdWindowDays('airwallex'), 7);
  assert.equal(holdWindowDays('airwallex', true), 30);
});

test('request ids fit Airwallex (64 characters), the same for the same key', async () => {
  assert.equal(await requestId('capture:int_abc'), 'capture:int_abc');
  const long = await requestId(`booking:${'x'.repeat(80)}`);
  assert.ok(long.length <= 64);
  assert.equal(long, await requestId(`booking:${'x'.repeat(80)}`));
});

test('the sign-in is reused until it expires, and a refused key says so', async () => {
  const { api, fake, tick } = setup();
  await api.intent('int_none').catch(() => undefined);
  await api.intent('int_none').catch(() => undefined);
  assert.equal(fake.logins(), 1);
  tick(31 * 60_000);
  await api.intent('int_none').catch(() => undefined);
  assert.equal(fake.logins(), 2);
  const bad = airwallexApi({ clientId: 'cid', apiKey: 'wrong' }, fake.f);
  await assert.rejects(bad.login(), /Invalid credentials/);
});

test('booking payment: a hold with the card saved, the browser token, then captured once', async () => {
  const { a, fake } = setup();
  const cus = await a.createCustomer({ email: 'maya@example.com', name: 'Maya Okafor', renterId: 'r-1', idempotencyKey: 'customer:r-1' });
  const i = await a.createBookingIntent({ bookingId: 'b1', bookingNumber: 'CC-1', offerVersion: 2, amountCents: 41298, customerId: cus.id, description: 'CarmaCars booking CC-1', idempotencyKey: 'booking:b1:total:2' });
  assert.equal(i.status, 'requires_payment_method');
  assert.equal(i.metadata.purpose, 'booking_total');
  assert.equal(fake.calls.find((c) => c.path.endsWith('/payment_intents/create'))!.body!.amount, 412.98);
  assert.equal(fake.calls.find((c) => c.path.endsWith('/payment_intents/create'))!.body!.descriptor, '18122211 CANADA INC', 'REQ-358: the numbered company only');
  const t = readDropInToken(i.clientSecret!)!;
  assert.deepEqual([t.intent, t.mode, t.save, t.customer, t.env], [i.id, 'manual', true, cus.id, 'demo']);
  // the same key gives the same intent (Airwallex answers a repeated request_id with the first result)
  assert.equal((await a.createBookingIntent({ bookingId: 'b1', bookingNumber: 'CC-1', offerVersion: 2, amountCents: 41298, customerId: cus.id, description: 'x', idempotencyKey: 'booking:b1:total:2' })).id, i.id);
  renterPays(fake, i.id, true);
  const held = await a.retrieveIntent(i.id);
  assert.equal(held.status, 'requires_capture');
  assert.equal(held.amountCapturableCents, 41298);
  assert.equal(held.paymentMethodId, 'cst_saved');
  assert.equal(held.card?.last4, '4444');
  assert.equal(held.card?.funding, 'credit');
  assert.equal(held.clientSecret, null);
  assert.ok(held.captureBefore! > T0 / 1000 + 6 * 86400);
  const done = await a.captureIntent(i.id, `capture:${i.id}`);
  assert.equal(done.status, 'succeeded');
  assert.equal((await a.captureIntent(i.id, `capture:${i.id}`)).status, 'succeeded');
  assert.equal(fake.calls.filter((c) => c.path.endsWith('/capture')).length, 1);
});

/** Airwallex as it answered CC-10985 (Dec 23): a customer it does not know is refused, and the refused request_id stays used. */
function strict(fake: ReturnType<typeof fakeAirwallex>, known: (id: string) => boolean) {
  const used = new Map<string, string | null>();
  const no = (code: string, message: string) => new Response(JSON.stringify({ code, message }), { status: 400, headers: { 'content-type': 'application/json' } });
  return (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    if (u.pathname.endsWith('/payment_intents') && (init?.method ?? 'GET') === 'GET') {
      const items = [...used].filter(([, id]) => id).map(([rid, id]) => ({ ...listed(fake.intents.get(id!)!), request_id: rid }));
      return new Response(JSON.stringify({ items, has_more: false }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (!u.pathname.endsWith('/payment_intents/create')) return fake.f(url, init);
    const b = JSON.parse(String(init!.body)) as { request_id: string; customer_id?: string };
    if (used.has(b.request_id)) return no('duplicate_request', 'The request ID has been used previously.');
    used.set(b.request_id, null);
    if (b.customer_id && !known(b.customer_id)) return no('resource_not_found', 'The Customer with ID cannot be found.');
    const r = await fake.f(url, init);
    used.set(b.request_id, ((await r.clone().json()) as { id: string }).id);
    return r;
  }) as typeof fetch;
}

test('REQ-1271: a renter with a customer id of the closed processor pays: their own customer, and a used request id never blocks', async () => {
  for (const risk of [null, { order: { type: 'car_rental' } }]) {
    const fake = fakeAirwallex(() => T0);
    const made = new Set<string>();
    const a = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, strict(fake, (id) => made.has(id)), () => T0), { env: 'demo', now: () => T0, riskOf: async () => risk });
    const pay = (customerId: string) => a.createBookingIntent({ bookingId: 'b1', bookingNumber: 'CC-1', offerVersion: 1, amountCents: 44071, customerId, description: 'x', idempotencyKey: 'booking:b1:total:1' });
    await assert.rejects(pay('cus_oldProcessor1'), /cannot be found/);
    const cus = await renterCustomer(a, { id: 'r-1', legal_name: 'Maya Okafor', email: null });
    made.add(cus);
    const i = await pay(cus);
    assert.equal(i.status, 'requires_payment_method');
    assert.equal(readDropInToken(i.clientSecret!)!.customer, cus);
    assert.equal((await pay(cus)).id, i.id, 'opened again: the same payment, never a second one');
    assert.equal(fake.intents.size, 1);
  }
});

test('REQ-1290: a payment Airwallex refuses to open is reported with its booking; a saved-card charge is not, and a failed report changes nothing', async () => {
  const fake = fakeAirwallex(() => T0);
  const told: string[] = [];
  const a = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, strict(fake, () => false), () => T0),
    { env: 'demo', now: () => T0, onRefused: async (id, e) => { told.push(`${id} ${payRefusal(e)}`); throw new Error('db down'); } });
  await assert.rejects(a.createBookingIntent({ bookingId: 'b1', bookingNumber: 'CC-1', offerVersion: 1, amountCents: 100, customerId: 'cus_old', description: 'x', idempotencyKey: 'k1' }), /cannot be found/);
  assert.deepEqual(told, ['b1 pay refused: 400 resource_not_found: The Customer with ID cannot be found.']);
  await assert.rejects(a.chargeOffSession({ customerId: 'cus_old', paymentMethodId: 'cst_1', amountCents: 100, description: 'x', metadata: { booking_id: 'b1' }, idempotencyKey: 'k2' }));
  assert.equal(told.length, 1);
  assert.equal(payRefusal({ status: 400, code: 'x', message: 'ID cus_VdAbc123 cannot be found' }), 'pay refused: 400 x: ID cus_*** cannot be found');
});

test('REQ-1309: the pay page opened again always gets a form that opens, the same payment when it can still be paid (CC-10998)', async () => {
  let now = T0, unread = false;
  const fake = fakeAirwallex(() => now), net = strict(fake, () => true);
  const f = (async (u: string | URL, init?: RequestInit) => (unread && /\/payment_intents\/int_\w+$/.test(new URL(String(u)).pathname) ? new Response('{}', { status: 500 }) : net(u, init))) as typeof fetch;
  const a = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, f, () => now), { env: 'demo', now: () => now });
  const pay = () => a.createBookingIntent({ bookingId: 'b1', bookingNumber: 'CC-1', offerVersion: 1, amountCents: 16131, customerId: 'cus_1', description: 'x', idempotencyKey: 'booking:b1:total:1' });
  const usable = () => [...fake.intents.values()].filter((i) => i.status === 'REQUIRES_PAYMENT_METHOD').length;
  const one = await pay();
  // e-Transfer chosen, then card again a minute later
  now += 60_000;
  const two = await pay();
  assert.equal(two.id, one.id, 'the same payment');
  assert.ok(readDropInToken(two.clientSecret ?? ''), 'the form has what it needs to open');
  // renewed after its hour, and opened once more
  now += 60 * 60_000;
  const three = await pay(), four = await pay();
  assert.ok(readDropInToken(three.clientSecret ?? '') && readDropInToken(four.clientSecret ?? ''));
  assert.equal(four.id, three.id);
  // Airwallex does not answer the read: another payment, the old one cancelled first, never an empty form
  unread = true;
  const five = await pay();
  assert.ok(readDropInToken(five.clientSecret ?? ''));
  assert.equal(usable(), 1, 'one payment open at a time');
  // the read, the cancel and more fail in a row: the good payment is handed back, never a second one beside it
  unread = false;
  for (const fails of [1, 2, 3, 4]) {
    let left = 0;
    const fk = fakeAirwallex(() => now), s = strict(fk, () => true);
    const flaky = (async (u: string | URL, init?: RequestInit) => (left > 0 && /\/payment_intents\/int_/.test(new URL(String(u)).pathname) && left-- ? new Response('{}', { status: 429 }) : s(u, init))) as typeof fetch;
    const b = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, flaky, () => now), { env: 'demo', now: () => now });
    const go = () => b.createAddonIntent({ bookingId: 'b1', bookingNumber: 'CC-1', amountCents: 5000, customerId: 'cus_1', description: 'x', idempotencyKey: 'addon:1' });
    await go(); left = fails;
    await go().catch(() => undefined);
    assert.equal([...fk.intents.values()].filter((i) => i.status === 'REQUIRES_PAYMENT_METHOD').length, 1, `${fails} failed calls`);
  }
  // no secret at all: refused and on record, never an empty form
  const none = airwallexAdapter({ createIntent: async () => ({ id: 'int_x', status: 'REQUIRES_PAYMENT_METHOD', amount: 1, currency: 'CAD', created_at: new Date(now).toISOString() }), intent: async (id: string) => fake.intents.get(id) ?? { id, status: 'REQUIRES_PAYMENT_METHOD', amount: 1, currency: 'CAD' },
    intents: async () => ({ items: [], has_more: false }), cancel: async (id: string) => ({ id, status: 'CANCELLED', amount: 1, currency: 'CAD' }) } as unknown as ReturnType<typeof airwallexApi>, { env: 'demo', now: () => now });
  await assert.rejects(none.createAddonIntent({ bookingId: 'b1', bookingNumber: 'CC-1', amountCents: 100, customerId: 'c', description: 'x', idempotencyKey: 'k' }), /no payment form/);
});

test('REQ-1271: a saved-card charge whose request id was used never goes on under another id', async () => {
  const fake = fakeAirwallex(() => T0);
  let known = false;
  const a = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, strict(fake, () => known), () => T0), { env: 'demo', now: () => T0 });
  const charge = () => a.chargeOffSession({ customerId: 'cus_1', paymentMethodId: 'cst_1', amountCents: 5000, description: 'x', metadata: { booking_number: 'CC-1' }, idempotencyKey: 'payreq:1' });
  await assert.rejects(charge(), /cannot be found/);
  known = true;
  await assert.rejects(charge(), /used previously/);
  assert.equal(fake.intents.size, 0);
  // REQ-946: what an earlier ask made is looked up, never made
  const ask = (n: number) => ({ customerId: 'cus_1', paymentMethodId: 'cst_1', amountCents: 5000, description: 'x', metadata: { booking_number: 'CC-1' }, idempotencyKey: `payreq:${n}` });
  assert.equal(await a.findOffSession(ask(1)), null);
  const i = await a.chargeOffSession(ask(2));
  assert.equal((await a.findOffSession(ask(2)))?.id, i.id);
  assert.equal(fake.intents.size, 1);
});

test('REQ-1271: no payment opens with the renter\'s customer id on file', () => {
  const src = fileURLToPath(new URL('../../', import.meta.url));
  const bad = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .filter((f) => /customer_id\s*\?\?\s*\(?\s*\(?await[^;]*createCustomer/.test(readFileSync(`${src}${f}`, 'utf8')));
  assert.deepEqual(bad, [], 'use renterCustomer (integrations/payments/renter-customer.ts)');
});

test('a payment page opened after the client secret expired gets a new intent', async () => {
  const { a, tick } = setup();
  const i = await a.createAddonIntent({ bookingId: 'b1', bookingNumber: 'CC-1', amountCents: 5000, customerId: 'cus_1', description: 'Add-ons', idempotencyKey: 'addon:b1:1' });
  tick(55 * 60_000);
  assert.equal((await a.retrieveIntent(i.id)).clientSecret, null);
  const again = await a.createAddonIntent({ bookingId: 'b1', bookingNumber: 'CC-1', amountCents: 5000, customerId: 'cus_1', description: 'Add-ons', idempotencyKey: 'addon:b1:1' });
  assert.notEqual(again.id, i.id);
  assert.ok(readDropInToken(again.clientSecret!));
});

test('REQ-1309: an invoice link opened again and again always has a payment that can be paid, one at a time, and never a second one once paid', async () => {
  let now = T0;
  const fake = fakeAirwallex(() => now);
  const a = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, strict(fake, () => true), () => now), { env: 'demo', now: () => now });
  const open = () => a.createStaffIntent({ amountCents: 113000, customerId: '', capture: 'automatic', description: 'Invoice', metadata: { purpose: 'general_invoice', invoice_id: 'i1' }, idempotencyKey: 'general-invoice:i1:113000:0', payer: { email: 'x@example.test' } });
  const usable = () => [...fake.intents.values()].filter((i) => i.status === 'REQUIRES_PAYMENT_METHOD' || i.status === 'REQUIRES_CUSTOMER_ACTION').length;
  const seen: string[] = [];
  // the first visit, then after 55 minutes, a minute later, past the 40-minute slot, hours later, and the next day
  for (const min of [0, 55, 56, 81, 300, 301, 1800]) {
    now = T0 + min * 60_000;
    const i = await open();
    assert.equal(i.status, 'requires_payment_method', `opened after ${min} minutes`);
    const t = readDropInToken(i.clientSecret!)!;
    assert.ok(t.left! > 0 && !dropInLapsed(t, now, now) && dropInLapsed(t, now, now + 60 * 60_000), 'the form knows when it times out');
    assert.equal(usable(), 1, 'one payment open at a time');
    seen.push(i.id);
  }
  assert.equal(seen[1], seen[2], 'the renewed payment is used again');
  assert.equal(seen[4], seen[5]);
  // the bank check left half way: after an hour the link opens a new payment
  fake.intents.get(seen.at(-1)!)!.status = 'REQUIRES_CUSTOMER_ACTION';
  now += 60 * 60_000;
  const last = await open();
  assert.ok(last.clientSecret && last.id !== seen.at(-1));
  // paid and not recorded yet: the same payment is handed back, whenever the link is opened
  Object.assign(fake.intents.get(last.id)!, { status: 'SUCCEEDED', captured_amount: 1130 });
  now += 5 * 3600_000;
  const again = await open();
  assert.equal(again.id + again.status, `${last.id}succeeded`);
  // every card page: a paid, held or processing payment has no form, so it is said, never opened empty, and never replaced
  assert.ok(cardStarted('airwallex', last).ok);
  for (const status of ['SUCCEEDED', 'REQUIRES_CAPTURE', 'PENDING']) {
    fake.intents.get(last.id)!.status = status;
    const i = await open(), s = cardStarted('airwallex', i);
    assert.deepEqual([i.id, s.ok, !s.ok && s.code, payLinkSpent(i)], [last.id, false, 'pending', false], status);
  }
  fake.intents.get(last.id)!.status = 'SUCCEEDED';
  // a pay link's own payment, timed out, left at the bank check or cancelled, can never be paid: replaced
  for (const status of ['REQUIRES_PAYMENT_METHOD', 'REQUIRES_CUSTOMER_ACTION', 'CANCELLED']) assert.ok(payLinkSpent(toIntent({ ...fake.intents.get(last.id)!, status }, 'demo', now)), status);
  assert.equal(payLinkSpent(last), false, 'one that can still be paid is kept');
  // two tabs on a pay link that timed out: one payment to pay, whoever is first; and never one beside a payment that just went through
  for (const slow of ['cancel', 'create']) {
    const w = setup(), old = await w.a.createStaffIntent({ amountCents: 5000, customerId: 'cus_1', capture: 'manual', description: 'x', metadata: { purpose: 'staff_request', payment_request_id: 'q1' }, idempotencyKey: 'payreq:q1' });
    let attached = old.id, busy = false, go = () => {}, there = () => {};
    const gate = new Promise<void>((r) => { go = r; }), at = new Promise<void>((r) => { there = r; });
    const f = { id: 'q1', kind: 'charge' };
    const db = { facts: async () => ({ status: 'open', intent_id: attached }), saved: async () => ({ busy }), wait: async () => {}, attach: async (id: string) => { attached = id; } };
    const first = { cancelIntent: async (...x: Parameters<typeof w.a.cancelIntent>) => { const r = await w.a.cancelIntent(...x); if (slow === 'cancel') { there(); await gate; } return r; },
      createStaffIntent: async (r: Parameters<typeof w.a.createStaffIntent>[0]) => { there(); await gate; return w.a.createStaffIntent(r); } };
    const one = renewPayLink(first, f, old, db); await at;
    const two = await renewPayLink(w.a, f, await w.a.retrieveIntent(old.id), db); go();
    const o = await one, open = [...w.fake.intents.values()].filter((x) => x.status === 'REQUIRES_PAYMENT_METHOD').map((x) => x.id);
    assert.ok(typeof two === 'object' && (o === 'used' || (typeof o === 'object' && o.id === two.id)), slow);
    assert.deepEqual(open, [attached], `${slow}: one payment to pay, the attached one`);
    // the renter's card goes through after the page read it as open: kept, nothing new
    const read = await w.a.retrieveIntent(attached); renterPays(w.fake, attached, true);
    assert.equal(await renewPayLink(w.a, f, read, db), 'used');
    assert.equal(w.fake.intents.get(attached)!.status, 'REQUIRES_CAPTURE');
    // a hold on the saved card started since: no form beside it
    await w.a.cancelIntent(attached, 'x'); busy = true;
    assert.equal(await renewPayLink(w.a, { id: 'q1', kind: 'hold' }, await w.a.retrieveIntent(attached), db), 'saved_card');
    assert.equal(w.fake.intents.size, 2);
  }
  const actions = fileURLToPath(new URL('../../server/actions/', import.meta.url));
  assert.deepEqual(readdirSync(actions).filter((f) => /clientSecret: i\.clientSecret/.test(readFileSync(`${actions}${f}`, 'utf8'))), [], 'a card page starts its form with cardStarted (server/portal/intent-key.ts)');
  assert.equal(usable(), 0);
  assert.equal((fake.calls.find((c) => c.path.endsWith('/payment_intents/create'))!.body!.customer as { email: string }).email, 'x@example.test');
});

test('REQ-1309: a booking payment renewed before under another key is found again: never two holds', async () => {
  const fake = fakeAirwallex(() => T0);
  const a = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, strict(fake, () => true), () => T0), { env: 'demo', now: () => T0 });
  const pay = (idempotencyKey: string) => a.createBookingIntent({ bookingId: 'b1', bookingNumber: 'CC-1', offerVersion: 1, amountCents: 44071, customerId: 'cus_1', description: 'x', idempotencyKey });
  const first = await pay('k');
  await a.cancelIntent(first.id, 'void:1');
  const second = await pay(`k:after:${first.id}`);
  assert.equal((await pay('k')).id, second.id);
  fake.intents.get(second.id)!.status = 'REQUIRES_CAPTURE';
  assert.equal((await pay('k')).status, 'requires_capture', 'a hold already placed is handed back');
  assert.equal(fake.intents.size, 2);
});

test('deposit hold on the saved card: a pre_auth up to 30 days; a declined card is an answer, not an error', async () => {
  const { a } = setup();
  const h = await a.chargeOffSession({ customerId: 'cus_1', paymentMethodId: 'cst_saved', amountCents: 50000, capture: 'manual', extendedHold: true, description: 'Deposit hold',
    metadata: { booking_id: 'b1', purpose: 'staff_request', covers: 'deposit' }, idempotencyKey: 'hold:b1:1' });
  assert.equal(h.status, 'requires_capture');
  assert.equal(h.extendedAuth, true);
  assert.ok(h.captureBefore! > T0 / 1000 + 29 * 86400);
  const part = await a.captureIntent(h.id, 'cap:part', 12000);
  assert.equal(part.status, 'succeeded');
  const no = await a.chargeOffSession({ customerId: 'cus_1', paymentMethodId: 'cst_declined', amountCents: 2000, description: 'Toll', metadata: { booking_id: 'b1' }, idempotencyKey: 'toll:1' });
  assert.equal(no.status, 'requires_payment_method');
  assert.match(no.lastError!, /declined/);
  const none = await a.chargeOffSession({ customerId: 'cus_1', paymentMethodId: '', amountCents: 2000, description: 'Toll', metadata: {}, idempotencyKey: 'toll:2' });
  assert.equal(none.lastErrorCode, 'no_saved_card');
});

test('release a hold, refund a payment (never more than was paid), ids of the old processor are refused', async () => {
  const { a, fake } = setup();
  const i = await a.createStaffIntent({ amountCents: 30000, customerId: 'cus_1', capture: 'manual', description: 'Deposit', metadata: { booking_id: 'b1' }, idempotencyKey: 'payreq:1' });
  renterPays(fake, i.id, true);
  assert.equal((await a.cancelIntent(i.id, 'void:1')).status, 'canceled');
  const p = await a.createGiftIntent({ giftCardId: 'g1', amountCents: 10000, customerId: 'cus_1', description: 'Gift', idempotencyKey: 'gift:1' });
  renterPays(fake, p.id, false, true);
  const paid = await a.retrieveIntent(p.id);
  assert.equal(paid.card?.last4, '4444');
  await assert.rejects(a.refund({ paymentIntentId: p.id, chargeId: null, amountCents: 20000, idempotencyKey: 'r1', metadata: {} }), /greater than the charge/);
  // REQ-1446: refused before anything is sent says so; an amount already used up does not
  await assert.rejects(a.refund({ paymentIntentId: null, chargeId: null, amountCents: 100, idempotencyKey: 'r0', metadata: {} }), (e: { refused?: boolean }) => e.refused === true);
  const r = await a.refund({ paymentIntentId: p.id, chargeId: null, amountCents: 4000, idempotencyKey: 'r2', metadata: { refund_id: 'x' } });
  assert.deepEqual([r.status, r.amountCents], ['pending', 4000]);
  await assert.rejects(a.retrieveIntent('pi_123'), /old card processor/);
  await assert.rejects(a.createCardSetup({ customerId: 'c', description: 'x', metadata: {}, idempotencyKey: 'k' }), /not available with Airwallex/);
});

test('REQ-996: a payment-link payment with no card on the payment reads it from its attempts', async () => {
  const { a, fake } = setup();
  fake.intents.set('int_link1abcdef', { id: 'int_link1abcdef', status: 'SUCCEEDED', amount: 500, currency: 'CAD', payment_link_id: 'pl_9' });
  fake.attempts.set('int_link1abcdef', [{ id: 'att_f', status: 'FAILED', payment_method: { card: { brand: 'visa', last4: '1111' } } },
    { id: 'att_ok', status: 'SETTLED', payment_method: { card: { brand: 'mastercard', last4: '0864', card_type: 'credit' } } }]);
  assert.equal((await a.retrieveIntent('int_link1abcdef')).card?.last4, '0864');
  fake.intents.set('int_link2abcdef', { id: 'int_link2abcdef', status: 'SUCCEEDED', amount: 500, currency: 'CAD' });
  assert.equal((await a.retrieveIntent('int_link2abcdef')).card, null);
});

test('statuses and cards in Stripe\'s words', () => {
  assert.equal(statusOf('REQUIRES_CAPTURE'), 'requires_capture');
  assert.equal(statusOf('CANCELLED'), 'canceled');
  assert.equal(statusOf('PENDING_REVIEW'), 'processing');
  assert.equal(cardOf({ latest_payment_attempt: { payment_method: { googlepay: { tokenized_card: { brand: 'VISA', last4: '1111', type: 'debit' } } } } })?.funding, 'debit');
  assert.equal(cardOf({}), null);
  assert.equal(refundOf({ id: 'rfd_1', amount: 1, status: 'SETTLED' }).status, 'succeeded');
  assert.equal(refundOf({ id: 'rfd_1', amount: 1, status: 'FAILED' }).status, 'failed');
  const i = toIntent({ id: 'int_x', status: 'SUCCEEDED', amount: 300, currency: 'CAD', created_at: new Date(T0).toISOString() }, 'prod', T0);
  assert.deepEqual([i.amountCents, i.currency, i.clientSecret], [30000, 'cad', null]);
});

test('webhook: the signature over the timestamp and the raw body; stale or changed events are refused', async () => {
  const body = JSON.stringify({ id: 'evt_1', name: 'payment_intent.succeeded', data: { object: { id: 'int_abc' } } });
  const ts = String(T0);
  const sig = await signAirwallexWebhook(body, ts, 'whsec');
  const e = await verifyAirwallexWebhook(body, { timestamp: ts, signature: sig }, 'whsec', T0 + 1000);
  assert.equal(e.name, 'payment_intent.succeeded');
  await assert.rejects(verifyAirwallexWebhook(body.replace('int_abc', 'int_abd'), { timestamp: ts, signature: sig }, 'whsec', T0), /Bad signature/);
  await assert.rejects(verifyAirwallexWebhook(body, { timestamp: ts, signature: sig }, 'whsec', T0 + 11 * 60_000), /Stale/);
  await assert.rejects(verifyAirwallexWebhook(body, { timestamp: null, signature: sig }, 'whsec', T0), /Missing/);
});

test('webhook steps: payments settle in Stripe\'s words, refunds and disputes are recorded', () => {
  assert.deepEqual(airwallexStep('payment_intent.requires_capture', { id: 'int_1' }), { do: 'intent', intent: 'int_1', stripeType: 'payment_intent.amount_capturable_updated' });
  assert.deepEqual(airwallexStep('payment_intent.cancelled', { id: 'int_1' }), { do: 'intent', intent: 'int_1', stripeType: 'payment_intent.canceled' });
  assert.deepEqual(airwallexStep('payment_attempt.expired', { payment_intent_id: 'int_1' }), { do: 'hold_lapsed', intent: 'int_1' });
  const r = airwallexStep('refund.failed', { id: 'rfd_1', amount: 12.5, payment_intent_id: 'int_1', metadata: { refund_id: 'u1' }, failure_details: { message: 'Insufficient balance' } });
  assert.deepEqual(r, { do: 'refund', p: { refund_id: 'rfd_1', status: 'failed', amount_cents: 1250, intent_id: 'int_1', site_refund_id: 'u1', failure_reason: 'Insufficient balance' } });
  const d = airwallexStep('payment_dispute.requires_response', { id: 'dsp_1', amount: 300, status: 'REQUIRES_RESPONSE', payment_intent_id: 'int_1', reason: { description: 'Fraud' }, due_at: '2026-12-20T00:00:00Z' });
  assert.equal(d.do === 'dispute' && d.p.status, 'open');
  assert.equal(disputeStatus('CHALLENGED'), 'evidence_submitted');
  assert.equal(disputeStatus('REVERSED'), 'won');
  assert.equal(disputeStatus('ACCEPTED'), 'lost');
  // the names the dashboard actually sends (Dec 6 2026)
  assert.deepEqual(airwallexStep('payment_intent.capture_required', { id: 'int_2' }), { do: 'intent', intent: 'int_2', stripeType: 'payment_intent.amount_capturable_updated' });
  assert.deepEqual(airwallexStep('payment_intent.customer_action_required', { id: 'int_2' }), { do: 'intent', intent: 'int_2', stripeType: 'payment_intent.requires_action' });
  assert.equal(airwallexStep('refund.succeeded', { id: 'rfd_2', amount: 5, payment_intent_id: 'int_2' }).do, 'refund');
  assert.equal(airwallexStep('refund.received', { id: 'rfd_2' }).do, 'ignore');
  const d2 = airwallexStep('dispute.rfi_received_by_merchant', { dispute_id: 'dst_1', dispute_amount: 10, status: 'NEED_RESPONSE', stage: 'RFI', dispute_reason_type: 'FRAUDULENT', payment_intent_id: 'int_2' });
  assert.deepEqual(d2, { do: 'dispute', p: { dispute_id: 'dst_1', status: 'open', amount_cents: 1000, reason: 'FRAUDULENT', intent_id: 'int_2', evidence_due_at: null } });
  assert.equal((airwallexStep('dispute.dispute_responded_by_merchant', { dispute_id: 'dst_1', status: 'NEED_RESPONSE' }) as { p: { status: string } }).p.status, 'evidence_submitted');
  assert.equal((airwallexStep('dispute.won', { dispute_id: 'dst_1', status: 'WON' }) as { p: { status: string } }).p.status, 'won');
  assert.equal((airwallexStep('dispute.pre_chargeback_accepted', { dispute_id: 'dst_1' }) as { p: { status: string } }).p.status, 'lost');
  assert.deepEqual(airwallexStep('customer.created', { id: 'cus_1' }), { do: 'ignore' });
});

test('connector: find flags untied payments; a settlement becomes reconciliation items', async () => {
  const items: AwxIntent[] = [
    { id: 'int_a', status: 'SUCCEEDED', amount: 412.98, currency: 'CAD', created_at: '2026-12-03T18:00:00Z', payment_link_id: 'pl_1', latest_payment_attempt: { payment_method: { applepay: { tokenized_card: { brand: 'visa', last4: '1234' } } } } },
    { id: 'int_b', status: 'SUCCEEDED', amount: 300, currency: 'CAD', created_at: '2026-12-03T19:00:00Z', metadata: { booking_id: 'b9', booking_number: 'CC-9', purpose: 'booking_total' } },
    { id: 'int_c', status: 'REQUIRES_PAYMENT_METHOD', amount: 50, currency: 'CAD' }
  ];
  const found = await findAirwallexPayments(async () => ({ items, has_more: false }), { from: new Date(T0 - 86400000 * 3), to: new Date(T0), amount_cents: null },
    async (ids): Promise<AirwallexKnown> => (ids.includes('int_b') ? { int_b: { booking_number: 'CC-9', recorded: true, status: 'succeeded' } } : {}));
  assert.equal(found.count, 2);
  assert.equal(found.untied, 1);
  assert.deepEqual([found.payments[1]!.payment_intent, found.payments[1]!.wallet, found.payments[1]!.card], ['int_a', 'apple_pay', 'visa 1234']);
  const p = payoutOf({ id: 'stl_1', amount: 700, settled_at: '2026-12-05T10:00:00Z' }, [
    { transaction_id: 't1', transaction_type: 'PAYMENT', payment_intent_id: 'int_a', gross_amount: 412.98, fees: 12.3 },
    { transaction_id: 't2', transaction_type: 'REFUND', payment_intent_id: 'int_b', gross_amount: 20 }]);
  assert.deepEqual([p.ref, p.paid_on, p.amount_cents], ['stl_1', '2026-12-05', 70000]);
  assert.deepEqual(p.items.map((x) => [x.kind, x.amount_cents, x.fee_cents]), [['charge', 41298, 1230], ['refund', -2000, 0]]);
});

test('REQ-297: an untied payment carries its likely bookings, asked with the card fingerprint, the cardholder and the amount', async () => {
  const items: AwxIntent[] = [
    { id: 'int_u', status: 'SUCCEEDED', amount: 250, currency: 'CAD', created_at: '2026-12-03T18:00:00Z', latest_payment_attempt: { payment_method: { card: { brand: 'visa', last4: '4321', name: 'Rita Renter', fingerprint: 'fp1' } } } },
    { id: 'int_k', status: 'SUCCEEDED', amount: 300, currency: 'CAD', created_at: '2026-12-03T19:00:00Z', metadata: { booking_id: 'b9', purpose: 'booking_total' } }
  ];
  const asked: unknown[] = [];
  const found = await findAirwallexPayments(async () => ({ items, has_more: false }), { from: new Date(T0 - 86400000 * 3), to: new Date(T0), amount_cents: null },
    async () => ({}), async (q) => { asked.push(q); return [{ booking_number: 'CC-7', why: 'the same card is saved for this renter' }]; });
  assert.deepEqual(asked, [{ fingerprint: 'airwallex:fp1', card_name: 'Rita Renter', amount_cents: 25000 }], 'only the untied payment is looked up');
  assert.deepEqual(found.payments.find((x) => x.payment_intent === 'int_u')!.likely_bookings, [{ booking_number: 'CC-7', why: 'the same card is saved for this renter' }]);
  assert.equal(found.payments.find((x) => x.payment_intent === 'int_k')!.likely_bookings, undefined);
});

test('REQ-297 (Dec 19): an untied link payment is read in full, matched on the link title, and gets a reason when nothing matches', async () => {
  const items: AwxIntent[] = [
    { id: 'int_l1', status: 'SUCCEEDED', amount: 720, currency: 'CAD', created_at: '2026-12-10T23:53:08Z', payment_link_id: 'pl_1' },
    { id: 'int_l2', status: 'SUCCEEDED', amount: 480, currency: 'CAD', created_at: '2026-12-03T02:38:22Z', payment_link_id: 'pl_2' }
  ];
  const asked: unknown[] = [];
  const found = await findAirwallexPayments(async () => ({ items, has_more: false }), { from: new Date(T0 - 86400000 * 20), to: new Date(T0 + 86400000 * 10), amount_cents: null },
    async () => ({}), async (q) => { asked.push(q); return q.card_name === 'Rita Renter' ? [{ booking_number: 'CC-7', why: 'name' }] : []; },
    async (id, link) => (id === 'int_l1'
      ? { intent: { id, latest_payment_attempt: { payment_method: { card: { brand: 'visa', last4: '1111', fingerprint: 'fp9' } } } } as AwxIntent, link: { title: 'Rita Renter' } }
      : { intent: null, link: link ? { reference: '' } : null }));
  const l1 = found.payments.find((x) => x.payment_intent === 'int_l1')!;
  const l2 = found.payments.find((x) => x.payment_intent === 'int_l2')!;
  assert.deepEqual(asked[0], { fingerprint: 'airwallex:fp9', card_name: 'Rita Renter', amount_cents: 72000 }, 'the full payment gives the card, the link title stands in for the missing name');
  assert.deepEqual([l1.card, l1.link_title, l1.likely_bookings, l1.reason], ['visa 1111', 'Rita Renter', [{ booking_number: 'CC-7', why: 'name' }], undefined]);
  assert.deepEqual([l2.link_title, l2.likely_bookings], [null, []]);
  assert.match(l2.reason ?? '', /no card, cardholder name or link title/);
});

test('REQ-580 sweep: known payments are left alone, the site\'s own are settled, the rest are untied', () => {
  const p = sweepPlan([
    { id: 'int_known1', status: 'SUCCEEDED', amount: 10, currency: 'CAD', metadata: { purpose: 'booking_total' } },
    { id: 'int_site01', status: 'SUCCEEDED', amount: 20, currency: 'CAD', metadata: { purpose: 'booking_total', booking_id: 'b1' } },
    { id: 'int_link01', status: 'SUCCEEDED', amount: 30, currency: 'CAD', payment_link_id: 'pl_1', metadata: { booking_id: 'b2', kind: 'airwallex_link' } },
    { id: 'int_dash01', status: 'SUCCEEDED', amount: 40, currency: 'CAD' },
    { id: 'int_open01', status: 'REQUIRES_PAYMENT_METHOD', amount: 50, currency: 'CAD' }
  ], { int_known1: { booking_number: 'CC-1' } });
  assert.deepEqual(p.settle.map((i) => i.id), ['int_site01']);
  assert.deepEqual(p.untied.map((i) => i.id), ['int_link01', 'int_dash01']);
});

test('REQ-812: the booking facts go with the intent (no customer object with a saved customer); a refused field never stops the payment', async () => {
  const risk = { order: { type: 'car_rental' }, customer: { email: 'maya@example.com' }, additional_info: { customer_activity_data: { account_type: 'PRIVATE' } } };
  const now = T0;
  const fake = fakeAirwallex(() => now);
  const asked: string[] = [];
  const a = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, fake.f, () => now), { env: 'demo', now: () => now, riskOf: async (id) => { asked.push(id); return risk; } });
  await a.createBookingIntent({ bookingId: 'b9', bookingNumber: 'CC-9', offerVersion: 1, amountCents: 1000, customerId: 'cus_saved', description: 'x', idempotencyKey: 'booking:b9:total:1' });
  const sent = fake.calls.find((c) => c.path.endsWith('/payment_intents/create'))!.body!;
  assert.deepEqual([asked, sent.order, sent.additional_info, sent.customer], [['b9'], risk.order, risk.additional_info, undefined]);
  assert.deepEqual(riskParts(risk, null).customer, risk.customer);
  assert.deepEqual(riskParts(null, null), {});

  // Airwallex refuses a risk field (400): the same payment again without the risk data
  const refusing = (async (url: string | URL, init?: RequestInit) => {
    const b = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    if (String(url).endsWith('/payment_intents/create') && b?.order) return new Response(JSON.stringify({ code: 'validation_error', message: 'order.type is invalid' }), { status: 400, headers: { 'content-type': 'application/json' } });
    return fake.f(url, init);
  }) as typeof fetch;
  const b = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, refusing, () => now), { env: 'demo', now: () => now, riskOf: async () => risk });
  const i = await b.createBookingIntent({ bookingId: 'b8', bookingNumber: 'CC-8', offerVersion: 1, amountCents: 1000, customerId: '', description: 'x', idempotencyKey: 'booking:b8:total:1' });
  assert.equal(i.status, 'requires_payment_method');
  const plain = fake.calls.filter((x) => x.path.endsWith('/payment_intents/create')).at(-1)!.body!;
  assert.deepEqual([plain.order, plain.customer, plain.additional_info, String(plain.request_id) !== String(sent.request_id)], [undefined, undefined, undefined, true]);
  // reading the facts fails: the payment still goes
  const c = airwallexAdapter(airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, fake.f, () => now), { env: 'demo', now: () => now, riskOf: async () => { throw new Error('db down'); } });
  assert.equal((await c.createBookingIntent({ bookingId: 'b7', bookingNumber: 'CC-7', offerVersion: 1, amountCents: 1000, customerId: '', description: 'x', idempotencyKey: 'booking:b7:total:1' })).status, 'requires_payment_method');
});

test('REQ-792: the owner debit: consent verified by small deposits, then a debit against it, never twice', async () => {
  const { a, fake } = setup();
  const c = await a.createDebitConsent({ ownerId: 'o1', customerId: 'cus_o1', accountHolder: 'Olga', ownerEmail: 'o@example.com', business: false, institution: '003', transit: '12345', account: '1234567', returnUrl: 'https://carmacars.ca/owner/banking', idempotencyKey: 'owner-debit-setup:o1:4567:1' });
  assert.deepEqual([c.status, c.bank, c.next?.includes('2 small deposits')], ['pending', { name: 'Test Bank', last4: '4567' }, true]);
  const sent = fake.calls.filter((x) => x.path.includes('/payment_consents/'));
  assert.deepEqual(sent.map((x) => x.path.split('/').pop()), ['create', 'verify']);
  assert.deepEqual([sent[0]!.body!.next_triggered_by, sent[0]!.body!.merchant_trigger_reason], ['merchant', 'unscheduled']);
  assert.deepEqual((sent[1]!.body!.verification_options as { eft_direct_debit: { method: string } }).eft_direct_debit.method, 'micro_deposit');
  // REQ-1152: what Airwallex's own example of this call carries: the agreement's version, the name on the statement, the way back
  const pm = sent[1]!.body!.payment_method as { eft_direct_debit: Record<string, unknown> };
  assert.deepEqual([pm.eft_direct_debit.mandate_version, sent[1]!.body!.descriptor, sent[1]!.body!.return_url], ['1.0', 'CARMACARS', 'https://carmacars.ca/owner/banking']);
  assert.equal(JSON.stringify(fake.calls.map((x) => x.path)).includes('1234567'), false, 'the account number is only in the body');
  const bad = await a.createDebitConsent({ ownerId: 'o2', customerId: 'cus_o2', accountHolder: 'Ned', ownerEmail: '', business: true, institution: '003', transit: '12345', account: '1230002', returnUrl: 'https://carmacars.ca/owner/banking', idempotencyKey: 'owner-debit-setup:o2:0002:1' });
  assert.deepEqual([bad.status, bad.lastError], ['failed', 'The bank account was refused']);
  assert.equal((await a.retrieveDebitConsent(c.id)).status, 'verified');
  assert.equal(consentOf({ id: 'x', status: 'DISABLED' }).status, 'disabled');

  const req = { customerId: 'cus_o1', consentId: c.id, amountCents: 4520, description: 'CarmaCars invoice 1', metadata: { purpose: 'owner_invoice', owner_invoice_id: 'inv1', debit_attempt_id: 'att1' }, idempotencyKey: 'att-key-1' };
  const d = await a.chargeDebit(req);
  assert.deepEqual([d.status, d.methodType, d.amountCents, d.clientSecret], ['processing', 'eft_debit', 4520, null]);
  assert.deepEqual(fake.calls.filter((x) => x.path.endsWith('/confirm')).at(-1)!.body!.payment_consent_reference, { id: c.id });
  const again = await a.chargeDebit(req);
  assert.equal(again.id, d.id, 'the same attempt is the same intent');
  assert.equal(new Set(fake.calls.filter((x) => x.path.endsWith('/payment_intents/create')).map((x) => x.body!.request_id)).size, 1, 'one request id for two sends: Airwallex makes one intent');
  // a consent Airwallex refuses: the debit is a refusal with its words, not a thrown error
  const refused = await a.chargeDebit({ ...req, consentId: 'cst_closed', idempotencyKey: 'att-key-2' }).catch((e: unknown) => e);
  assert.ok(refused instanceof AirwallexError && permanentRefusal(refused), 'a refused consent is thrown, and it is the owner\'s (final)');
  assert.equal(permanentRefusal(new AirwallexError(400, 'validation_error', 'amount is invalid')), false, 'our own bad request is never the owner\'s failed debit');
  assert.equal(permanentRefusal(new AirwallexError(404, 'resource_not_found', 'customer not found')), false);
});

test('REQ-792: owner debit rules: bank numbers, insufficient funds is the only Late Fee reason, which refusals are final, the consent events', () => {
  const ok = { holder: 'Olga', institution: '003', transit: '12345', account: '1234567' };
  assert.equal(bankProblem(ok), null);
  assert.match(bankProblem({ ...ok, institution: '03' })!, /institution/);
  assert.match(bankProblem({ ...ok, transit: '1234' })!, /transit/);
  assert.match(bankProblem({ ...ok, account: '123456' })!, /account number/);
  assert.match(bankProblem({ ...ok, holder: ' ' })!, /name/);
  assert.equal(debitErrorCode('insufficient_funds', null), 'insufficient_funds');
  assert.equal(debitErrorCode('payment_failed', 'Not sufficient funds in the account'), 'insufficient_funds');
  assert.equal(debitErrorCode('account_closed', 'The account is closed.'), 'account_closed');
  assert.equal(permanentRefusal(new AirwallexError(400, 'x', 'The bank account was rejected')), true);
  assert.equal(permanentRefusal(new AirwallexError(400, 'x', 'bad')), false);
  for (const status of [401, 403, 429, 500, 503]) assert.equal(permanentRefusal(new AirwallexError(status, 'x', 'no')), false, String(status));
  assert.equal(permanentRefusal(new Error('network')), false);
  assert.deepEqual(airwallexStep('payment_consent.verified', { id: 'cst_1' }), { do: 'consent', consent: 'cst_1' });
  assert.deepEqual(airwallexStep('payment_consent.disabled', { id: 'cst_1' }), { do: 'consent', consent: 'cst_1' });
  assert.deepEqual(airwallexStep('payment_consent.created', { id: 'cst_1' }), { do: 'ignore' });
});

test('REQ-1125: the wallet balance is read per currency and shown in cents', async () => {
  const seen: string[] = [];
  const f = (async (url: string, init?: { method?: string }) => {
    seen.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('/authentication/login')) return new Response(JSON.stringify({ token: 't', expires_at: new Date(T0 + 1_800_000).toISOString() }));
    return new Response(JSON.stringify([{ currency: 'CAD', available_amount: 1296.5, pending_amount: 10, total_amount: 1306.5 }, { currency: 'USD', available_amount: 0, total_amount: 0 }]));
  }) as unknown as typeof fetch;
  const b = await airwallexApi({ clientId: 'c', apiKey: 'k' }, f, () => T0).balances();
  assert.ok(seen.some((s) => s === 'GET https://api.airwallex.com/api/v1/balances/current'));
  assert.deepEqual(walletView(b)[0], { currency: 'CAD', available_cents: 129650, pending_cents: 1000, reserved_cents: 0, total_cents: 130650 });
  assert.equal(cadAvailableCents(b), 129650);
  assert.equal(cadAvailableCents([{ currency: 'USD', available_amount: 5 }]), null);
});

test('REQ-1152: a failed debit set-up logs the real reason without bank numbers and tells the owner what to do', () => {
  const perm = debitSetupRefusal(new AirwallexError(403, 'unauthorized', 'Insufficient permissions'));
  assert.match(perm.log, /403 unauthorized: Insufficient permissions/);
  assert.doesNotMatch(perm.owner, /check them/i, 'our own key problem never asks the owner to retype');
  const bad = debitSetupRefusal(new AirwallexError(400, 'validation_error', 'account_number 1234567 is invalid'));
  assert.match(bad.owner, /refused the bank details/);
  assert.doesNotMatch(`${bad.log} ${bad.owner}`, /1234567/, 'no bank number is kept or shown');
  assert.match(debitSetupRefusal(new Error('boom')).log, /boom/);
  // bank debit not open on our account hides the option; the owner's details, a wrong key and an outage never do
  const no = (s: number, code: string, m: string) => debitSetupRefusal(new AirwallexError(s, code, m)).notOffered;
  for (const m of ['The payment method eft_direct_debit is not enabled for this account', 'Payment method type is unsupported', 'EFT direct debit is not activated for your merchant account', 'payment_method_not_activated', 'Please activate eft_direct_debit',
    'Your account does not have access to this payment method', 'eft_direct_debit is not supported (field: payment_method.type)']) assert.equal(no(400, 'validation_error', m), true, m);
  assert.equal(perm.notOffered, true);
  assert.doesNotMatch(debitSetupRefusal(new AirwallexError(400, 'x', 'eft_direct_debit is not enabled for this account')).owner, /refused the bank details/);
  for (const [s, m] of [[400, 'account_number 1234567 is invalid'], [400, 'eft_direct_debit.institution_number is not supported'], [400, 'The bank account is not active'],
    [400, 'The bank account is not supported for direct debit'], [400, 'Institution 999 is not supported for eft_direct_debit'], [400, 'This bank account is inactive (field: payment_method.eft_direct_debit)'],
    [400, 'Business accounts are not supported (field: payment_method.eft_direct_debit.business_account)'], [400, 'mandate_version is not supported'], [401, 'payment method not enabled'], [500, 'payment method unavailable'], [429, 'too many']] as const) assert.equal(no(s, 'x', m), false, m);
});

// REQ-1129 (6760): field staff expense cards. The card is frozen with INACTIVE and unfrozen with ACTIVE plus a limit; a purchase
// counts only when it was approved, in a positive amount and not a reversal.
test('REQ-1129 issuing: freeze, unfreeze with a limit, close, and which purchases count', async () => {
  const seen: Array<{ path: string; body: Record<string, unknown> | null }> = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/authentication/login')) return new Response(JSON.stringify({ token: 't', expires_at: new Date(T0 + 1_800_000).toISOString() }), { status: 201 });
    seen.push({ path, body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ card_id: 'c1', card_status: 'X', items: [] }), { status: 200 });
  }) as typeof fetch;
  const api = airwallexIssuingApi({ clientId: 'x', apiKey: 'y', env: 'demo' }, f, () => T0);
  await api.setCard('c1', false, 20000);
  await api.setCard('c1', true, 15050);
  await api.closeCard('c1');
  assert.deepEqual(seen[0], { path: '/api/v1/issuing/cards/c1/update', body: { card_status: 'INACTIVE' } });
  assert.equal(seen[1]!.body!.card_status, 'ACTIVE');
  assert.deepEqual((seen[1]!.body!.authorization_controls as { transaction_limits: { limits: unknown[] } }).transaction_limits.limits, [{ amount: 150.5, interval: 'PER_TRANSACTION' }, { amount: 150.5, interval: 'DAILY' }]);
  assert.equal(seen[2]!.body!.card_status, 'CLOSED');
  const t = { transaction_id: 'a', status: 'APPROVED', billing_amount: 43.21, billing_currency: 'CAD', merchant: { name: 'Parts' }, transaction_date: '2026-12-13T15:00:00Z' };
  assert.equal(txnForDb('c1', t).amount_cents, 4321);
  assert.equal(txnForDb('c1', t).counts, true);
  assert.equal(txnForDb('c1', { ...t, status: 'DECLINED' }).counts, false);
  assert.equal(txnForDb('c1', { ...t, transaction_type: 'REFUND' }).counts, false);
  assert.equal(txnForDb('c1', { ...t, failure_reason: 'x' }).counts, false);
  const fake = fakeIssuingApi();
  const h = await fake.createCardholder({ email: 'a@example.test', first_name: 'A', last_name: 'B', date_of_birth: '1990-01-01', address: { line1: '1 St', city: 'Toronto', postcode: 'M1M1M1', country: 'CA' } });
  assert.equal((await fake.cardholder(h.cardholder_id)).status, 'PENDING');
  assert.equal((await fake.cardholder(h.cardholder_id)).status, 'READY');
  const c = await fake.createCard({ request_id: 'r', cardholder_id: h.cardholder_id, created_by: 'x', nick_name: 'n', limit_cents: 100 });
  await fake.setCard(c.card_id, false, 100);
  assert.equal(fake.cards.get(c.card_id)!.status, 'INACTIVE');
});

test('REQ-811 (Dec 19): dispute evidence goes to Airwallex as image files on the File Service, then one challenge with the facts and no plate or VIN', async () => {
  const { agentFiles, agentGaps, challengeBody, evidenceFiles, evidenceMime } = await import('../../features/disputes/airwallex-challenge.ts');
  const ev = {
    pack: { id: 'pk1', stripe_dispute_ref: null }, dispute: { amount_cents: 48000, reason: 'fraudulent', evidence_due_at: null, charge_id: null, intent_id: 'int_1' },
    booking: { id: 'b1', booking_number: 'CC-10999', agreement_number: 'RA-1', status: 'completed', pickup_at: '2026-12-01T15:00:00Z', return_at: '2026-12-03T15:00:00Z',
      handed_over_at: '2026-12-01T15:10:00Z', checked_in_at: '2026-12-03T14:50:00Z', vehicle: { year: 2022, make: 'Toyota', model: 'Corolla', plate: 'SECRETPL8', vin: 'SECRETVIN123' }, total_cents: 48000, deposit_cents: 0 },
    renter: { legal_name: 'Pat Renter', email: 'pat@example.com', mobile: null, address: '1 Secret St', postal_code: null, created_at: '2026-11-01T00:00:00Z' },
    licence: [{ kind: 'licence_front', status: 'ok', driver: 'Pat', bucket: 'ids', path: 'a/front.jpg', mime: 'image/jpeg', uploaded_at: '' },
      { kind: 'selfie', status: 'ok', driver: 'Pat', bucket: 'ids', path: 'a/selfie.heic', mime: 'image/heic', uploaded_at: '' }],
    reports: [
      { kind: 'check_out', performed_at: '2026-12-03T14:50:00Z', completed_at: '2026-12-03T14:55:00Z', photos: [{ shot: 'front', bucket: 'photos', path: 'r/ret.webp', taken_at: '', latitude: null, longitude: null }] },
      { kind: 'check_in', performed_at: '2026-12-01T15:00:00Z', completed_at: '2026-12-01T15:05:00Z', photos: [{ shot: 'front', bucket: 'photos', path: 'r/pick.png', taken_at: '', latitude: null, longitude: null }, { shot: 'doc', bucket: 'photos', path: 'r/x.pdf', taken_at: '', latitude: null, longitude: null }] }
    ],
    agreements: [{ kind: 'rental_agreement', number: 'RA-1', status: 'completed', completed_at: '2026-11-30T20:00:00Z', document_sha256: null, signed_document: null, companion_document: null, signers: [] }],
    trips: { previous_completed: 2 }
  } as unknown as Parameters<typeof challengeBody>[0];
  assert.equal(evidenceMime(null, 'x/y.JPG'), 'image/jpeg');
  const files = evidenceFiles(ev);
  // the HEIC selfie and the PDF are refused by Airwallex, so they are left out; pickup photos come before return photos
  assert.deepEqual(files.map((f) => [f.type, f.path]), [['CUSTOMER', 'a/front.jpg'], ['ORDER', 'r/pick.png'], ['ORDER', 'r/ret.webp']]);
  // REQ-1486: an agent sends only the renter's own ID, and nothing while a part did not go up
  const own = [{ kind: 'licence_front', path: 'a/front.jpg' }, { kind: 'licence_back', path: 'a/back.pdf' }, { kind: 'selfie', path: 'a/selfie.heic' }];
  assert.deepEqual(agentFiles([...files, { bucket: 'ids', path: 'b/partner.jpg', mime: 'image/jpeg', type: 'CUSTOMER', name: 'p' }], own).map((f) => f.path), files.map((f) => f.path));
  assert.deepEqual(agentGaps(['a/front.jpg'], own), ['licence back', 'selfie']);
  assert.deepEqual(agentGaps(own.map((o) => o.path), own), []);
  const body = challengeBody(ev, { CUSTOMER: ['f1'], ORDER: ['f2', 'f3'] }, 'dispute_challenge:pk1');
  assert.equal(body.product_type, 'RESERVE_OR_BOOKING');
  assert.equal(body.reason, 'PRODUCT_RECEIVED');
  assert.deepEqual((body.supporting_documents as { documents: Array<{ type: string; file_ids: string[] }> }).documents.map((d) => [d.type, d.file_ids]), [['CUSTOMER', ['f1']], ['ORDER', ['f2', 'f3']]]);
  assert.deepEqual(body.delivery_info, { delivered_at: '2026-12-01T15:10:00Z' });
  assert.equal((body.order_info as { total_amount: number }).total_amount, 480);
  const text = JSON.stringify(body);
  assert.match(text, /signed the rental agreement/);
  assert.ok(!/SECRETPL8|SECRETVIN123|Secret St/.test(text), 'no plate, VIN or address goes to Airwallex');
  // no file: no supporting_documents at all
  assert.equal(challengeBody(ev, { CUSTOMER: [], ORDER: [] }, 'r').supporting_documents, undefined);

  // the client: the upload goes to the File Service host as multipart with the bearer; the challenge to the dispute path
  const seen: Array<{ url: string; body: unknown; auth: string | null }> = [];
  const f = (async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers);
    if (url.endsWith('/authentication/login')) return new Response(JSON.stringify({ token: 'tok', expires_at: '2026-12-04T16:00:00Z' }), { status: 201 });
    seen.push({ url, body: init.body instanceof FormData ? 'form' : JSON.parse(String(init.body)), auth: h.get('authorization') });
    return new Response(JSON.stringify(url.includes('/files/') ? { file_id: 'file_1' } : { id: 'dis_1', status: 'CHALLENGED' }), { status: 200 });
  }) as unknown as typeof fetch;
  const api = airwallexApi({ clientId: 'cid', apiKey: 'key', env: 'demo' }, f, () => T0);
  assert.deepEqual(await api.uploadFile('CC-10999-id-1.jpeg', new Uint8Array([1, 2, 3]), 'image/jpeg'), { file_id: 'file_1' });
  assert.equal((await api.challengeDispute('dis_1', body)).status, 'CHALLENGED');
  assert.deepEqual(seen.map((s) => [s.url, s.auth, s.body === 'form' ? 'form' : (s.body as { request_id: string }).request_id]),
    [['https://files.sandbox.airwallex.com/api/v1/files/upload', 'Bearer tok', 'form'], ['https://api.sandbox.airwallex.com/api/v1/pa/payment_disputes/dis_1/challenge', 'Bearer tok', 'dispute_challenge:pk1']]);
});

test('REQ-1061 (Dec 20): a refusal names the field Airwallex points to, so a failed payout says what to fix', async () => {
  const { airwallexRefusal } = await import('./airwallex-api.ts');
  const e = airwallexRefusal(400, { code: 'validation_failed', message: 'This field is required', source: 'beneficiary.address.street_address' });
  assert.equal(e.status, 400);
  assert.equal(e.code, 'validation_failed');
  assert.equal(e.message, 'This field is required (field: beneficiary.address.street_address)');
  assert.equal(airwallexRefusal(500, null).message, 'Airwallex answered 500');
  assert.match(airwallexRefusal(400, { message: 'Invalid', details: [{ source: 'x' }] }).message, /^Invalid \[\{"source":"x"\}\]$/);
  assert.equal(airwallexRefusal(400, { message: 'Invalid', details: 'account 123456789 refused' }).message, 'Invalid account *** refused', 'no bank number in the reason');
});

test('REQ-1237 (Dec 21): airwallex_account says why attempts did not pay and whether Issuing answers', async () => {
  const { notPaidView, accountView } = await import('../../features/api-access/airwallex-inspect.ts');
  const open = (id: string, attempt?: { status?: string; failure_code?: string }) => ({ id, status: 'REQUIRES_PAYMENT_METHOD', amount: 10, currency: 'CAD', ...(attempt ? { latest_payment_attempt: attempt } : {}) }) as AwxIntent;
  const n = notPaidView([open('a'), open('b'), open('c', { status: 'FAILED', failure_code: 'issuer_declined' }), { ...open('d'), status: 'SUCCEEDED' } as AwxIntent]);
  assert.deepEqual(n, { 'no card tried (left the form)': 2, 'failed: issuer_declined': 1 });
  const v = accountView(true, null, 'prod', true, [], 0, [], undefined, { enabled: false, error: 'Forbidden' });
  assert.equal(v.issuing?.enabled, false);
  assert.match(v.issuing!.note, /key lacks the Issuing permission/);
  assert.equal(accountView(true, null, 'prod', true, [], 0, []).issuing, null);
  // the probe reads one page of cards and a refusal comes back as the error
  const f = (async (url: string) => url.endsWith('/authentication/login') ? new Response(JSON.stringify({ token: 't', expires_at: '2026-12-04T16:00:00Z' }), { status: 201 })
    : new Response(JSON.stringify({ code: 'forbidden', message: 'No permission' }), { status: 403 })) as unknown as typeof fetch;
  await assert.rejects(airwallexIssuingApi({ clientId: 'x', apiKey: 'y', env: 'demo' }, f, () => T0).probe(), /No permission/);
  assert.deepEqual(await fakeIssuingApi().probe(), { cards_seen: 0 });
});

test('REQ-1309: a card window is called empty only with no event and nobody typing in a form that is there', () => {
  assert.ok(dropInShown({ event: true, frameHeight: 0, typing: false }), 'Airwallex said something: the form is there');
  assert.ok(dropInShown({ event: false, frameHeight: 420, typing: true }), 'no ready event, but the person types in it');
  assert.ok(!dropInShown({ event: false, frameHeight: 420, typing: false }), 'a frame alone proves nothing');
  assert.ok(!dropInShown({ event: false, frameHeight: 20, typing: true }), 'a tap on an empty frame is not a form');
});
