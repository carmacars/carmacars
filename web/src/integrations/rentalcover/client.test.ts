import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyPolicy, parseQuote, policyStatus, purchase, purchaseBody, quoteBody, requestQuote, toCents, type FetchLike } from './client.ts';

const q = { fromDate: '2027-03-01 10:00:00', toDate: '2027-03-04 10:00:00', customerAge: 34, firstName: 'Pat', lastName: 'Example', email: 'pat@example.test' };

test('the quote body names the fields as the docs do, Canada by default', () => {
  assert.deepEqual(quoteBody(q), { FromDate: '2027-03-01 10:00:00', ToDate: '2027-03-04 10:00:00', CustomerAge: 34, DestinationCountry: 'CA', Country: 'CA', FirstName: 'Pat', LastName: 'Example', Email: 'pat@example.test' });
  assert.throws(() => quoteBody({ ...q, fromDate: '2027-03-01' }), /YYYY-MM-DD HH:MM:SS/);
  assert.throws(() => quoteBody({ ...q, customerAge: 0 }), /age/);
});

test('amounts in dollars become cents; the answer needs Reference and TotalAmount', () => {
  assert.equal(toCents(43.21), 4321);
  assert.equal(toCents('43.2'), 4320);
  assert.equal(toCents('n/a'), null);
  assert.deepEqual(parseQuote({ Reference: 'AB23-456C-INS', TotalAmount: 43.21, Policy: { Code: 'EXAMPLE' }, Currency: 'CAD' }),
    { ok: true, reference: 'AB23-456C-INS', totalCents: 4321, currency: 'CAD', policyCode: 'EXAMPLE', raw: { Reference: 'AB23-456C-INS', TotalAmount: 43.21, Policy: { Code: 'EXAMPLE' }, Currency: 'CAD' } });
  assert.equal(parseQuote({ TotalAmount: 10 }).ok, false);
  assert.equal(parseQuote(null).ok, false);
});

test('the request: POST to /insurances/quote with the key in X_API_KEY; failures never throw', async () => {
  const seen: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  const ok: FetchLike = async (url, init) => { seen.push({ url, headers: init.headers, body: init.body! }); return { ok: true, status: 200, text: async () => JSON.stringify({ Reference: 'R-1', TotalAmount: '12.50' }) }; };
  const r = await requestQuote('https://api-staging.rentalcover.com/', 'test-key', q, ok);
  assert.deepEqual(r.ok && [r.reference, r.totalCents], ['R-1', 1250]);
  assert.equal(seen[0]!.url, 'https://api-staging.rentalcover.com/insurances/quote');
  assert.equal(seen[0]!.headers.X_API_KEY, 'test-key');
  assert.equal(JSON.parse(seen[0]!.body).CustomerAge, 34);
  const refused: FetchLike = async () => ({ ok: false, status: 401, text: async () => 'Unauthorized' });
  assert.deepEqual(await requestQuote('https://x.example.test', 'k', q, refused), { ok: false, status: 401, error: 'HTTP 401' });
  const down: FetchLike = async () => { throw new TypeError('fetch failed'); };
  assert.deepEqual(await requestQuote('https://x.example.test', 'k', q, down), { ok: false, error: 'RentalCover could not be reached' });
  const notJson: FetchLike = async () => ({ ok: true, status: 200, text: async () => '<html>' });
  assert.equal((await requestQuote('https://x.example.test', 'k', q, notJson)).ok, false);
});

const p = { ...q, otherAges: [30], currency: 'CAD', reference: 'R-1', policyCode: 'EXAMPLE', partnerReference: 'CC-1', address1: '1 Example St', city: 'Exampleton', postalCode: 'A1A 1A1' };
const answer = (status: number, body: unknown): FetchLike => async () => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });

test('the purchase: we collect the money, no card field is ever sent', () => {
  const b = purchaseBody(p);
  assert.deepEqual([b.AgentReference, b.PolicyCode, b.PartnerCollectingPayment, b.PartnerReference], ['R-1', 'EXAMPLE', true, 'CC-1']);
  assert.deepEqual(Object.keys(b).filter((k) => /card|^CustomerAge$|OtherDriveAge|Currency/i.test(k)), []);
  assert.equal(quoteBody(p).OtherDriveAge1, 30);
});

test('a purchase or look-up: confirmed, pending, refused (nothing bought) and unsure (never sent again)', async () => {
  const b = 'https://api.example.test';
  assert.deepEqual(await purchase(b, 'k', p, answer(200, { Reference: 'R-1', Status: 'PendingConfirm' })), { ok: true, status: 'pending', reference: 'R-1', policyNumber: null });
  assert.deepEqual(await policyStatus(b, 'k', 'R-1', answer(200, { Reference: 'R-1', Status: 'Confirmed', SupplierReference: 'POL-9' })), { ok: true, status: 'bought', reference: 'R-1', policyNumber: 'POL-9' });
  assert.deepEqual(await purchase(b, 'k', p, answer(400, {})), { ok: false, unsure: false, error: 'HTTP 400' });
  const unsure = async (f: FetchLike) => { const r = await purchase(b, 'k', p, f); return !r.ok && r.unsure; };
  assert.equal(await unsure(answer(500, {})), true);
  assert.equal(await unsure(async () => { throw new TypeError('down'); }), true);
  assert.equal(await unsure(answer(200, { Reference: 'R-1', Status: 'Received' })), true);
});

test('REQ-1451: nothing is sent when the database refuses, the quote has no code or it is not in Canadian dollars', async () => {
  const b = 'https://api.example.test';
  const run = async (quote: Record<string, unknown>, why: string | null) => {
    const sent: string[] = [];
    const f: FetchLike = async (url) => { sent.push(url.replace(b, '')); return { ok: true, status: 200, text: async () => JSON.stringify(url.endsWith('quote') ? quote : { Reference: 'R-1', Status: 'Confirmed' }) }; };
    const r = await buyPolicy(b, 'k', q, p, async () => why, f);
    return [sent.includes('/insurances/purchase'), r.result.ok];
  };
  const good = { Reference: 'R-1', TotalAmount: 10, Currency: 'CAD', Policy: { Code: 'X' } };
  assert.deepEqual(await run(good, null), [true, true]);
  assert.deepEqual(await run(good, 'automatic buying is switched off'), [false, false]);
  assert.deepEqual(await run({ ...good, Currency: 'AUD' }, null), [false, false]);
  assert.deepEqual(await run({ ...good, Policy: {} }, null), [false, false]);
});
