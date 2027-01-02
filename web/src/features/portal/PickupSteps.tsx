import { stop } from '@/lib/clock';
import Link from '@/components/Link';
import { PortalCard } from '@/components/portal-ui';
import { when } from '@/features/agreement/model';
import { money } from '@/lib/format';
import { mapLink } from './trip-model';
import { bookingPath } from './status';
import type { BookingSummary } from './types';

/** REQ-1475 (CC-11053, CC-11018): one card that says where to go, who is there, which car it is, how the check-in goes, and the one
 *  return time the price covers. Shown from the confirmation until the pickup. */
export function PickupSteps({ b, place, tel, phone, late }: { b: BookingSummary; place: string | null; tel: string | null; phone: string | null;
  /** the booking's own late-return terms, the ones the return is billed with (app.booking_fee_term) */ late?: { grace_minutes: number | null; fee_cents: number | null } | null }) {
  const brought = b.pickup_method === 'delivery';
  const map = mapLink(place);
  return (
    <PortalCard id="pt-pickup" title="How pickup works" testId="pickup-steps">
      <ul className="pt-list">
        {place && <li><b>{brought ? 'We bring the car to' : 'Go to'}</b> {map ? <a className="link" href={map} target="_blank" rel="noreferrer">{place}</a> : place}, {stop(when(b.pickup_at))}</li>}
        <li><b>Who is there</b> Our team meets you at the car.{phone && tel ? <> Cannot see us? Call <a className="link" href={`tel:${tel}`}>{phone}</a>.</> : null}</li>
        <li><b>Your car</b> {[b.vehicle_colour, b.vehicle_year, b.vehicle_make, b.vehicle_model].filter(Boolean).join(' ')}{b.vehicle_plate ? `, plate ${b.vehicle_plate}` : ''}.</li>
        <li><b>Check in</b> Show your licence, then take your photos of the car with <Link prefetch={false} className="link" href={bookingPath(b.booking_number, 'pickup')}>Check in yourself</Link>, or we take them with you.</li>
        <li><b>Return by</b> {stop(when(b.return_at))} Your price covers the car until then. To keep it longer, extend before that time.</li>
        {late && late.grace_minutes !== null && <li><b>Late return</b> Later than {late.grace_minutes} minutes, each extra day or part day is charged{late.fee_cents ? <>, plus a late fee of {money(late.fee_cents, { cents: true })} per started hour</> : null}.</li>}
      </ul>
    </PortalCard>
  );
}
