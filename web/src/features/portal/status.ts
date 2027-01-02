import type { BookingStatus, BookingSummary, MyBooking } from './types';
import { when } from '@/features/agreement/model';
import { money } from '@/lib/format';
import { expiredWords } from '@/features/offers/pickup-passed';
import { sentence } from './now';
import { signPayOf, signPayOpen, signPayWords, type SignPay } from './sign-pay';
import { stillNeededOf } from './still-needed';

// What each status means to the renter and what to do next (02-booking-and-renter.md sections 2 and 7.1).
export const STATUS: Record<BookingStatus, { label: string; badge: string; blurb: string }> = {
  requested: { label: 'Requested', badge: 'badge--outline', blurb: 'We are checking the car and dates and will send you an offer.' },
  offered: { label: 'Offer ready', badge: 'badge--red', blurb: 'Your offer is ready. The car is yours once your payment is in.' },
  pending_payment: { label: 'Accepted, payment due', badge: 'badge--red', blurb: 'You approved the offer. Sign the agreement and pay: the car is yours once the payment is in.' },
  confirmed: { label: 'Confirmed', badge: '', blurb: 'Your booking is confirmed and the car is reserved for you.' },
  on_rent: { label: 'On rent', badge: '', blurb: 'You have the car. Drive safely.' },
  returned: { label: 'Returned', badge: 'badge--grey', blurb: 'The car is back. Your final statement follows within a few days.' },
  closed: { label: 'Closed', badge: 'badge--grey', blurb: 'This rental is complete.' },
  cancelled: { label: 'Cancelled', badge: 'badge--grey', blurb: 'This booking was cancelled.' },
  expired: { label: 'Expired', badge: 'badge--grey', blurb: 'This request is closed and nothing was charged. Ask us to open it again.' },
  declined: { label: 'Not booked', badge: 'badge--grey', blurb: 'This request was withdrawn or declined. Nothing was charged.' },
  // REQ-1302: both exist in the database and were missing here: one such booking broke the renter's trips and its own page
  no_show: { label: 'No show', badge: 'badge--grey', blurb: 'The car was not picked up, so this booking has ended.' },
  tentative: { label: 'On hold', badge: 'badge--outline', blurb: 'We are holding this booking while we check it.' }
};

/** A rental added by hand by staff, confirmed but not signed yet (0051): the car is not released until it is. */
export const AWAITING_SIGNATURE = { label: 'Awaiting signature', blurb: 'Your rental is booked. Sign the rental agreement before pickup: the car is released only once it is signed.' };
export const awaitingSignature = (b: MyBooking | BookingSummary) => b.status === 'confirmed' && (b as { readiness?: { awaiting_signature?: boolean } | null }).readiness?.awaiting_signature === true;

export interface NextStep { title: string; note: string; href?: string; cta?: string; urgent?: boolean }

// with its car code (0079) when known, so the renter can quote it to staff
export const carName = (b: Pick<BookingSummary, 'vehicle_year' | 'vehicle_make' | 'vehicle_model'> & { car_code?: string | null }) =>
  `${b.vehicle_year} ${b.vehicle_make} ${b.vehicle_model}${b.car_code ? ` (car code ${b.car_code})` : ''}`;
export const bookingPath = (n: string, sub = '') => `/account/bookings/${encodeURIComponent(n)}${sub ? `/${sub}` : ''}`;

