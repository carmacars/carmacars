'use client';
import { CardPayForm, type CardPayActions } from '@/features/money/CardPayForm';
import { fakeConfirmInvoiceCardPay, finishInvoiceCardPay, reportInvoicePayTrouble, startInvoiceCardPay } from '@/server/actions/money-edits';

// REQ-978: an invoice to anyone paid by card on its link: the shared card form with the pay link's actions.
const ACTIONS: CardPayActions = { start: startInvoiceCardPay, fakeConfirm: fakeConfirmInvoiceCardPay, finalize: finishInvoiceCardPay, trouble: reportInvoicePayTrouble };

export function InvoicePayForm({ number, token, amountCents }: { number: string; token: string; amountCents: number }) {
  return <CardPayForm number={number} id={token} amountCents={amountCents} page={`/pay/invoice/${token}`} actions={ACTIONS} />;
}
