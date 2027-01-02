import type { CSSProperties } from 'react';
import Link from '@/components/Link';
import './booking-summary.css';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';

// The top of a booking (admin portal design, October 25, 2026): where the booking is on its way from request to closed,
// drawn as a line of seven steps, and the four facts staff look for first (the dates, the days, the total, who pays).
// The steps are a picture of the status badge beside the booking number, which says the same in words, so the line is
// hidden from screen readers and its step names are drawn by the stylesheet (admin-ui.css). Nothing is worked out here.

export const STEPS: Array<[string, string]> = [
  ['requested', 'Request'], ['offered', 'Offer'], ['pending_payment', 'Accepted, payment due'], ['confirmed', 'Confirmed'], ['on_rent', 'On trip'], ['returned', 'Returned'], ['closed', 'Closed']
];

/** The step the status is at, or -1 for a booking off the way (cancelled, expired, declined, no-show). */
export const stepOf = (status: string) => STEPS.findIndex(([s]) => s === status);

const BILL: Record<string, string> = { renter: 'The renter', insurer: 'The insurer', split: 'Renter and insurer' };

/** REQ-818: shown to every role at the top of the booking page, with the car, the renter and the places; the
 *  total only where the viewer sees money (totalCents null hides it). */
export function BookingSummary({ status, pickupAt, returnAt, days, totalCents, billTo, car = null, renter = null, pickupPlace = null, returnPlace = null }: { status: string; pickupAt: string; returnAt: string; days: number; totalCents: number | null; billTo: string;
  car?: { name: string; href: string | null } | null; renter?: string | null; pickupPlace?: string | null; returnPlace?: string | null }) {
  const at = stepOf(status);
  return (
    <section className="adm-bsum" aria-label="This booking at a glance" data-testid="booking-summary">
      {at >= 0 && (
        <ol className="adm-steps-line" aria-hidden="true" style={{ '--at': at } as CSSProperties}>
          {STEPS.map(([s, l], i) => <li key={s} data-label={l} className={i < at ? 'is-done' : i === at ? 'is-now' : undefined} />)}
        </ol>
      )}
      <dl className="adm-bsum__facts">
        <div className="adm-bsum__when"><dt>Pickup to return</dt><dd>{when(pickupAt)} <span className="adm-bsum__arrow" aria-hidden="true">&rarr;</span><span className="vh"> to </span> {when(returnAt)}
          {(pickupPlace || returnPlace) && <span className="adm-bsum__place small" data-testid="booking-summary-places">{pickupPlace === returnPlace ? pickupPlace : `${pickupPlace ?? ''} to ${returnPlace ?? ''}`}</span>}</dd></div>
        {car && <div><dt>Car</dt><dd>{car.href ? <Link prefetch={false} className="link" href={car.href}>{car.name}</Link> : car.name}</dd></div>}
        {renter && <div><dt>Renter</dt><dd>{renter}</dd></div>}
        <div><dt>Days</dt><dd>{days}</dd></div>
        {totalCents !== null && <div><dt>Total at booking</dt><dd>{money(Number(totalCents), { cents: true })}</dd></div>}
        <div><dt>Bill to</dt><dd>{BILL[billTo] ?? billTo.replace(/_/g, ' ')}</dd></div>
      </dl>
    </section>
  );
}