export function nextStep(b: BookingSummary | MyBooking, now = Date.now()): NextStep {
  const full = 'offers' in b ? b : null;
  const path = (s = '') => bookingPath(b.booking_number, s);
  switch (b.status) {
    case 'requested': {
      const q = full?.info_requests.find((x) => x.status === 'open');
      if (q) return { title: 'Answer our question', note: 'We need a little more information before we can send your offer.', href: `${path()}#questions`, cta: 'Answer now', urgent: true };
      return { title: 'Offer on its way', note: 'Your offer arrives by email and here.', href: path(), cta: 'View request' };
    }
    case 'offered': return { title: 'Approve your offer', note: b.offer_expires_at ? sentence(`Offer open until ${when(b.offer_expires_at)}`) : 'Review the price and terms.', href: path('offer'), cta: 'Review offer', urgent: true };
    case 'pending_payment': return signPayStep(b, path) ?? { title: STATUS.pending_payment.label, note: STATUS.pending_payment.blurb, href: path(), cta: 'View booking' };
    case 'confirmed': {
      // a rental staff added by hand (0046): confirmed before the agreement is signed
      // 0185: paid another way before signing, the same
      if (full && ((full as { added_by_staff?: boolean }).added_by_staff || full.paid_unsigned)) {
        const sp = signPayStep(b, path);
        if (sp) return { ...sp, note: `Your rental is booked. ${sp.note} Do it before pickup.` };
      }
      // 4730: the pickup time passed and no pickup was recorded: the renter has the car. The return is never blocked by
      // documents (they gate the pickup, not the return), so the next step is the return, not an upload.
      if (!b.handed_over_at && new Date(b.pickup_at).getTime() <= now) {
        return { title: `Return by ${when(b.return_at)}`, note: 'Returning the car? Tell us here with your photos, km and fuel. Documents still being checked never stop a return.', href: path('returned'), cta: 'Return the car' };
      }
      const docs = full ? documentsStep(full.readiness) : null;
      if (docs) return { ...docs, href: path('verify') };
      const soon = new Date(b.pickup_at).getTime() - now < 36 * 3600e3;
      return { title: soon ? `Pickup ${when(b.pickup_at)}` : 'You are all set', note: soon ? 'Bring your original licence, and your card if you paid by card.' : sentence(`Pickup ${when(b.pickup_at)}`), href: path(), cta: 'Pickup details' };
    }
    case 'on_rent':
      // a rental staff added while already underway (0074): sign it, then pay online with a payment link
      if (full?.added_live || full?.link_due) {
        const sp = signPayStep(b, path);
        if (sp) return { ...sp, note: `Your rental has started. ${sp.note}` };
      }
      return { title: `Return by ${when(b.return_at)}`, note: 'Need longer? Ask for an extension before the return time.', href: path(), cta: 'Return details' };
    case 'returned': return { title: 'Car returned', note: 'Your final statement is on its way.', href: path(), cta: 'View booking' };
    case 'closed': return { title: 'Rental complete', note: 'Your statements and receipts are in your documents.', href: '/account/documents', cta: 'Documents' };
    case 'expired': return { title: expiredWords(b.current_offer_version != null).title, note: 'Still want the car? Ask us to open it again, with a new pickup time if you need one.', href: path('offer'), cta: 'Ask to reopen' };
    default: return { title: STATUS[b.status].label, note: STATUS[b.status].blurb, href: path(), cta: 'View booking' };
  }
}

/**
 * 4730: what the renter still has to give before pickup, in plain words: only what is genuinely missing. A licence sent
 * and being checked (or approved on an earlier booking) is never asked for again.
 */
export function documentsStep(r: MyBooking['readiness'] | null | undefined): Omit<NextStep, 'href'> | null {
  const missing = r?.missing ?? [];
  const idState = typeof r?.identity_state === 'string' ? r.identity_state : missing.includes('identity') ? 'missing' : 'verified';
  const needLicence = missing.includes('identity') && idState === 'missing';
  const coverageWaiting = r?.coverage_waiting === true;
  const needCoverage = missing.includes('coverage') && !coverageWaiting;
  if (needLicence && needCoverage) return { title: 'Upload your licence and proof of coverage', note: 'Licence photos, a selfie and proof of coverage are needed before pickup.', cta: 'Upload documents', urgent: true };
  if (needLicence) return { title: 'Upload your licence', note: 'Licence photos and a selfie are needed before pickup.', cta: 'Upload documents', urgent: true };
  if (needCoverage) return { title: 'Add your proof of coverage', note: idState === 'in_review' ? 'We have your licence. Proof of coverage is still needed before pickup.' : 'Your licence is approved. Proof of coverage is still needed before pickup.', cta: 'Add coverage', urgent: true };
  if (missing.includes('identity') && idState === 'in_review') return { title: 'We have your licence', note: 'Nothing more to send. We check it is you when we hand over the car.', cta: 'See documents' };
  if (missing.includes('coverage') && coverageWaiting) return { title: 'Your coverage is being checked', note: 'You sent your proof of coverage. We check it before pickup.', cta: 'See documents' };
  return null;
}

/** The Sign and pay step from the one rule (0750): one card, one button, the page that does both. */
export function signPayStep(b: BookingSummary | MyBooking, path: (s?: string) => string): NextStep | null {
  const s: SignPay = signPayOf(b as { sign_pay?: SignPay | null });
  const w = signPayWords(s);
  if (!w) return null;
  // signed with nothing due: nothing for the renter to do
  if (!signPayOpen(s)) return { title: w.title, note: w.left, href: path(), cta: w.cta };
  return { title: w.title, note: w.left, href: path('checkout'), cta: w.cta, urgent: true };
}

