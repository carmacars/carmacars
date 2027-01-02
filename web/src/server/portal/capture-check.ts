// r47: a capture that "failed" because another request was capturing the same PaymentIntent (Stripe: "There is currently
// another in-progress request using this Idempotent Key") is not a failure: the other request (the webhook, or the
// browser's own settle) is finishing it. The booking was marked unpaid and an urgent capture_failed To do opened while the
// money was in fact taken (CC-10139, CC-10468). Now the intent is read again a few times, waiting between reads, before
// anything is recorded; only a capture Stripe really refused (or one still not captured after the waits) is a failure.
// No imports: unit tested in Node (capture-check.test.ts).

/** Stripe's answer when the same idempotency key is in flight in another request. */
export const IDEMPOTENCY_CLASH = /another in-progress request using this idempotent key|idempotency.*in progress|request_in_progress/i;

export type CaptureCheck = 'captured' | 'failed';
export type IntentLike = { status: string } | null;

/** REQ-651: the waits when Stripe could not be read. */
export const UNREACHABLE_WAITS = [800, 1600, 3200, 5000];

/** Waits (ms) between the reads of the intent after a failed capture: a clash gets longer, a refusal one quick read. */
export function recheckDelays(errorMessage: string): number[] {
  return IDEMPOTENCY_CLASH.test(errorMessage) ? [...UNREACHABLE_WAITS] : [0, 700, 1500];
}

/** Read the intent again after a failed capture until it shows captured, or the waits run out. REQ-651: when Stripe cannot
 *  be read at all, it is read again with the longer waits before anything is called a failure (a timeout on the capture
 *  call often means the capture went through). */
export async function recheckCapture(errorMessage: string, read: () => Promise<IntentLike>, sleep: (ms: number) => Promise<void>): Promise<CaptureCheck> {
  const waits = recheckDelays(errorMessage);
  let longer = waits.length > 3;
  for (let n = 0; n < waits.length; n++) {
    if (waits[n]) await sleep(waits[n]!);
    const now = await read().catch(() => null);
    if (now?.status === 'succeeded') return 'captured';
    // REQ-651: the read itself failed (a network blip): we do not know, so we read again before we call it a failure
    if (!now) { if (!longer) { waits.push(...UNREACHABLE_WAITS); longer = true; } continue; }
    // refused for good: no wait changes it
    if (now && now.status !== 'requires_capture' && now.status !== 'processing') return 'failed';
    // not read, or still capturing after a call that errored: wait and read again before calling it a failure
    if (!longer) { waits.push(...UNREACHABLE_WAITS); longer = true; }
  }
  return 'failed';
}

/** A booking in one of these is paid for already: the database answers a second settlement (a replay, or a refusal). */
const PAID = ['confirmed', 'on_rent', 'returned', 'closed'];

/** REQ-1475: why an approved card must not be recorded, before the database is asked; null: ask the database. A confirmed
 *  booking is never compared (the webhook got there first and a used gift card no longer counts as applied). A price
 *  revised while the card form was open leaves the booking offered: that is a changed offer, not a car taken. */
export function amountRefusal(f: { status: string; current_offer_version: number | null }, intent: { cents: number; version: number }, cardDueCents: number): 'amount_mismatch' | 'offer_changed' | null {
  if (PAID.includes(f.status)) return null;
  const amount = intent.cents !== cardDueCents;
  if (f.status === 'pending_payment') return amount ? 'amount_mismatch' : null;
  return amount || (f.current_offer_version !== null && intent.version !== f.current_offer_version) ? 'offer_changed' : null;
}
