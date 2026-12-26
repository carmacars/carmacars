// Hotfix 3650: card payments on or off, and paying by e-Transfer when they are off.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { amountFor, cardOn, cardPausedWhy, coversFor, etransferMessage, etransferParts, withTip } from './card-pay.ts';
import { BASELINE_SQL } from '../../lib/db/baseline-sql.ts';

const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const SQL = BASELINE_SQL;

test('cards are on unless the state says off; a state that could not be read keeps them', () => {
  assert.equal(cardOn({ on: true }), true);
  assert.equal(cardOn({ on: false }), false);
  assert.equal(cardOn(null), true);
  assert.equal(cardOn(undefined), true);
});

test('why cards are paused, in words', () => {
  assert.match(cardPausedWhy({ reason: 'setting' }), /Program settings/);
  assert.match(cardPausedWhy({ reason: 'processor' }), /processor/);
  assert.match(cardPausedWhy(null), /processor/);
});

test('what the renter sends by e-Transfer: the rental and the e-Transfer deposit; cash stays cash', () => {
  assert.deepEqual(etransferParts({ rental_cents: 50000, rental_cash: false, deposit_cents: 60000, deposit_method: 'e_transfer' }),
    { rental: 50000, deposit: 60000, total: 110000, cashRental: 0, cashDeposit: 0 });
  assert.deepEqual(etransferParts({ rental_cents: 50000, rental_cash: true, deposit_cents: 60000, deposit_method: 'cash' }),
    { rental: 0, deposit: 0, total: 0, cashRental: 50000, cashDeposit: 60000 });
  assert.deepEqual(etransferParts({ rental_cents: 0, rental_cash: false, deposit_cents: 60000, deposit_method: 'e_transfer' }),
    { rental: 0, deposit: 60000, total: 60000, cashRental: 0, cashDeposit: 0 });
  assert.equal(etransferParts({ rental_cents: -5, rental_cash: false, deposit_cents: -1, deposit_method: 'e_transfer' }).total, 0);
});

test('the report says what the amount covers; the amount follows the choice', () => {
  const p = { rental: 50000, deposit: 60000 };
  assert.equal(coversFor(p, 'all'), 'both');
  assert.equal(coversFor(p, 'rental'), 'rental');
  assert.equal(coversFor(p, 'deposit'), 'deposit');
  assert.equal(coversFor({ rental: 50000, deposit: 0 }, 'all'), 'rental');
  assert.equal(coversFor({ rental: 0, deposit: 60000 }, 'all'), 'deposit');
  assert.equal(amountFor(p, 'all'), 110000);
  assert.equal(amountFor(p, 'rental'), 50000);
  assert.equal(amountFor(p, 'deposit'), 60000);
});

test('the staff message: the email, the booking number as the message, the exact amounts and the total', () => {
  const m = etransferMessage({ firstName: 'Nora', bookingNumber: 'CC-10700', email: 'pay@carmacars.ca', rentalCents: 50000, depositCents: 60000, fmt });
  assert.match(m, /^Hi Nora, card payments are paused/);
  assert.match(m, /Send to: pay@carmacars\.ca/);
  assert.match(m, /Message: CC-10700/);
  assert.match(m, /Rental: \$500\.00/);
  assert.match(m, /Refundable deposit: \$600\.00 \(given back by e-Transfer/);
  assert.match(m, /Total: \$1100\.00/);
  assert.match(m, /upload the e-Transfer screenshot/);
  const d = etransferMessage({ bookingNumber: 'CC-1', email: null, rentalCents: 0, depositCents: 60000, fmt });
  assert.match(d, /^Hi, /);
  assert.doesNotMatch(d, /Rental:|Total:/);
  assert.match(d, /our e-Transfer email/);
});

test('the database refuses every staff call that starts a card payment while paused, and Money carries the state', () => {
  for (const call of ['payreq_create', 'card_charge_begin', 'deposit_hold_saved_begin', 'hold_reauth_begin', 'extension_charge_begin']) assert.ok(SQL.includes(`'${call}'`), call);
  assert.match(SQL, /raise exception '%', app\.card_paused_message\(\)/);
  assert.match(SQL, /p_name = 'booking_money'[\s\S]*'card_payments', app\.card_payments_state\(\)/);
  assert.match(SQL, /and new\.deposit_pay_method = 'card' and app\.card_payments_on\(\)/);
});

test('the pages that took a card show e-Transfer while paused', () => {
  const checkout = read('../../app/account/bookings/[number]/checkout/page.tsx');
  // 5350 (REQ-127): the e-Transfer box while paused, or once the renter chose e-Transfer (an open request)
  // REQ-1107: or once the renter picked e-Transfer under How you pay
  // REQ-1424: and never while the card is the only way (card_pays_only)
  assert.match(checkout, /const et = !cardOnly && \(cardOff \|\| etAll\?\.request \|\| choice\?\.choice === 'e_transfer'\) \? etAll : null;/);
  assert.match(checkout, /\{et \? \([\s\S]*<EtransferPay s=\{et\} \/>/);
  assert.match(checkout, /server_renter_etransfer_request/);
  assert.match(checkout, /server_card_off_prepare/);
  assert.match(read('../../app/pay/[token]/page.tsx'), /paylink-card-off/);
  assert.match(read('../../server/actions/portal.ts'), /if \(!\(await cardPaymentsOn\(\)\)\) return fail\(CARD_OFF_RENTER, 'card_off'\)/);
  const money = read('./BookingMoney.tsx');
  assert.match(money, /const may = cardsOff \? \{ \.\.\.m\.may, collect: false, charge: false \} : m\.may;/);
  assert.match(money, /<CardPausedNote /);
  assert.doesNotMatch(money.slice(money.indexOf('const may = cardsOff')), /m\.may\./);
});

// r50 hotfix2 review (5110): with the card setting off no card form is reachable. Every page or tab that renders a card
// form component reads the card state and shows e-Transfer or direct deposit instead (the database refuses the card calls,
// test above and 99_hotfix_card_off.sql).
test('every page that renders a card form checks the card state first', async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const FORMS = ['PayForm', 'PayLinkForm', 'AddonPayForm', 'OwnerPayForm', 'GiftBuy', 'GiftPay'];
  const root = new URL('../../app/', import.meta.url).pathname;
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : []; });
  const users = walk(root).filter((f) => FORMS.some((c) => new RegExp(`import[^;]*\\b${c}\\b`).test(readFileSync(f, 'utf8'))));
  assert.ok(users.length >= 5, `found ${users.length}`);  // REQ-689: Banking no longer holds a card or debit form
  for (const f of users) assert.match(readFileSync(f, 'utf8'), /cardOn\(|cardPaymentsOn\(|cardsOn/, f);
});

test('the tip the renter chose goes with the rental or everything, not the deposit alone (5255, REQ-163)', () => {
  assert.equal(withTip(50000, 'all', 1500), 51500);
  assert.equal(withTip(50000, 'rental', 1500), 51500);
  assert.equal(withTip(60000, 'deposit', 1500), 60000);
  assert.equal(withTip(50000, 'all', 0), 50000);
});

test('REQ-1460: a pay link whose "still owed" check gives no answer is not captured', () => {
  const s = read('../../server/paylink.ts'), i = s.indexOf("rpc('server_payreq_still_owed'"), j = s.indexOf('captureIntent(i.id', i);
  assert.ok(i > 0 && j > i);
  assert.doesNotMatch(s.slice(i, s.indexOf('\n', i)), /\.catch\(/);
});
