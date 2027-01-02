// REQ-793: the Airwallex payout steps and the payouts API client against a faked Airwallex: no network, no key.
//   node --test --experimental-strip-types src/server/payout-steps.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beneficiaryBody, cadWallet, createPayee, refusalIsFinal, transferBody, type PayoutClaim } from './payout-steps.ts';
import { airwallexPayoutsApi, fakePayoutsApi, PAYOUTS_API_VERSION } from '../integrations/payments/airwallex-payouts.ts';
import { postGridApi } from '../integrations/payments/postgrid.ts';
import { chequeBank, chequeBody, chequeFrom, outcomeOfCheque, runCheques } from './city-pay-steps.ts';
import { billBeneficiary, billTransfer, interacBeneficiary, interacTransfer, outcomeOfTransfer, type AutoClaim } from './money-auto-steps.ts';

const claim = (over: Partial<PayoutClaim> = {}): PayoutClaim => ({
  ok: true, payout_id: 'p1', request_id: 'cc_payout_abc', recover: false, amount_cents: 123456, reason: 'wages_salary', reference: 'CARMACARS PAYOUT ABC',
  bank: { account_table: 'staff_payout_accounts', id: 'a1', account_holder: 'Jo Example', institution_no: '004', transit_no: '12345', account_no: 'v1.x.y', account_last4: '6789', beneficiary_id: null },
  payee: { name: 'Jo Example', company: false, first_name: 'Jo', last_name: 'Example' }, ...over
});

test('beneficiary: a Canadian Local EFT bank account, person or company', () => {
  const b = beneficiaryBody(claim(), '1234 56789') as { beneficiary: Record<string, unknown>; transfer_methods: string[] };
  assert.deepEqual(b.transfer_methods, ['LOCAL']);
  assert.equal(b.beneficiary.entity_type, 'PERSONAL');
  assert.equal(b.beneficiary.first_name, 'Jo');
  assert.equal(b.beneficiary.last_name, 'Example');
  assert.deepEqual(b.beneficiary.address, { country_code: 'CA' }, 'the country always goes: Airwallex refuses a beneficiary without it');
  assert.deepEqual(b.beneficiary.bank_details, { account_currency: 'CAD', account_name: 'Jo Example', account_number: '123456789', bank_country_code: 'CA', local_clearing_system: 'EFT', bank_name: 'Toronto-Dominion Bank',
    account_routing_type1: 'institution_number', account_routing_value1: '004', account_routing_type2: 'transit_number', account_routing_value2: '12345' });
  const c = beneficiaryBody(claim({ payee: { name: 'Example Collision Ltd', company: true, street: '1 Main St', city: 'Mississauga', province: 'Ontario', postal_code: 'l5b 1a1' } }), '1234567') as { beneficiary: Record<string, unknown> };
  assert.equal(c.beneficiary.entity_type, 'COMPANY');
  assert.equal(c.beneficiary.company_name, 'Example Collision Ltd');
  assert.deepEqual(c.beneficiary.address, { street_address: '1 Main St', city: 'Mississauga', state: 'ON', postcode: 'L5B1A1', country_code: 'CA' });
  assert.throws(() => beneficiaryBody(claim(), '12345'), /7 to 21 digits/);
  // REQ-1061 (Dec 21 live): Airwallex asks for bank_details.bank_name; an institution not in the table still gets a name
  const u = beneficiaryBody(claim({ bank: { ...claim().bank, institution_no: '999' } }), '1234567') as { beneficiary: { bank_details: Record<string, unknown> } };
  assert.equal(u.beneficiary.bank_details.bank_name, 'Canadian financial institution 999');
});

test('one routing number: the same bank and branch in one number, tried only when Airwallex asks for it', async () => {
  const b = beneficiaryBody(claim(), '123456789', true) as { beneficiary: { bank_details: Record<string, unknown> } };
  assert.equal(b.beneficiary.bank_details.account_routing_type1, 'routing_number');
  assert.equal(b.beneficiary.bank_details.account_routing_value1, '000412345');
  assert.ok(!('account_routing_type2' in b.beneficiary.bank_details));
  assert.throws(() => beneficiaryBody(claim({ bank: { ...claim().bank, transit_no: '1234' } }), '123456789', true), /not complete/);
  const live = 'Should be one of the following: [routing_number, biller_id] (field: beneficiary.bank_details.account_routing_type1)';
  const sent: string[] = [];
  const airwallex = (message: string, status: number) => async (body: Record<string, unknown>) => {
    const kind = String((body.beneficiary as { bank_details: Record<string, unknown> }).bank_details.account_routing_type1);
    sent.push(kind);
    if (kind === 'routing_number') return { id: 'ben1' };
    throw Object.assign(new Error(message), { status });
  };
  assert.equal(await createPayee(airwallex(live, 400), claim(), '123456789'), 'ben1');
  assert.deepEqual(sent, ['institution_number', 'routing_number']);
  await assert.rejects(createPayee(airwallex(live, 500), claim(), '123456789'), /routing_number/);
  await assert.rejects(createPayee(airwallex('This field is required (field: beneficiary.address.city)', 400), claim(), '123456789'), /address.city/);
  assert.equal(sent.length, 4, 'a lost answer and another refusal are not tried in the other form');
  // the wallet guard reads the CAD cash row, not a yield or credit row
  const cash = { currency: 'CAD', account_type: 'cash', available_amount: 1 };
  assert.equal(cadWallet([{ currency: 'CAD', account_type: 'yield', available_amount: 9 }, { currency: 'USD', account_type: 'cash', available_amount: 5 }, cash]), cash);
  assert.equal(cadWallet([{ currency: 'CAD', available_amount: 2 } as typeof cash])?.available_amount, 2);
});

