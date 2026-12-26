// The renter portal's trip model (redesign of October 24, 2026): the clock, the short times, the map link and the money
// by part, all from what the loaders read.
//   node --test --experimental-strip-types src/features/portal/trip-model.test.ts   (npm run test:unit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapLink, moneyParts, shortWhen, tripClock, type MoneyInput } from './trip-model.ts';
import { span } from '../../components/portal-ui/time.ts';
import { askNow, chargePaid, depositPriceNote, depositView, hereNow, onPlan, openChargesNote, planRows, refundWords, type AfterTrip } from './after-trip.ts';
import { stillNeededOf } from './still-needed.ts';
import { signPayOf, signPayOpen, type SignPayStep } from './sign-pay.ts';
import { creditWords, homeOweRows, oweRows } from './owed.ts';
import { billTo } from '../partner-invoices/model.ts';
import { priceChangeWords } from '../money/price-change.ts';

const NOW = Date.parse('2026-10-24T16:00:00Z'); // Saturday, noon in Toronto

test('span: days and hours, hours and minutes, minutes', () => {
  assert.equal(span((2 * 24 + 4) * 3600e3), '2 days 4 h');
  assert.equal(span(26 * 3600e3), '1 day 2 h');
  assert.equal(span(5 * 3600e3 + 20 * 60e3), '5 h 20 min');
  assert.equal(span(12 * 60e3), '12 min');
  assert.equal(span(-90 * 60e3), '1 h 30 min');
});

test('shortWhen: the weekday and time in Toronto; the date when far or past', () => {
  assert.equal(shortWhen('2026-10-25T23:00:00Z', NOW), 'Sun 7 PM');
  assert.equal(shortWhen('2026-10-25T23:30:00Z', NOW), 'Sun 7:30 PM');
  assert.match(shortWhen('2026-11-20T15:00:00Z', NOW), /^Fri, Nov 20, 10 AM$/);
});

test('tripClock: pickup ahead, return on rent, late return', () => {
  const pick = tripClock({ status: 'confirmed', pickup_at: '2026-10-26T20:00:00Z', return_at: '2026-10-30T20:00:00Z' }, NOW);
  assert.equal(pick?.initial, 'Pickup in 2 days 4 h');
  const ret = tripClock({ status: 'on_rent', pickup_at: '2026-10-20T20:00:00Z', return_at: '2026-10-25T23:00:00Z', handed_over_at: '2026-10-20T20:00:00Z' }, NOW);
  assert.equal(ret?.label, 'Return by Sun 7 PM');
  assert.equal(ret?.initial, 'Return in 1 day 7 h');
  const late = tripClock({ status: 'on_rent', pickup_at: '2026-10-20T20:00:00Z', return_at: '2026-10-24T14:00:00Z' }, NOW);
  assert.equal(late?.late, true);
  assert.equal(late?.initial, 'Return was due 2 h ago');
  assert.equal(tripClock({ status: 'closed', pickup_at: '2026-10-01T20:00:00Z', return_at: '2026-10-03T20:00:00Z' }, NOW), null);
});

test('mapLink: a search link for a place in words, none for nothing', () => {
  assert.equal(mapLink('Pearson Airport, Terminal 1'), 'https://www.google.com/maps/search/?api=1&query=Pearson%20Airport%2C%20Terminal%201');
  assert.equal(mapLink(null), null);
  assert.equal(mapLink('  '), null);
});

const base: MoneyInput = { status: 'confirmed', renter_due_at_booking_cents: 79100, deposit_cents: 50000, signed: true, payments: [], refunds: [], extensions: [], addons: [], changes: [] };
const pay = (purpose: string, cents: number, status = 'succeeded', kind = 'charge') => ({ purpose, kind, status, amount_cents: cents, card_last4: '4242', processed_at: null, created_at: '2026-10-01T00:00:00Z' });

