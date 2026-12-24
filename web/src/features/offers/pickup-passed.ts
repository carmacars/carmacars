import { instantOfTorontoInput } from '../../lib/dates.ts';

// 0569 (r28 P0): an offer for a pickup time already past is not sent; the composer says so and blocks Send until the
// pickup is moved. The same rule for a reopened offer (staff give new dates) and the renter's ask (a future pickup).
export const PICKUP_PASSED = 'Pickup time has passed: update it';
// REQ-296: a staff or Admin offer or quote takes a pickup from now (3420); the lead time is for the online request only
export const PICKUP_FROM_NOW = 'Any time from now on.';

/** A box's value has no zone ("2026-11-07T10:00"): Toronto time. An ISO instant is left as it is. */
const instantOf = (at: string) => (/T\d{2}:\d{2}$/.test(at) ? instantOfTorontoInput(at) ?? at : at);

/** Whether a pickup (an ISO time, or a date and time box's value read as Toronto time) is at or before now. */
export function pickupPassed(at: string | null | undefined, now: number = Date.now()): boolean {
  if (!at) return false;
  const t = new Date(instantOf(at)).getTime();
  return Number.isFinite(t) && t <= now;
}

/** The renter's "Ask to reopen this offer" (0569): what they see once asked, and the check on the optional new pickup. */
export const ASK_REOPEN_DONE = 'We’ve asked the team to reopen it. We’ll text you.';
export function askPickupError(at: string | null | undefined, now: number = Date.now()): string | null {
  if (!at) return null;
  return Number.isFinite(new Date(instantOf(at)).getTime()) && !pickupPassed(at, now) ? null : 'Choose a pickup time in the future, or leave it empty.';
}
