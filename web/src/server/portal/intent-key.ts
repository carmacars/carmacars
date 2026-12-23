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
