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

/** An offer past its time that the offers job (every 5 minutes) has not closed yet: already ended for the renter. */
export const offerLapsed = (b: { status: string; offer_expires_at: string | null }, now: number = Date.now()): boolean => b.status === 'offered' && pickupPassed(b.offer_expires_at, now);

/** REQ-1313: a closed request, said as it happened: an offer that was not approved, or a request we did not answer in time. */
export function expiredWords(hadOffer: boolean): { title: string; text: string } {
  return hadOffer
    ? { title: 'This offer has expired', text: 'The offer was not approved in time. Nothing was charged. Ask us to reopen it below, or call or message us.' }
    : { title: 'Your request has expired', text: 'We are sorry: the pickup time passed before we sent you an offer. Nothing was charged. Still want the car? Choose a new pickup time and ask us below.' };
}
/** The offer page of a booking with no open offer, on the site and in the app. */
export function closedOffer(b: { status: string; offers: Array<{ status: string }> }): { title: string; text: string } {
  const last = b.offers[b.offers.length - 1]?.status;
  if (b.status === 'expired' || last === 'expired') return expiredWords(b.offers.length > 0);
  if (last === 'declined') return { title: 'You declined this offer', text: 'Nothing was charged. Changed your mind, or want another car or price? Message us from the booking.' };
  if (last === 'change_requested' && b.status === 'requested') return { title: 'We have your change request', text: 'We are updating your offer. The new one arrives by email and here. Nothing was charged.' };
  if (last === 'withdrawn' && b.status === 'requested') return { title: 'This offer was withdrawn', text: 'Someone else confirmed this car for these dates first, or we changed the terms. Nothing was charged. We will send you a new offer.' };
  return { title: 'No offer to review', text: b.status === 'requested' ? 'We are preparing your offer. It arrives by email and here.' : 'This booking has moved on from the offer.' };
}
/** An offer still open after its pickup time: what to do, above the price, and the note the change request starts with. */
export const OFFER_PICKUP_PASSED = { title: 'The pickup time has passed', text: 'Still want the car? Tell us your new pickup time below and we will send you an updated offer.', note: 'Please move my pickup to: ' };

/** The renter's "Ask to reopen this offer" (0569): what they see once asked, and the check on the optional new pickup. */
export const ASK_REOPEN_DONE = 'We’ve asked the team to reopen it. We’ll text you.';
export function askPickupError(at: string | null | undefined, now: number = Date.now(), needed = false): string | null {
  if (!at) return needed ? 'Choose a new pickup time.' : null;
  return Number.isFinite(new Date(instantOf(at)).getTime()) && !pickupPassed(at, now) ? null : `Choose a pickup time in the future${needed ? '' : ', or leave it empty'}.`;
}
