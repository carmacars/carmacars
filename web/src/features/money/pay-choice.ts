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
  return [
    { method: 'credit', label: 'Credit card', note: `${dep(s.deposit_cents)} held on the card, no fee`, off: s.card_on ? null : 'Card payments are paused for a short while' },
    { method: 'debit', label: 'Debit card', note: `${dep(s.deposit_debit_cents)}${fee}`,
      off: !s.card_on ? 'Card payments are paused for a short while' : s.credit_only ? 'Your credit card coverage needs that credit card' : null },
    { method: 'e_transfer', label: 'e-Transfer', note: `${dep(s.deposit_etransfer_cents)} by e-Transfer, no fee`, off: null }
  ];
}

/** The line under the choice: what the debit fee is, said once. */
export function debitFeeLine(s: PayChoiceState, fmt: (cents: number) => string): string | null {
  if (s.choice !== 'debit' || s.debit_fee_cents <= 0) return null;
  return `The processing fee for your ${fmt(s.deposit_debit_cents)} debit deposit, ${fmt(s.debit_fee_cents)} plus HST, is added to the rental and is non-refundable. The deposit itself has no fee and is refunded after the return.`;
}