export function group(list: BookingSummary[], now = Date.now()) {
  const active = (b: BookingSummary) => ['requested', 'offered', 'pending_payment', 'confirmed'].includes(b.status);
  const current = list.filter((b) => b.status === 'on_rent');
  const upcoming = list.filter((b) => active(b)).sort((a, b) => a.pickup_at.localeCompare(b.pickup_at));
  const past = list.filter((b) => !active(b) && b.status !== 'on_rent');
  const nearest = current[0] ?? upcoming.find((b) => new Date(b.return_at).getTime() > now) ?? upcoming[0] ?? null;
  return { current, upcoming, past, nearest };
}

export interface Progress { label: string; done: boolean; href?: string }
export function progress(b: MyBooking): Progress[] {
  const after = (s: BookingStatus[]) => s.includes(b.status);
  const live: BookingStatus[] = ['confirmed', 'on_rent', 'returned', 'closed'];
  const path = (s = '') => bookingPath(b.booking_number, s);
  const sp = signPayOf(b);
  const renterSigned = sp.signed || (sp.step === 'none' && !!b.agreement?.signers.find((s) => s.role === 'renter')?.signed_at);
  const paid = b.payments.some((p) => p.purpose === 'booking_total' && p.status === 'succeeded');
  const missing = b.readiness?.missing ?? ['identity', 'coverage'];
  // REQ-1430: a step we are checking is not the renter's turn: the link shows only while something is still to send
  const needs = stillNeededOf(b);
  const toSend = (re: RegExp) => !needs || needs.items.some((i) => re.test(i.key) && (i.status === 'missing' || i.status === 'rejected'));
  return [
    { label: 'Request sent', done: true },
    { label: 'Offer approved', done: b.offer_approved_version !== null && after(['pending_payment', ...live]), href: b.status === 'offered' ? path('offer') : undefined },
    { label: 'Agreement signed', done: renterSigned || (after(live) && !awaitingSignature(b)), href: sp.step === 'sign' || sp.step === 'drivers' ? path('checkout') : undefined },
    { label: 'Paid', done: paid || after(live), href: sp.step === 'pay' ? path('checkout') : undefined },
    { label: 'Drivers verified', done: after(live) && !missing.includes('identity'), href: b.status === 'confirmed' && toSend(/^(licence|selfie):/) ? path('verify') : undefined },
    { label: 'Coverage confirmed', done: !!b.coverage_confirmed_at, href: b.status === 'confirmed' && toSend(/^coverage/) ? path('verify') : undefined },
    { label: 'Pickup', done: !!b.handed_over_at },
    { label: 'Return', done: !!b.checked_in_at },
    { label: 'Statement', done: b.status === 'closed' }
  ];
}

/** Changes from the request (or the previous offer version) to the current offer, as before and after. */
export function offerChanges(b: MyBooking): Array<{ label: string; before: string; after: string }> {
  const cur = b.offers.find((o) => o.version === b.current_offer_version) ?? b.offers[b.offers.length - 1];
  if (!cur) return [];
  const prev = b.offers.filter((o) => o.version < cur.version && o.status !== 'sent').pop();
  const req = b.request;
  const out: Array<{ label: string; before: string; after: string }> = [];
  const add = (label: string, before: string | null | undefined, after: string | null | undefined) => {
    if ((before ?? '') !== (after ?? '') && before) out.push({ label, before: before ?? '', after: after ?? '' });
  };
  const car = (v: { year: number | null; make: string; model: string } | null | undefined) => (v ? `${v.year ?? ''} ${v.make} ${v.model}`.trim() : '');
  if (prev) {
    add('Car', car(prev.vehicle), car(cur.vehicle));
    add('Pickup', when(prev.pickup_at), when(cur.pickup_at));
    add('Return', when(prev.return_at), when(cur.return_at));
    add('Total', money(prev.total_cents), money(cur.total_cents));
    add('Deposit (on the day of pickup)', money(prev.deposit_cents), money(cur.deposit_cents));
  } else {
    // a request that did not name a year did not change when the offer names one
    add('Car', car(req.vehicle), car(cur.vehicle && req.vehicle && !req.vehicle.year ? { ...cur.vehicle, year: null } : cur.vehicle));
    add('Pickup', req.pickup_at ? when(String(req.pickup_at)) : '', when(cur.pickup_at));
    add('Return', req.return_at ? when(String(req.return_at)) : '', when(cur.return_at));
    add('Pickup place', (req.pickup_place as string | null) ?? 'Our location', b.pickup_place ?? 'Our location');
    add('Return place', (req.return_place as string | null) ?? 'Our location', b.return_place ?? 'Our location');
  }
  return out;
}

