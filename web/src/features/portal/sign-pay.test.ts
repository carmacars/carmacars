import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { depositBox, depositWords, etransferSent, signPayOf, signPayOpen, signPaySteps, signPayWords, type SignPay } from './sign-pay.ts';

// The one rule for signing and paying (0750), in words: what is left, the one button, two steps at most.
const s = (o: Partial<SignPay>): SignPay => signPayOf({ sign_pay: { step: 'sign', signed: false, stale: false, pay_after: true, due_cents: 123456, waiting: [], ...o } });

test('sign then pay: two steps, the amount in the sentence and on the button', () => {
  const w = signPayWords(s({}))!;
  assert.equal(w.title, 'Sign and pay');
  assert.equal(w.left, 'Two steps left: sign the rental agreement, then pay $1,234.56.');
  assert.equal(w.cta, 'Sign and pay $1,234.56');
  assert.deepEqual(signPaySteps(s({})).map((x) => `${x.label}:${x.state}`), ['Sign:now', 'Pay:next']);
});

test('signed for an older offer: sign the updated agreement, never sent to pay', () => {
  const w = signPayWords(s({ stale: true }))!;
  assert.match(w.left, /updated after you signed\. Sign the updated rental agreement, then pay \$1,234\.56\./);
});

test('signed: pay, one step left', () => {
  const w = signPayWords(s({ step: 'pay', signed: true }))!;
  assert.equal(w.left, 'One step left: pay $1,234.56. Your agreement is signed.');
  assert.equal(w.cta, 'Pay $1,234.56');
  assert.deepEqual(signPaySteps(s({ step: 'pay', signed: true })).map((x) => x.state), ['done', 'now']);
});

test('a driver still to sign is named', () => {
  assert.match(signPayWords(s({ step: 'drivers', waiting: ['Dana Driver'] }))!.left, /Dana Driver must sign the agreement too, then you pay/);
});

test('no payment after (a rental added by hand): sign only, one step', () => {
  const x = s({ pay_after: false, due_cents: 0 });
  assert.equal(signPayWords(x)!.left, 'One step left: sign the rental agreement.');
  assert.equal(signPaySteps(x).length, 1);
});

test('nothing left, or no rule on the read: no card', () => {
  assert.equal(signPayWords(s({ step: 'none' })), null);
  assert.equal(signPayOpen(signPayOf({})), false);
  assert.equal(signPayOf(null).step, 'none');
});

test('REQ-294: the payment box always shows; what is missing is a notice above it, never in its place', async () => {
  const { payBoxPlan } = await import('./sign-pay.ts');
  assert.deepEqual(payBoxPlan({ detailsMissing: 0, gate: { ok: true } }), { box: true, notices: [] });
  assert.deepEqual(payBoxPlan({ detailsMissing: 3, gate: { ok: true } }), { box: true, notices: ['details'] });
  assert.deepEqual(payBoxPlan({ detailsMissing: 0, gate: { ok: false, reason: 'email_needed' } }), { box: true, notices: ['email'] });
  assert.deepEqual(payBoxPlan({ detailsMissing: 1, gate: { ok: false, reason: 'phone_needed' } }), { box: true, notices: ['details', 'unconfirmed'] });
  assert.equal(payBoxPlan({ detailsMissing: 9, gate: null }).box, true);
});

test('REQ-1313: nothing due: sign only, then a wait; no Pay step, amount or button anywhere', () => {
  const sign = s({ due_cents: 0 });   // pay_after true from the database: the insurer pays the whole rental
  assert.equal(sign.pay_after, false);
  assert.equal(signPayWords(sign)!.cta, 'Sign the agreement');
  assert.deepEqual(signPaySteps(sign).map((x) => x.label), ['Sign']);
  const done = s({ step: 'pay', signed: true, due_cents: 0 });
  assert.match(signPayWords(done)!.left, /Nothing is due now/);
  assert.doesNotMatch(JSON.stringify(signPayWords(done)), /Pay \$|\$0/);
  assert.equal(signPayOpen(done), false);
  assert.equal(signPayOpen(s({ step: 'pay', signed: true })), true);
});

test('REQ-1313: a rental sent by e-Transfer reads as received, never "pay" again; a deposit alone does not', () => {
  const pay = s({ step: 'pay', signed: true });
  assert.match(etransferSent(pay, { open: { covers: 'both' } })!.title, /We have your e-Transfer/);
  assert.doesNotMatch(JSON.stringify(etransferSent(pay, { open: { covers: 'rental' } })), /[Pp]ay /);
  assert.equal(etransferSent(pay, { open: { covers: 'deposit' } }), null);
  assert.equal(etransferSent(pay, { open: null }), null);
  assert.equal(etransferSent(s({}), { open: { covers: 'both' } }), null);
});

test('REQ-1313: nothing due for the rental, cards off: the deposit e-Transfer box stays, for the deposit alone', () => {
  const done = s({ step: 'pay', signed: true, due_cents: 0 });
  const et = { deposit_method: 'e_transfer', deposit_cents: 50000, open: null };
  assert.equal(depositBox(done, et), et);
  assert.match(depositWords(et).left, /refundable deposit of \$500\.00 by e-Transfer/);
  assert.match(depositWords({ ...et, open: { covers: 'deposit' } }).left, /we have your screenshot/);
  for (const none of [null, { ...et, deposit_cents: 0 }, { ...et, deposit_method: 'cash' }]) assert.equal(depositBox(done, none), null);
  // before the signature, and with a rental to pay (its own box), there is no second one
  for (const x of [s({ due_cents: 0 }), s({ step: 'pay', signed: true })]) assert.equal(depositBox(x, et), null);
  for (const f of ['app/account/bookings/[number]/checkout/page.tsx', 'server/mobile/renter-pages.ts']) {
    const page = readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
    assert.match(page, /cardOff && sends[^\n]*server_renter_etransfer_request/, f);
    assert.match(page, /depositBox\(s, et\)/, f);
  }
});
