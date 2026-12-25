import 'server-only';
import { payments, type Intent } from '@/integrations/payments';

// One card payment for a thing that is not a booking (a gift card, an invoice to anyone), settled the same way by the page
// and the webhook: read the intent again from the processor, check it is ours, let the database record it (it checks the
// amount, the currency and replays), and refund at once a payment the database refuses (REQ-791: built once).
export type CardSettleFail = { ok: false; reason: string; message: string };
type Recorded = { ok: boolean; reason?: string; message?: string };

export async function settleCardIntent<R extends Recorded>(o: {
  intentId: string; purpose: string; idKey: string; /** the page's own thing: a payment for another one is not touched */ only?: string; notMine: CardSettleFail; allowPending?: boolean;
  record: (i: Intent, id: string, card: string | null) => Promise<R>; refundOn: readonly string[]; refundPurpose: string;
}): Promise<CardSettleFail | { ok: true; pending: true; message: string } | { ok: true; pending: false; id: string; r: R }> {
  const p = await payments();
  const i = await p.retrieveIntent(o.intentId);
  const id = i.metadata[o.idKey];
  if (!id || i.metadata.purpose !== o.purpose || (o.only && id !== o.only)) return o.notMine;
  if (o.allowPending && i.status === 'processing') return { ok: true, pending: true, message: 'Your payment is being processed. This page will update in a moment.' };
  if (i.status !== 'succeeded') return { ok: false, reason: 'not_paid', message: i.lastError ?? 'The card was not approved. Nothing was charged.' };
  const card = i.card ? `${i.card.brand.charAt(0).toUpperCase()}${i.card.brand.slice(1)} ending ${i.card.last4}` : null;
  const r = await o.record(i, id, card);
  if (!r.ok) {
    if (r.reason && o.refundOn.includes(r.reason)) {
      await p.refund({ paymentIntentId: i.id, chargeId: i.chargeId, amountCents: i.amountCents, idempotencyKey: `refund:${i.id}`, metadata: { [o.idKey]: id, purpose: o.refundPurpose } }).catch(() => undefined);
    }
    return { ok: false, reason: r.reason ?? 'refused', message: r.message ?? 'The payment could not be recorded. It was refunded.' };
  }
  return { ok: true, pending: false, id, r };
}