test('transfer: the payout\'s own request id, dollars, CAD local', () => {
  assert.deepEqual(transferBody(claim(), 'ben1'), { request_id: 'cc_payout_abc', beneficiary_id: 'ben1', transfer_amount: '1234.56', transfer_currency: 'CAD', source_currency: 'CAD',
    transfer_method: 'LOCAL', reason: 'wages_salary', reference: 'CARMACARS PAYOUT ABC' });
  assert.throws(() => transferBody(claim({ amount_cents: 0 }), 'b'), /No amount/);
  assert.throws(() => transferBody(claim({ amount_cents: 10.5 }), 'b'), /No amount/);
});

test('a refusal is final only when the request itself is wrong', () => {
  assert.equal(refusalIsFinal({ status: 400, code: 'validation_failed' }), true);
  assert.equal(refusalIsFinal({ status: 400, code: 'request_id_duplicate' }), false, 'a duplicate is looked up, never failed');
  assert.equal(refusalIsFinal({ status: 400, code: 'duplicate_request' }), false, 'REQ-1446: a refund asked twice may exist');
  for (const s of [401, 403, 404, 409, 429, 500, 503, 0]) assert.equal(refusalIsFinal({ status: s }), false, String(s));
  assert.equal(refusalIsFinal(new Error('fetch failed')), false);
});

test('the fake Airwallex refuses a second transfer with the same request id', async () => {
  const f = fakePayoutsApi();
  const ben = await f.createBeneficiary({ beneficiary: { bank_details: { account_number: '123456789' } } });
  const t = await f.createTransfer({ request_id: 'r1', beneficiary_id: ben.id, transfer_amount: '10.00', reference: 'x' });
  await assert.rejects(f.createTransfer({ request_id: 'r1', beneficiary_id: ben.id, transfer_amount: '10.00', reference: 'x' }), /request_id_duplicate/);
  assert.equal((await f.transferByRequest('r1'))?.id, t.id);
  assert.equal((await f.transfer(t.id)).status, 'PAID');
  assert.equal(f.transfers.size, 1);
});

test('the payouts client: paths, bearer, the request id lookup', async () => {
  const calls: Array<{ url: string; method: string; body?: string; auth?: string; version?: string }> = [];
  const fetchFake = (async (url: string, init: RequestInit) => {
    calls.push({ url, method: String(init.method), body: init.body as string | undefined, auth: (init.headers as Record<string, string>).authorization, version: (init.headers as Record<string, string>)['x-api-version'] });
    if (url.endsWith('/authentication/login')) return new Response(JSON.stringify({ token: 'tok', expires_at: new Date(Date.now() + 1800_000).toISOString() }), { status: 201 });
    if (url.endsWith('/beneficiaries/create')) return new Response(JSON.stringify({ id: 'ben9' }), { status: 201 });
    if (url.endsWith('/transfers/create')) return new Response(JSON.stringify({ id: 'tr9', request_id: 'r9', status: 'PROCESSING' }), { status: 201 });
    if (url.includes('/transfers?')) return new Response(JSON.stringify({ items: [{ id: 'tr9', request_id: 'r9', status: 'PAID' }] }), { status: 200 });
    return new Response(JSON.stringify({ id: 'tr9', status: 'PAID' }), { status: 200 });
  }) as unknown as typeof fetch;
  const a = airwallexPayoutsApi({ clientId: 'c', apiKey: 'k', env: 'demo' }, fetchFake);
  assert.equal((await a.createBeneficiary({ transfer_methods: ['LOCAL'] })).id, 'ben9');
  assert.equal((await a.createTransfer({ request_id: 'r9', transfer_method: 'LOCAL' })).status, 'PROCESSING');
  assert.equal((await a.transferByRequest('r9'))?.status, 'PAID');
  assert.equal((await a.transfer('tr9')).status, 'PAID');
  assert.ok(calls[0]!.url.startsWith('https://api.sandbox.airwallex.com/api/v1/authentication/login'));
  assert.deepEqual(calls.slice(1).map((c) => `${c.method} ${c.url.replace('https://api.sandbox.airwallex.com', '')}`),
    ['POST /api/v1/beneficiaries/create', 'POST /api/v1/transfers/create', 'GET /api/v1/transfers?request_id=r9', 'GET /api/v1/transfers/tr9']);
  assert.ok(calls.slice(1).every((c) => c.auth === 'Bearer tok'), 'one sign-in, reused');
  // REQ-1284: each request names the version it is written for, so its documented field names are the ones Airwallex reads
  assert.ok(calls.slice(1).every((c) => c.version === PAYOUTS_API_VERSION));
  assert.deepEqual(JSON.parse(calls[1]!.body!), { transfer_methods: ['LOCAL'] });
  assert.deepEqual(JSON.parse(calls[2]!.body!), { request_id: 'r9', transfer_method: 'LOCAL' });
});

