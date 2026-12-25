import 'server-only';
import { rpc } from '@/lib/db/repo';
import { settleCardIntent } from '@/server/card-settle';
import { payments, type Intent } from '@/integrations/payments';

// Gift cards bought on /gift-cards (migration 3600). One card PaymentIntent per order, captured at once (the card is not
// saved), no HST (it is charged on the rental the card later pays for). The server action (after the browser confirms)
// and the Stripe webhook both settle here; the database checks the intent's id, amount, currency and status against the
// order and makes the second call a replay. An intent the database refuses is refunded at once.
const SR = { role: 'service_role' as const };

export interface GiftOrder { id: string; amount_cents: number; kind: string; rental_text: string | null; buyer_email: string; buyer_name: string; stripe_intent_id: string | null }

/** The PaymentIntent of an order (one per order and amount: the idempotency key carries both). */
export async function giftIntent(o: GiftOrder, userId: string): Promise<Intent> {
  const p = await payments();
  const customerId = (await p.createCustomer({ email: o.buyer_email, name: o.buyer_name, idempotencyKey: `gift-buyer:${userId}` })).id;
  const i = await p.createGiftIntent({ giftCardId: o.id, amountCents: o.amount_cents, customerId, description: 'CarmaCars gift card', idempotencyKey: `gift:${o.id}:${o.amount_cents}` });
  await rpc('server_gift_order_intent', { p_id: o.id, p_intent: i.id }, SR);
  return i;
}

export type GiftSettle = { ok: true; id: string; view_token?: string; already?: boolean } | { ok: false; reason: string; message: string };

export async function settleGiftIntent(intentId: string, only?: string): Promise<GiftSettle> {
  const s = await settleCardIntent({ intentId, purpose: 'gift_card', idKey: 'gift_card_id', only, notMine: { ok: false, reason: 'not_gift', message: 'This payment is not for a gift card.' },
    record: async (i, id, card) => (await rpc('server_gift_order_paid', { p_id: id, p: { id: i.id, amount_cents: i.amountCents, currency: i.currency, status: i.status, card_text: card } }, SR)) as unknown as
      { ok: boolean; reason?: string; message?: string; view_token?: string; already?: boolean },
    // paid but refused (the amount changed, another order): the money goes back at once
    refundOn: ['amount_mismatch', 'not_pending'], refundPurpose: 'gift_card_refused' });
  if (!s.ok) return s;
  if (s.pending) return { ok: false, reason: 'not_paid', message: s.message };
  return { ok: true, id: s.id, view_token: s.r.view_token, already: s.r.already };
}
