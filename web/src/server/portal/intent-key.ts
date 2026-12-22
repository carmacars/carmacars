// REQ-1271: the idempotency key of a booking's card payment. Airwallex answers a repeated request_id with the first
// result, so the amount is in the key: a price that changes after a first attempt (a promo code, a staff edit) is a new
// payment at the new amount, never the old one handed back.
export interface IntentKeyFacts { booking_id: string; offer_approved_version?: number | null; gift_applied_cents?: number | null; pay_choice?: string | null; card_fee_cents?: number | null }
export function bookingIntentKey(f: IntentKeyFacts, amountCents: number): string {
  const gift = f.gift_applied_cents ?? 0;
  return `booking:${f.booking_id}:total:${f.offer_approved_version}:std${gift > 0 ? `:g${gift}` : ''}${f.pay_choice === 'debit' ? `:debit${f.card_fee_cents ?? 0}` : ''}:a${amountCents}`;
}