test('money: paid by part, the deposit held apart, refunds', () => {
  const m = moneyParts({ ...base, payments: [pay('booking_total', 79100), pay('addon', 565), pay('deposit', 50000, 'authorized', 'hold'), pay('extension', 1000, 'failed')],
    refunds: [{ id: 'r', amount_cents: 300, status: 'paid', created_at: '2026-10-02T00:00:00Z' }] });
  assert.equal(m.paidCents, 79665);
  assert.equal(m.owingCents, 0);
  assert.deepEqual(m.parts.map((p) => `${p.label}:${p.state}:${p.cents}`), ['Rental:paid:79100', 'Add-ons:paid:565', 'Deposit:held:50000', 'Refunded to you:refunded:300']);
});

test('money: what is open, each with where to pay it', () => {
  const m = moneyParts({ ...base, status: 'on_rent', link_due: true, signed: true,
    extensions: [{ id: 'e1', status: 'approved', total_cents: 12000, paid_at: null, new_return_at: '2026-10-30T20:00:00Z' }],
    addons: [{ after_booking: true, paid: false, status: 'confirmed', amount_cents: 500, hst_cents: 65 }, { after_booking: true, paid: false, status: 'pending', amount_cents: 9000, hst_cents: 0 }],
    changes: [{ status: 'approved', total_difference_cents: 4000 }] });
  assert.deepEqual(m.parts.filter((p) => p.state === 'owing').map((p) => `${p.label}:${p.cents}:${p.sub}`), ['Rental:79100:checkout', 'Extension:12000:extend', 'Add-ons:565:addons/pay', 'Date change:4000:change']);
  assert.equal(m.owingCents, 79100 + 12000 + 565 + 4000);
  // the car is back: the extension it never used is not owed (REQ-1438)
  assert.equal(moneyParts({ ...base, status: 'returned', extensions: [{ id: 'e1', status: 'approved', total_cents: 12000, paid_at: null, new_return_at: '2026-10-30T20:00:00Z' }] }).owingCents, 0);
  const unsigned = moneyParts({ ...base, status: 'pending_payment', signed: false });
  assert.equal(unsigned.parts[0]?.sub, 'checkout');
  assert.equal(unsigned.parts[0]?.cta, 'Sign and pay');
  const offer = moneyParts({ ...base, status: 'offered' });
  assert.deepEqual(offer.parts.map((p) => p.state), ['info']);
  assert.equal(offer.owingCents, 0);
});

test('REQ-1314 money: a deposit given back or on its way is never shown as held', () => {
  const held = pay('deposit', 50000, 'authorized', 'hold');
  const part = (payments: MoneyInput['payments'], status: MoneyInput['status'] = 'closed') => moneyParts({ ...base, status, payments }).parts.find((p) => p.key === 'deposit');
  assert.equal(part([held, pay('deposit', 50000, 'succeeded', 'release')])?.state, 'refunded');
  assert.equal(part([held, pay('deposit', 30000, 'succeeded', 'release')])?.cents, 30000);
  assert.equal(part([held, pay('deposit', 50000, 'pending', 'release')])?.note, 'on its way back to you');
  assert.equal(part([held], 'returned')?.note, 'refundable, being checked');
});

const taken: NonNullable<AfterTrip['deposit']['taken']> = { status: 'held', amount_cents: 50000, method: 'card_hold', paid_method: null, card: 'Visa ending 4242', kept_cents: 0, released_cents: 0, released_at: null,
  held_back_cents: 0, held_back_until: null, sending: false, lapsed: false, due_on: '2026-10-30' };
const dep = (o: Partial<typeof taken> | null, d: Partial<AfterTrip['deposit']> = {}): AfterTrip['deposit'] => ({ required_cents: 50000, waived: false, pay_method: 'card', days: 7, car_checked: true, tolls_checked: false, taken: o && { ...taken, ...o }, ...d });