// REQ-1446: what Airwallex is sent for a checklist e-Transfer.
const c: AutoClaim = { ok: true, send_id: 's', kind: 'deposit', rail: 'interac', booking_id: 'b', booking_number: 'CC-1', amount_cents: 30576, request_id: 'cc_mauto_x', destination: 'a@b.ca', name: 'Pat Doe Smith', answer: 'CC11234', address: {}, server_actions: [] };

test('REQ-1446: the transfer is the exact amount under the claim\'s own request id', () => {
  const t = interacTransfer(c, 'ben');
  assert.equal(t.transfer_amount, '305.76');
  assert.equal(t.request_id, 'cc_mauto_x');
  assert.throws(() => interacTransfer({ ...c, amount_cents: 0 }, 'ben'));
});

test('REQ-1446: no e-Transfer without an email and a security answer', () => {
  assert.ok(interacBeneficiary(c));
  assert.throws(() => interacBeneficiary({ ...c, destination: 'none' }));
  assert.throws(() => interacBeneficiary({ ...c, answer: 'a b' }));
});

test('REQ-1446: only PAID counts as arrived', () => {
  assert.equal(outcomeOfTransfer('PAID'), 'done');
  assert.equal(outcomeOfTransfer('SENT'), 'sent');
  assert.equal(outcomeOfTransfer('FAILED'), 'failed');
});

test('REQ-1554: a 407 bill goes to biller 990006 for our account, in dollars, with the claim\'s own request id', () => {
  const b = billBeneficiary('200000000000') as { beneficiary: { bank_details: Record<string, unknown> } };
  assert.deepEqual(b.beneficiary.bank_details, { account_currency: 'CAD', account_name: '407 ETR', account_number: '200000000000', bank_country_code: 'CA',
    local_clearing_system: 'BILL_PAYMENT', account_routing_type1: 'biller_id', account_routing_value1: '990006' });
  assert.throws(() => billBeneficiary('2000-1'), /not complete/);
  const c = { ok: true as const, send_id: 's', request_id: 'cc_bill_1', amount_cents: 8163, beneficiary_id: 'ben1' };
  const t = billTransfer(c);
  assert.deepEqual([t.request_id, t.beneficiary_id, t.transfer_amount, t.source_currency, t.transfer_currency], ['cc_bill_1', 'ben1', '81.63', 'CAD', 'CAD']);
  for (const bad of [0, -5, 1.5]) assert.throws(() => billTransfer({ ...c, amount_cents: bad }), /No amount/);
});

test('REQ-1552: a cheque names the city, our address and the violation number; only a live, mailed one counts', () => {
  const from = chequeFrom({ name: 'Test Inc.', address: '1 Test Street, Unit D, Toronto, ON M1M1M1, Canada' })!;
  assert.deepEqual(from, { companyName: 'Test Inc.', addressLine1: '1 Test Street', addressLine2: 'Unit D', city: 'Toronto', provinceOrState: 'ON', postalOrZip: 'M1M 1M1', countryCode: 'CA' });
  for (const address of [null, '1 Test Street, Toronto', 'Toronto, ON M1M 1M1']) assert.equal(chequeFrom({ name: 'Test Inc.', address }), null);
  const c = { ok: true as const, send_id: 's1', amount_cents: 9039, bank_id: 'bank_1', notice: 'PQ123456', to: { name: 'City', line1: 'Box 1', line2: null, city: 'Toronto', postal: 'M5W 5W5' } };
  const b = chequeBody(c, from) as Record<string, unknown>;
  assert.deepEqual([b.amount, b.currencyCode, b.memo, b.bankAccount, b.metadata], [9039, 'CAD', 'Violation PQ123456', 'bank_1', { send: 's1' }]);
  for (const bad of [0, 1.5, 50_001]) assert.throws(() => chequeBody({ ...c, amount_cents: bad }, from), /No amount/);
  assert.deepEqual(['ready', 'printing', 'processed_for_delivery', 'completed', 'cancelled'].map((status) => outcomeOfCheque({ live: true, status }).status), ['sent', 'sent', 'mailed', 'mailed', 'failed']);
  assert.equal(outcomeOfCheque({ live: false, status: 'completed' }).status, 'failed');
  const ca = { id: 'b', live: true, bankCountryCode: 'CA' };
  assert.equal(chequeBank([ca, { ...ca, bankCountryCode: 'US' }]), ca);
  for (const bad of [[], [ca, ca], [{ ...ca, live: false }]]) assert.equal(typeof chequeBank(bad), 'string');
});

