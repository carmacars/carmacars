import type { Intent, PaymentsAdapter } from '../../integrations/payments/types.ts';

// REQ-1271: the idempotency key of a booking's card payment. Airwallex answers a repeated request_id with the first
// result, so the amount is in the key: a price that changes after a first attempt (a promo code, a staff edit) is a new
// payment at the new amount, never the old one handed back.
export interface IntentKeyFacts { booking_id: string; offer_approved_version?: number | null; gift_applied_cents?: number | null; pay_choice?: string | null; card_fee_cents?: number | null }
export function bookingIntentKey(f: IntentKeyFacts, amountCents: number): string {
  const gift = f.gift_applied_cents ?? 0;
  return `booking:${f.booking_id}:total:${f.offer_approved_version}:std${gift > 0 ? `:g${gift}` : ''}${f.pay_choice === 'debit' ? `:debit${f.card_fee_cents ?? 0}` : ''}:a${amountCents}`;
}

/** What the error log keeps when a card payment cannot start: the processor's status, code and message, no ids and no long numbers. */
export function payRefusal(e: unknown): string {
  const x = (e ?? {}) as { status?: number; code?: string | null; message?: string };
  return `pay refused: ${[x.status, x.code].filter(Boolean).join(' ')}: ${String(x.message ?? e).replace(/\b(cus|int|cst|cc)_\w+/g, '$1_***').replace(/\d{6,}/g, '***').slice(0, 300)}`;
}

/** REQ-1309: what every card page hands its form. A payment with no form to open (held, being checked or already paid) is said plainly, never an empty form. */
export function cardStarted<P extends string>(provider: P, i: { id: string; clientSecret: string | null; amountCents: number }):
  { ok: true; data: { provider: P; intentId: string; clientSecret: string; amountCents: number } } | { ok: false; code: 'pending'; message: string } {
  if (provider === 'airwallex' && !i.clientSecret) return { ok: false, code: 'pending', message: 'Your last card payment is still being checked. Reload this page in a minute.' };
  return { ok: true, data: { provider, intentId: i.id, clientSecret: i.clientSecret ?? '', amountCents: i.amountCents } };
}

/** REQ-1309: a pay link's payment that can never be paid any more (timed out, a bank check left half way, or cancelled) is replaced. One held, being checked or paid never is. */
export const payLinkSpent = (i: { status: string; clientSecret: string | null }): boolean =>
  !i.clientSecret && ['requires_payment_method', 'requires_action', 'canceled'].includes(i.status);

/** REQ-741: an Airwallex client secret lasts 60 minutes and cannot be renewed: a link opened later gets a new payment with the same amount and
 *  purpose, captured by settlePayreq after its checks as before. The old one is cancelled first, so a tab still open on it can never pay it too.
 *  REQ-1309: one key for every replacement (settlePayreq and reopenSavedLink use it too), so two tabs get the same payment, never two to pay. */
export async function renewPayLink(p: Pick<PaymentsAdapter, 'cancelIntent' | 'createStaffIntent'>, f: { id: string; kind: string }, i: Intent, at: {
  facts(): Promise<{ status: string; intent_id: string | null } | null>; saved(): Promise<{ busy?: boolean; taken?: boolean } | null>; wait(): Promise<void>; attach(intent: string): Promise<void>
}): Promise<Intent | 'used' | 'saved_card'> {
  if (i.status === 'canceled') await at.wait(); // another step may be replacing it right now, at another amount
  else try { await p.cancelIntent(i.id, `payreq:${f.id}:renew-cancel:${i.id}`, true); } catch { return 'used'; }
  // a hold on the saved card started since: never a second one beside it
  if (f.kind === 'hold') { const s = await at.saved(); if (s?.busy || s?.taken) return 'saved_card'; }
  const now = await at.facts();
  if (now?.status !== 'open' || now.intent_id !== i.id) return 'used';
  const fresh = await p.createStaffIntent({ amountCents: i.amountCents, customerId: i.customerId ?? '', capture: 'manual',
    extendedHold: f.kind === 'hold' && i.metadata.capture === 'preauth', description: `CarmaCars booking ${i.metadata.booking_number ?? ''}`.trim(),
    metadata: { ...i.metadata }, idempotencyKey: `payreq:${f.id}:after:${i.id}` });
  await at.attach(fresh.id);
  return fresh;
}
