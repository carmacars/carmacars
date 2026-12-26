import { renterDone } from '@/features/handover/reading';
import { pageMeta } from '@/features/seo/meta';
import { myBooking } from '@/server/portal/data';
import { licenceState } from '@/features/portal/LicenceNotice';
import { bookingPath } from '@/features/portal/status';
import { Back } from '@/features/portal/Blocks';
import { HandoverOneScreen } from '@/features/handover/HandoverOneScreen';
import Link from '@/components/Link';
import { pickupNotRecorded, selfPickupOffered } from '@/features/returns/claim';
import { stepsOf } from '@/features/handover/steps';
import { rpc } from '@/lib/db/repo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Check in', path: '/account/bookings', noindex: true, description: 'Check the car in yourself at pickup.' });

// 0545: the renter's own check-in at pickup: one screen, many photos at once with the suggested angles, km, fuel and
// the time. Recorded at once when the booking is ready to go out; otherwise a team member confirms it.
export default async function SelfPickup({ params }: { params: Promise<{ number: string }> }) {
  const { b, user } = await myBooking((await params).number, 'pickup');
  // before the offer is approved, and once the car is back or the booking has ended, there is nothing to check in
  if (!selfPickupOffered(b.status)) return (
    <div className="stack" data-testid="self-pickup-closed">
      <p><Back href={bookingPath(b.booking_number)}>Booking {b.booking_number}</Back></p>
      <h1 className="d2">Check in your car</h1>
      <p className="alert alert--info" role="note"><span>{['requested', 'offered'].includes(b.status) ? 'Check-in opens once you approve your offer.' : 'Check-in is closed for this booking.'} <Link prefetch={false} className="link" href={bookingPath(b.booking_number)}>Back to your booking</Link></span></p>
    </div>
  );
  // REQ-1433: one check-in from the renter; while the team holds it, or once it is applied, the form is not asked again
  const held = (await rpc('server_renter_carry_source' as never, { p_by: user.id, p_booking: b.id } as never, { role: 'service_role', skipViewAs: true }).catch(() => null) as { held?: string } | null)?.held;
  if (held) return (
    <div className="stack" data-testid="self-pickup-held">
      <p><Back href={bookingPath(b.booking_number)}>Booking {b.booking_number}</Back></p>
      <h1 className="d2">Check in your car</h1>
      <p className="alert alert--ok" role="status" data-testid="os-pickup-done"><span>{renterDone(held)}</span></p>
    </div>
  );
  // 7591 (REQ-955): the Admin's guided steps, or the standard list
  const steps = stepsOf(await rpc('server_guided_steps' as never, {} as never, { role: 'service_role', skipViewAs: true }).catch(() => null));
  // REQ-1433: a licence and selfie already given are not asked for again here
  const me = (await licenceState(b.id, user.id).catch(() => null))?.drivers.find((d) => d.role === 'renter');
  const identityKnown = !!me && ['approved', 'submitted'].includes(me.licence.licence_front ?? '') && ['approved', 'submitted'].includes(me.licence.selfie ?? '');
  const signed = b.agreement?.status === 'signed' || b.agreement?.status === 'completed';
  return (
    <div className="stack" data-testid="self-pickup" data-guide="self-pickup">
      <p><Back href={bookingPath(b.booking_number)}>Booking {b.booking_number}</Back></p>
      <h1 className="d2">Check in your car</h1>
      <p>Take the photos yourself when you get the car: pick them all at once from your camera roll. We add ours if anything is missing.</p>
      {!signed && b.status !== 'on_rent' && <p className="alert alert--warn" role="status"><span>Sign the rental agreement first: <Link prefetch={false} className="link" href={bookingPath(b.booking_number, 'checkout')}>sign now</Link>.</span></p>}
      {pickupNotRecorded(b) && <p className="alert alert--info" role="note" data-testid="self-pickup-late"><span>Your pickup time has passed. You can still check in here. Returning the car? <Link prefetch={false} className="link" href={bookingPath(b.booking_number, 'returned')}>Return it here</Link>.</span></p>}
      {b.status === 'on_rent' && <p className="pt-ok" role="status">Your trip has started. You can still add your check-in photos, km and fuel here: they join the pickup report.</p>}
      <HandoverOneScreen booking={b.id} number={b.booking_number} kind="pickup" who="renter" steps={steps} identityKnown={identityKnown} />
    </div>
  );
}