test('REQ-1314 deposit: where it is, in every state', () => {
  const state = (d: AfterTrip['deposit'], status: string) => depositView(d, status, NOW)?.state ?? null;
  assert.equal(state(dep(null), 'confirmed'), 'to_come');
  assert.equal(state(dep(null, { waived: true }), 'confirmed'), 'waived');
  assert.equal(state(dep(null), 'returned'), null);
  assert.equal(state(dep({}), 'on_rent'), 'held');
  assert.equal(state(dep({}), 'returned'), 'checking');
  assert.equal(state(dep({ due_on: '2026-10-20' }), 'returned'), 'late');
  assert.equal(state(dep({ sending: true }), 'closed'), 'sending');
  assert.equal(state(dep({ released_cents: 50000 }), 'closed'), 'returned');
  assert.equal(state(dep({ kept_cents: 50000 }), 'closed'), 'kept');
  assert.equal(state(dep({ kept_cents: 10000, released_cents: 30000, held_back_cents: 10000 }), 'closed'), 'held_back');
  const v = depositView(dep({}), 'returned', NOW)!;
  assert.equal(v.title, '$500.00 back by Fri, Oct 30');
  assert.deepEqual(v.steps.map((s) => s.done), [true, true, false, false]);
});

test('REQ-1314 deposit: an e-Transfer deposit is never called a card hold, and asks where to send it', () => {
  const v = depositView(dep({ method: 'offline', paid_method: 'e_transfer', card: null }), 'returned', NOW)!;
  assert.match(v.text, /by e-Transfer/);
  assert.equal(v.askEmail, true);
  assert.doesNotMatch(`${v.text} ${depositPriceNote(depositView(dep({ method: 'offline', paid_method: 'e_transfer', card: null }), 'confirmed', NOW))}`, /card|hold on/);
});

test('REQ-1314 charges, refunds, plan and "I am here"', () => {
  const c = { id: 'c', type: 'toll_amount', label: 'Toll', cents: 2000, on: '2026-10-20T12:00:00Z', from_deposit_cents: 0, paid: false };
  assert.equal(chargePaid(c), 'Open');
  assert.equal(chargePaid({ ...c, from_deposit_cents: 2000 }), 'Paid from your deposit');
  assert.equal(chargePaid({ ...c, from_deposit_cents: 500 }), '$5.00 from your deposit, $15.00 open');
  assert.equal(refundWords({ id: 'r', cents: 1, status: 'approved', due_by: '2026-10-30', paid_at: null, method: 'e_transfer' }), 'On its way by e-Transfer, by Fri, Oct 30');
  const row = (seq: number, due_at: string, paid: boolean) => ({ seq, due_at, cents: 100, paid });
  assert.deepEqual(planRows({ every: 'monthly', paid_cents: 100, open_cents: 300, due_cents: 100,
    rows: [row(1, '2026-08-20T12:00:00Z', true), row(2, '2026-09-20T12:00:00Z', false), row(3, '2026-11-20T12:00:00Z', false), row(4, '2026-12-20T12:00:00Z', false)] }, NOW).map((r) => r.state), ['paid', 'late', 'next', 'later']);
  const at = (h: number) => new Date(NOW + h * 3600e3).toISOString();
  assert.equal(hereNow({ status: 'confirmed', pickup_at: at(1), return_at: at(72) }, NOW), 'pickup');
  assert.equal(hereNow({ status: 'confirmed', pickup_at: at(5), return_at: at(72) }, NOW), null);
  assert.equal(hereNow({ status: 'on_rent', pickup_at: at(-72), return_at: at(-1) }, NOW), 'return');
});

test('REQ-1314 deposit: part given back is not finished, and one not taken on a trip underway is not promised for the pickup', () => {
  const part = depositView(dep({ released_cents: 20000, due_on: '2026-10-30' }), 'returned', NOW)!;
  assert.equal(part.state, 'checking');
  assert.match(part.title, /^\$300\.00 back by/);
  assert.match(part.notes[0]!, /^\$200\.00 was sent back/);
  assert.equal(depositView(dep({ released_cents: 40000, kept_cents: 10000 }), 'closed', NOW)?.state, 'returned');
  const out = depositView(dep(null), 'on_rent', NOW)!;
  assert.equal(out.tile, 'not taken yet');
  assert.doesNotMatch(`${out.title} ${out.text} ${depositPriceNote(out)}`, /day of pickup/);
});