test('REQ-1552: a cheque whose answer was lost is found in the whole list; "none" is said only when every one was seen', async () => {
  const list = Array.from({ length: 130 }, (_, i) => ({ id: `c${i}`, live: true, status: 'ready', description: `Ticket X (s${i})` }));
  const asked: string[] = [];
  const site = (total: unknown) => postGridApi('k', (async (u: string) => { asked.push(u); const skip = Number(new URL(u).searchParams.get('skip')); return new Response(JSON.stringify({ data: list.slice(skip, skip + 100), totalCount: total })); }) as unknown as typeof fetch);
  assert.equal((await site(130).chequeBySend('s129'))?.id, 'c129');
  assert.equal(asked.length, 2);
  assert.equal(await site(130).chequeBySend('nobody'), null);
  await assert.rejects(() => site(undefined).chequeBySend('nobody'), /how many/);
  const no = postGridApi('k', (async () => new Response('{"error": {"message": "bad memo"}}', { status: 422 })) as unknown as typeof fetch);
  await assert.rejects(() => no.createCheque({}, 's1'), (e: { status?: number; message: string }) => e.status === 422 && e.message === 'bad memo');
});

test('REQ-1552: a cheque is asked for once: a lost answer is looked up, a refusal goes to a person, nothing is asked twice', async () => {
  const from = { name: 'Test Inc.', address: '1 Test Street, Toronto, ON M1M 1M1' };
  const claim = { ok: true, send_id: 's1', amount_cents: 5000, bank_id: 'b', notice: 'PQ123456', to: { name: 'City', line1: 'Box 1', line2: null, city: 'Toronto', postal: 'M5W 5W5' } };
  const run = async (o: { send?: boolean; open?: unknown[]; claim?: unknown; make?: () => Promise<unknown>; find?: () => Promise<unknown> }) => {
    const told: unknown[] = []; let made = 0; let sent = false;
    const call = async (fn: string, a: Record<string, unknown>) => {
      if (fn === 'server_city_pay_due') return { send: o.send && !sent ? 't1' : null, from, open: o.open ?? [] };
      if (fn === 'server_city_pay_claim') { sent = true; return o.claim ?? claim; }
      if (fn === 'server_city_pay_result') { const p = a.p as Record<string, unknown>; told.push([a.p_send, p.status, p.cheque_id ?? null]); }
      return null;
    };
    const mail = { banks: async () => [], createCheque: async () => { made++; return o.make!(); }, cheque: async () => o.find!(), chequeBySend: async () => o.find!() };
    const out = await runCheques(call, mail as never);
    return { told, made, out };
  };
  const ok = { id: 'c1', live: true, status: 'ready', number: 7 };
  assert.deepEqual((await run({ send: true, make: async () => ok })).told, [['s1', 'sent', 'c1']]);
  const lost = await run({ send: true, make: async () => { throw new Error('timeout'); } });
  assert.deepEqual([lost.told, lost.made, lost.out.held], [[], 1, 'timeout'], 'not answered: it stays claimed');
  for (const status of [401, 409, 429, 500]) assert.deepEqual((await run({ send: true, make: async () => { throw Object.assign(new Error('x'), { status }); } })).told, [], String(status));
  assert.deepEqual((await run({ send: true, make: async () => { throw Object.assign(new Error('bad'), { status: 422 }); } })).told, [['s1', 'failed', null]]);
  const open = (stale: boolean) => [{ send_id: 's1', cheque_id: null, stale }];
  assert.deepEqual((await run({ open: open(true), find: async () => ({ ...ok, status: 'completed' }) })).told, [['s1', 'mailed', 'c1']]);
  assert.deepEqual((await run({ open: open(false), find: async () => null })).told, []);
  assert.deepEqual((await run({ open: open(true), find: async () => null })).told, [['s1', 'failed', null]]);
  assert.deepEqual((await run({ open: open(true), find: async () => { throw new Error('down'); } })).told, [], 'no answer is never "no cheque"');
  const refused = await run({ send: true, claim: { ok: false, reason: 'over the limit' } });
  assert.deepEqual([refused.made, refused.out.held], [0, 'over the limit']);
});
