import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payload, paymentWhy } from './payment-in.ts';
import { cash, day, dollars } from './owner-money.ts';
import { expenseHow } from './expense-in.ts';
import { feeRow, setLineDays } from './invoice-days.ts';
import { newMemo, totalSendable, totalState } from '../../../../web/src/features/sales/taxIncluded.ts';

// The amounts and dates an owner reads on a statement or an invoice match the website's.
test('money is written with cents and a minus sign, as the site writes it', () => {
  assert.equal(cash(123456), '$1,234.56');
  assert.equal(cash(-500), '−$5.00');
  assert.equal(cash(0), '$0.00');
  assert.equal(dollars(2500), '$25');
  assert.equal(dollars(2550), '$25.50');
});
test('a statement date is the calendar day, whatever the phone time zone', () => {
  assert.equal(day('2026-11-20'), 'Fri, Nov 20, 2026');
  assert.equal(day('2026-11-01T04:00:00Z'), 'Sun, Nov 1, 2026');
  assert.equal(day(null), '');
});

test('REQ-1131: a payment received is split across bookings and never for more than came in', () => {
  const f = { amount: '$1,200.50', received_on: '2026-12-01', method: 'e_transfer', reference: ' A1 ', payer: '', received_by: 'u1', note: '' };
  const part = (booking: string, amount = '') => ({ booking, covers: 'both', amount });
  assert.deepEqual(payload(f, [part(' cc-10001 ')], false).parts, [{ booking: 'CC-10001', covers: 'both', amount_cents: 120050 }]);
  assert.deepEqual(payload(f, [part('')], false).parts, []);
  assert.equal(paymentWhy(f, [part('')]), null);
  assert.equal(paymentWhy(f, [part('CC-1', '1000'), part('CC-2')]), 'Enter the amount for each booking');
  assert.equal(paymentWhy(f, [part('CC-1', '1000'), part('CC-2', '200.51')]), 'The bookings add up to more than the payment');
  assert.equal(paymentWhy(f, [part('CC-1', '1000'), part('CC-2', '200.50')]), null);
  assert.ok(paymentWhy({ ...f, amount: 'x' }, [part('CC-1')]) && paymentWhy({ ...f, method: 'card' }, [part('CC-1')]));
});

test('REQ-1131: an expense is paid back only when own money was used and it was asked for', () => {
  const f = { payer: 'company' as const, paid: 'own' as const, reimburse: 'yes', spent_by: '', booking: ' CC-10001 ', claim: '' };
  assert.deepEqual(expenseHow(f), { paid_how: 'own', reimburse: true, spent_by: null, booking_number: 'CC-10001', company_claim_id: null });
  assert.equal(expenseHow({ ...f, reimburse: 'no' }).reimburse, false);
  assert.equal(expenseHow({ ...f, paid: 'cash' }).reimburse, false);
  assert.equal(expenseHow({ ...f, payer: 'owner', paid: 'cash' }).paid_how, 'company_card');
});

test('REQ-1131: the days of an insurer invoice change every line a day, and no other line', () => {
  const row = (quantity: string, rate: string, amount: string) => ({ description: 'x', quantity, rate, amount, taxable: true });
  const rows = [row('10', '55.50', '555.00'), row('1', '40.00', '40.00'), row('10', '', '70.00')];
  assert.deepEqual(setLineDays(rows, '10', '12').map((r) => [r.quantity, r.amount]), [['12', '666.00'], ['1', '40.00'], ['12', '70.00']]);
  assert.deepEqual(setLineDays(rows, '10', ''), rows);
  assert.deepEqual([feeRow({ label: 'A', per_day: true }, '12').quantity, feeRow({ label: 'B', per_day: false }, '12').quantity], ['12', '']);
});

test('REQ-1131: a typed rental total is sent only once the price adds up to it', () => {
  const at = (rent: number, hst: number) => ({ total: rent + hst + 5650, hst: hst + 650, lines: [{ charge_type: 'rental_charge', amount_cents: rent, hst_cents: hst }, { charge_type: 'delivery', amount_cents: 5000, hst_cents: 650 }] });
  const memo = newMemo();
  const step = totalState(28250, 'after', 1300, at(10000, 1300), memo);
  assert.deepEqual(step, { kind: 'step', w: 22600 });
  assert.equal(totalSendable(step), false);
  assert.equal(totalSendable(totalState(28250, 'after', 1300, at(20000, 2600), memo)), true);
  assert.deepEqual(totalState(25000, 'before', 1300, at(10000, 1300), newMemo()), { kind: 'step', w: 22600 });
  const low = totalState(5000, 'after', 1300, at(10000, 1300), newMemo());
  assert.ok(low.kind === 'impossible' && !totalSendable(low) && !totalSendable(null));
});
