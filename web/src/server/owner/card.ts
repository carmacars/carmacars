import 'server-only';
import { rpc } from '@/lib/db/repo';
import { payments, type Intent } from '@/integrations/payments';
import { cardOffMessage } from '@/server/card-provider';

// REQ-928 (6610): the owner's card on file, on Airwallex. Account > Banking > Save a card: a zero-dollar payment with "save for
// later" (merchant initiated, unscheduled), confirmed in Airwallex's own form; the web reads the payment again and the database
// keeps its consent (public.server_owner_card_save). An Admin charges it from the To do or the invoice page, one charge per
// invoice: the database gives the attempt its one key (ops_do owner_card_charge_begin), the same key finds the same Airwallex
// payment on a second press, and the result is recorded once (public.server_owner_card_charge_finish), also from the webhook.
const SR = { role: 'service_role' as const };

interface CardFacts { owner_id: string; name: string; email: string | null; cards_on: boolean; card: { brand: string | null; last4: string | null; saved_at: string } | null }

export async function ownerCardFacts(userId: string): Promise<CardFacts> {
  return (await rpc('server_owner_card_facts' as never, { p_by: userId } as never, SR)) as unknown as CardFacts;
}

export type CardSaveStart = { ok: true; provider: 'airwallex' | 'fake' | 'off'; intentId: string; clientSecret: string } | { ok: false; message: string };

/** The zero-dollar payment that saves the card: one per owner and ten minutes, so a reload reuses it. */
export async function startOwnerCardSave(userId: string): Promise<CardSaveStart> {
  const f = await ownerCardFacts(userId);
  const off = await cardOffMessage('saving a card');
  if (off || !f.cards_on) return { ok: false, message: off ?? 'Card payments are not available right now. Your fees come off your payouts or your bank debit as before.' };
  const p = await payments();
  const customerId = (await p.createCustomer({ email: f.email ?? '', name: f.name, ownerId: f.owner_id, idempotencyKey: `owner-customer:${f.owner_id}` })).id;
  const i = await p.createStaffIntent({ amountCents: 0, customerId, capture: 'automatic', description: 'CarmaCars: your card on file for your fees',
    metadata: { owner_id: f.owner_id, purpose: 'owner_card_setup' }, idempotencyKey: `owner-card-setup:${f.owner_id}:${f.card?.saved_at ?? 'none'}:${Math.floor(Date.now() / 600_000)}` });
  return { ok: true, provider: p.name, intentId: i.id, clientSecret: i.clientSecret ?? '' };
}

/** Reads the payment again and saves its consent. userId: the owner who confirmed it (checked); null: the webhook. */
export async function settleOwnerCardSave(intentId: string, userId: string | null): Promise<{ status: 'saved' | 'pending' | 'failed'; message?: string }> {
  const i = await (await payments()).retrieveIntent(intentId);
  if (i.metadata.purpose !== 'owner_card_setup' || !i.metadata.owner_id) return { status: 'failed', message: 'This is not a card set-up.' };
  if (userId && (await ownerCardFacts(userId)).owner_id !== i.metadata.owner_id) return { status: 'failed', message: 'This card set-up is not yours.' };
  if (i.status === 'processing' || i.status === 'requires_action') return { status: 'pending', message: 'Airwallex is still checking the card. This page updates when it is done.' };
  if (i.status !== 'succeeded') return { status: 'failed', message: i.lastError ?? 'The card was not saved. Nothing was charged.' };
  await rpc('server_owner_card_save' as never, { p_by: userId, p: { status: 'succeeded', owner_id: i.metadata.owner_id, intent_id: i.id, customer_id: i.customerId,
    consent_id: i.paymentMethodId, brand: i.card?.brand ?? null, last4: i.card?.last4 ?? null, processor: (await payments()).name === 'fake' ? 'fake' : 'airwallex' } } as never, SR);
  return { status: 'saved' };
}

interface ChargeBegin { attempt_id: string; amount_cents: number; customer_id: string; consent_id: string; idempotency_key: string; invoice_number: string; owner_id: string; repeat: boolean }
type Door = <T>(name: string, p: Record<string, unknown>) => Promise<T>;

/** What Airwallex said about one card charge, in the words of the database. */
function chargeResult(attemptId: string, i: Intent): Record<string, unknown> {
  // a decline only when Airwallex itself says the payment needs another card or was cancelled; anything in between waits
  const status = i.status === 'succeeded' ? 'succeeded' : i.status === 'requires_payment_method' || i.status === 'canceled' ? 'failed' : 'pending';
  return { attempt_id: attemptId, status, intent_id: i.id, charge_id: i.chargeId, amount_cents: i.amountCents, brand: i.card?.brand ?? null, last4: i.card?.last4 ?? null,
    error: status === 'failed' ? (i.lastError ?? 'The card was declined.') : null, error_code: i.lastErrorCode ?? null };
}

/** Admin: charge the invoice's balance to the owner's card on file, once. */
export async function chargeOwnerCard(door: Door, invoice: string): Promise<{ status: string; error?: string | null }> {
  const b = await door<ChargeBegin>('owner_card_charge_begin', { invoice });
  const i = await (await payments()).chargeOffSession({ customerId: b.customer_id, paymentMethodId: b.consent_id, amountCents: b.amount_cents, capture: 'automatic',
    description: `CarmaCars invoice ${b.invoice_number}`, idempotencyKey: b.idempotency_key,
    metadata: { invoice_number: b.invoice_number, owner_id: b.owner_id, purpose: 'owner_card_charge', card_attempt_id: b.attempt_id } });
  // the adapter turns any 4xx into a decline (a second press while the first confirms gets one): Airwallex's own state decides
  const p = await payments();
  const seen = i.status === 'succeeded' ? i : { ...(await p.retrieveIntent(i.id).catch(() => i)), lastError: i.lastError, lastErrorCode: i.lastErrorCode };
  const r = (await rpc('server_owner_card_charge_finish' as never, { p: chargeResult(b.attempt_id, seen) } as never, SR)) as unknown as { status: string; error?: string | null };
  if (r.status === 'failed') throw new Error(`The card was declined: ${r.error ?? 'no reason given'}. Nothing was charged; the owner can pay from the invoice's link.`);
  return r;
}

/** The webhook of a card charge: the payment is read again, never the event body. */
export async function settleOwnerCardCharge(intentId: string): Promise<unknown> {
  const i = await (await payments()).retrieveIntent(intentId);
  if (i.metadata.purpose !== 'owner_card_charge' || !i.metadata.card_attempt_id) return { ignored: 'not an owner card charge' };
  return rpc('server_owner_card_charge_finish' as never, { p: chargeResult(i.metadata.card_attempt_id, i) } as never, SR);
}
