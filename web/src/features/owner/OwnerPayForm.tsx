'use client';
import { CardPayForm, type CardPayActions } from '@/features/money/CardPayForm';
import { fakeConfirmInvoiceCard, finalizeInvoicePayment, startInvoicePayment } from '@/server/actions/owner';

// Paying an owner invoice by card: the shared card form (features/money/CardPayForm.tsx) with the owner's actions.
// REQ-689: the pre-authorized bank debit ran on Stripe only; until it is rebuilt on Airwallex a due debit is collected
// from the next payout (migration 6050).
const ACTIONS: CardPayActions = { start: startInvoicePayment, fakeConfirm: fakeConfirmInvoiceCard, finalize: finalizeInvoicePayment };

export function OwnerPayForm({ number, amountCents }: { number: string; amountCents: number }) {
  return <CardPayForm number={number} id={number} amountCents={amountCents} page={`/owner/invoices/${encodeURIComponent(number)}`} actions={ACTIONS} />;
}