test('REQ-1314 refunds and charges: only what is true is said', () => {
  const r = { id: 'r', cents: 1, due_by: '2026-10-30', paid_at: null, method: 'card' };
  assert.equal(refundWords({ ...r, status: 'failed' }), 'Delayed: the refund to your card did not go through and we are fixing it');
  assert.equal(refundWords({ ...r, status: 'pending_approval' }), 'Being approved, due by Fri, Oct 30');
  assert.match(openChargesNote(depositView(dep({}), 'returned', NOW)), /deposit first/);
  for (const v of [null, depositView(dep({ released_cents: 50000 }), 'closed', NOW), depositView(dep(null), 'on_rent', NOW)]) assert.doesNotMatch(openChargesNote(v), /deposit/);
});

test('REQ-1314 payment plan: a payment link rental asks once, for the part due', () => {
  const plan: AfterTrip['plan'] = { every: 'monthly', paid_cents: 0, open_cents: 79100, due_cents: 20000, rows: [] };
  assert.equal(askNow(79100, plan), 20000);
  assert.equal(askNow(15000, plan), 15000);
  assert.equal(askNow(79100, null), 79100);
  const b = { link_due: true, sign_pay: { step: 'pay' as SignPayStep, signed: true, pay_after: true, due_cents: 79100 } };
  const p = onPlan(b, plan);
  assert.deepEqual([p.link_due, p.sign_pay.step, p.sign_pay.due_cents], [false, 'none', 0]);
  assert.equal(moneyParts({ ...base, status: 'on_rent', link_due: p.link_due }).owingCents, 0);
  assert.equal(onPlan({ ...b, sign_pay: { ...b.sign_pay, step: 'sign' } }, plan).sign_pay.step, 'sign');
  // so Sign and pay has nothing left once signed, and a second trip's card shows no whole price
  assert.equal(signPayOpen(signPayOf(p)), false);
  assert.equal(signPayOpen(signPayOf(b)), true);
  // the to-do list never says that payment is done, and on a plan it has no payment of its own
  const list = { ...b, status: 'on_rent', still_needed: { items: ['agreement', 'payment'].map((key) => ({ key, label: key, status: 'done' as const, reason: null, action: null })) } };
  assert.deepEqual(stillNeededOf(list)?.items.map((i) => [i.key, i.status, i.action?.path]), [['agreement', 'done', undefined], ['payment', 'missing', 'checkout']]);
  assert.deepEqual(stillNeededOf(onPlan(list, plan))?.items.map((i) => i.key), ['agreement']);
  assert.equal(onPlan(b, null), b);
});

const inv = { invoice_number: 'INV-000001', booking_number: 'CC-1', balance_cents: 11300, due_on: '2026-12-31', overdue: false, what: 'Late cancellation', path: '/pay/invoice/abc' };
test('REQ-1346: everything owed has a way to pay it, and nothing owed shows nothing', () => {
  const rows = oweRows({ balance_cents: 0, later_cents: 5650, invoices: [inv] });
  assert.deepEqual(rows.map((r) => [r.key, r.href, r.pay]), [['later', null, 'Pay $56.50'], ['INV-000001', '/pay/invoice/abc', 'Pay $113.00']]);
  assert.deepEqual(homeOweRows({ trips: [{ booking_number: 'CC-1', cents: 5650 }], invoices: [inv] }).map((r) => r.href), ['/account/bookings/CC-1#pt-owed', '/pay/invoice/abc']);
  assert.deepEqual([oweRows(null), homeOweRows(null), creditWords(0)], [[], [], null]);
});
test('REQ-1335: staff read the balance or the credit of a changed fee', () => {
  const r = { total_before_cents: 10000, total_cents: 5000, open_cents: 0 };
  assert.match(priceChangeWords({ ...r, credit_cents: 5000, told: true }), /credit of \$50\.00 waits in Finance.*emailed/);
  assert.match(priceChangeWords({ ...r, open_cents: 700 }), /\$7\.00 to collect/);
});
test('REQ-1346: an invoice for another name leaves the renter\'s email and phone out', () => {
  const renter = { to_name: 'Sam Doe', to_email: 's@example.test', to_phone: '1' };
  const other = billTo({ ...renter }, renter, 'Some Insurer');
  assert.deepEqual([other.to_email, other.to_phone], ['', '']);
  assert.equal(billTo(other, renter, 'sam doe').to_email, 's@example.test');
  assert.equal(billTo({ ...other, to_email: 'c@example.test' }, renter, 'Insurer').to_email, 'c@example.test');
});
