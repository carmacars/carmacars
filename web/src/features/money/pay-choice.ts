// REQ-1107 (6715): the renter chooses how they pay on Sign and pay: credit card, debit card or e-Transfer. The state comes
// from the database (app.renter_pay_choice_state); this file holds the words the website and the app share. Pure.
//   credit       the 1x deposit held on the card, no fee
//   debit        the 2x deposit on the card; the processing fee on that deposit (Program settings, 0 since Dec 25 2026) goes on the rental
//   e_transfer   the rental and the 2x deposit by e-Transfer, no fee

import type { PayChoiceState, PayOption } from '@/features/mobile-api/renter-views';
export type { PayChoiceState, PayMethod, PayOption } from '@/features/mobile-api/renter-views';

/** The three ways, with the deposit and any fee each one means, and why one is closed. */
export function payOptions(s: PayChoiceState, fmt: (cents: number) => string): PayOption[] {
  const dep = (c: number) => (c > 0 ? `${fmt(c)} deposit` : 'no deposit');
  const fee = s.debit_fee_cents > 0 ? `, plus a ${fmt(s.debit_fee_cents + s.debit_fee_hst_cents)} processing fee on the rental` : '';
  const ways: PayOption[] = [
    { method: 'credit', label: 'Credit card', note: `${dep(s.deposit_cents)} held on the card, no fee`, off: s.card_on ? null : 'Card payments are paused for a short while' },
    { method: 'debit', label: 'Debit card', note: `${dep(s.deposit_debit_cents)}${fee}`,
      off: !s.card_on ? 'Card payments are paused for a short while' : null },
    { method: 'e_transfer', label: 'e-Transfer', note: `${dep(s.deposit_etransfer_cents)} by e-Transfer, no fee`, off: null }
  ];
  // REQ-1424: card coverage counts only on the card that pays. Another way means the Protection Plan, agreed first.
  if (!s.credit_only) return ways;
  const plan = s.plan_switch;
  return ways.map((o) => {
    if (o.method === 'credit') return { ...o, note: `Use the credit card your coverage is on: ${o.note}` };
    if (o.off) return o;
    if (!plan || plan.add_cents == null || plan.new_total_cents == null) {
      return { ...o, off: `Your credit card coverage needs that credit card. ${plan?.problem ?? ''}`.trim() };
    }
    // a debit deposit's processing fee (a setting, 0 today) is part of the new total
    const debitFee = o.method === 'debit' ? s.debit_fee_cents + s.debit_fee_hst_cents : 0;
    const price = `adds ${fmt(plan.add_cents)} with tax, new total ${fmt(plan.new_total_cents + debitFee)}${debitFee > 0 ? ` including the ${fmt(debitFee)} debit processing fee` : ''}`;
    return { ...o, note: `Changes your coverage to the Protection Plan: ${price}`, confirm: {
      title: 'Your coverage changes to the Protection Plan',
      body: `Your rental car coverage is on your credit card, and it counts only when that card pays. If you pay by ${o.label === 'e-Transfer' ? 'e-Transfer' : 'debit card'}, your coverage changes to the CarmaCars Protection Plan. It ${price}. You then sign the updated agreement before you pay.`,
      yes: `Switch and pay by ${o.label === 'e-Transfer' ? 'e-Transfer' : 'debit card'}`,
      total_cents: plan.new_total_cents } };
  });
}

/** The line under the choice: what the debit fee is, said once. */
export function debitFeeLine(s: PayChoiceState, fmt: (cents: number) => string): string | null {
  if (s.choice !== 'debit' || s.debit_fee_cents <= 0) return null;
  return `The processing fee for your ${fmt(s.deposit_debit_cents)} debit deposit, ${fmt(s.debit_fee_cents)} plus HST, is added to the rental and is non-refundable. The deposit itself has no fee and is refunded after the return.`;
}
