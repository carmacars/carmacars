import Link from '@/components/Link';
import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { rpc } from '@/lib/db/repo';
import { getFacts, getSettings } from '@/lib/site';
import { ourPlace } from '@/features/portal/our-place';
import { ourAddress } from '@/features/portal/trip';
import { when } from '@/features/agreement/model';
import { rentalDays } from '@/lib/rental-days';
import { bookingPath, carName, offerChanges } from '@/features/portal/status';
import { Back, Dl, PriceBreakdown, placeText } from '@/features/portal/Blocks';
import { Countdown } from '@/features/portal/Countdown';
import { OfferActions } from '@/features/portal/OfferActions';
import { AskReopen } from '@/features/portal/AskReopen';
import { OFFER_PICKUP_PASSED, closedOffer, offerLapsed, pickupPassed } from '@/features/offers/pickup-passed';
import { PLAN_LINE_TYPES } from '@/features/offers/model';
import { PlanCovers } from '@/features/protection/PlanCovers';
import { LicenceNotice, licenceState, renterMissing } from '@/features/portal/LicenceNotice';
import { myBooking } from '@/server/portal/data';
import { cardPaymentsOn } from '@/server/card-provider';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Review your offer', path: '/account/bookings', noindex: true, description: 'Review the offer for your booking request: price, changes and expiry.' });

// Review the offer (02 section 4): the current version, what changed as before and after, the price,
// the time left, and the rule that an offer does not hold the car.
export default async function OfferPage({ params }: { params: Promise<{ number: string }> }) {
  const { b, user } = await myBooking((await params).number, 'offer');
  const missing = renterMissing(await licenceState(b.id, user.id));
  if (b.status === 'pending_payment') redirect(bookingPath(b.booking_number, 'checkout'));
  const o = b.offers.find((x) => x.version === b.current_offer_version);
  // 0262: the deposit with a debit or prepaid card, once the booking takes one
  const debitDeposit = (await rpc('server_booking_debit_deposit', { p_booking: b.id }, { role: 'service_role' }).catch(() => null)) as number | null;
  // r48 part 2 (3052): by e-Transfer or cash the deposit is a multiple (2x by default), said before the renter accepts
  const depState = (await rpc('server_booking_deposit_options', { p_booking: b.id }, { role: 'service_role' }).catch(() => null)) as unknown as { card_cents: number; offline_cents: number } | null;
  const offlineDeposit = depState && depState.offline_cents !== depState.card_cents ? depState.offline_cents : null;
  // hotfix 3650: card payments paused: the offer says it is paid by e-Transfer (the deposit by e-Transfer or cash)
  const cardOff = !(await cardPaymentsOn());
  const f = await getFacts();
  const addr = ourAddress(await getSettings());
  const c = (f as unknown as { cancellation?: { grace_bps: number; early_bps: number; mid_bps: number; late_bps: number; grace_hours: number; early_hours: number; late_hours: number } }).cancellation;
  const pc = (bps: number) => `${bps / 100}%`;
  const tiers = c ? [
    `Within ${c.grace_hours} hours of booking, and ${c.early_hours} hours or more before pickup: ${pc(c.grace_bps)} back`,
    `${c.early_hours} hours or more before pickup: ${pc(c.early_bps)} back`,
    `${c.late_hours} to ${c.early_hours} hours before pickup: ${pc(c.mid_bps)} back`,
    `Less than ${c.late_hours} hours before pickup: ${c.late_bps ? pc(c.late_bps) : 'no refund'}`
  ] : [];
  const lapsed = offerLapsed(b);
  if (lapsed || b.status !== 'offered' || !o || o.status !== 'sent') {
    const gone = closedOffer(lapsed ? { ...b, status: 'expired' } : b);
    const ended = lapsed || b.status === 'expired';
    return (
      <>
        <Back href={bookingPath(b.booking_number)}>Booking {b.booking_number}</Back>
        <h1 className="d2">{gone.title}</h1>
        <div className="pt-card pt-card--next">
          <p>{gone.text}</p>
          {ended && <AskReopen number={b.booking_number} needPickup={pickupPassed(b.pickup_at)} />}
          <p><Link prefetch={false} className={`btn ${ended ? 'btn--ghost' : 'btn--primary'}`} href={bookingPath(b.booking_number)}>Back to the booking</Link></p>
        </div>
      </>
    );
  }
  const changes = offerChanges(b);
  const past = pickupPassed(o.pickup_at);
  const lines = (o.line_items ?? []).filter((l) => l.amount_cents !== 0 || l.charge_type === 'rental_charge');
  const substituted = o.vehicle && b.request.vehicle && `${o.vehicle.make} ${o.vehicle.model}` !== `${b.request.vehicle.make} ${b.request.vehicle.model}`;
  return (
    <>
      <Back href={bookingPath(b.booking_number)}>Booking {b.booking_number}</Back>
      {o.expires_at && <Countdown until={o.expires_at} label={`Offer open until ${when(o.expires_at)}`} />}
      <div className="pt-split">
        <div className="stack-lg">
          <header className="stack">
            <p className="pt-kicker">Offer, version {o.version}</p>
            <h1 className="d2">Your offer for the {o.vehicle ? `${o.vehicle.year ? `${o.vehicle.year} ` : ''}${o.vehicle.make} ${o.vehicle.model}` : carName(b)}</h1>
          </header>
          {past && <p className="alert alert--warn" role="note" data-testid="offer-pickup-past"><span className="alert__title">{OFFER_PICKUP_PASSED.title}</span><span>{OFFER_PICKUP_PASSED.text}</span></p>}
          <p className="pt-note" data-testid="offer-hold-rule"><b>The car is yours once your payment is in. First to pay gets it.</b> Approve, sign and pay before pickup. If someone else pays for it first, we will offer you another.</p>
          {o.message && <section className="pt-card" aria-labelledby="pt-msg"><h2 className="d4" id="pt-msg">Message from our team</h2><p>{o.message}</p></section>}
          {changes.length > 0 && (
            <section className="pt-card" aria-labelledby="pt-chg" data-testid="offer-changes"><h2 className="d4" id="pt-chg">What changed from your {b.offers.length > 1 ? 'last offer' : 'request'}</h2>
              <ul className="pt-changes">{changes.map((c) => <li key={c.label}><span className="small muted">{c.label}</span><span><del>{c.before}</del> <span className="vh">changed to</span> <ins>{c.after}</ins></span></li>)}</ul>
              {substituted && <p className="small">We offer a similar car because the one you asked for is not available.</p>}
            </section>
          )}
          <LicenceNotice number={b.booking_number} missing={missing} when="offer" buttonBelow />
          <section className="pt-card" aria-labelledby="pt-trip"><h2 className="d4" id="pt-trip">Trip</h2>
            <Dl rows={[
              ['Pickup', `${when(o.pickup_at)}, ${placeText(ourPlace(b.pickup_place, addr), b.pickup_method, true)}`],
              ['Return', `${when(o.return_at)}, ${placeText(ourPlace(b.return_place, addr), b.return_method, false)}`],
              ['Length', rentalDays(o.billable_days, o.pickup_at, o.return_at)],
              ['Rate', b.booking_type === 'non_refundable' ? 'Non-refundable (10% off the rental charge)' : 'Standard: cancel under our policy'],
              ...(cardOff ? [['How you pay', 'By Interac e-Transfer after you accept and sign: the email, the message and the exact amounts are on the next page'] as [string, string]] : []),
              ['Kilometres', b.km_allowance_total ? `${b.km_allowance_total} km included, then ${money(b.overage_cents_per_km, { cents: true })} per km` : '']
            ]} />
          </section>
          <section className="pt-card" aria-labelledby="pt-cancel"><h2 className="d4" id="pt-cancel">If you cancel</h2>
            {b.booking_type === 'non_refundable' ? <p>This booking is non-refundable once confirmed.</p>
              : <><ul>{tiers.map((t) => <li key={t}>{t}</li>)}</ul><p className="small"><Link prefetch={false} className="link" href="/cancellation-policy">Cancellation policy</Link></p></>}
          </section>
        </div>
        <aside className="pt-split__aside stack-lg">
          <section className="pt-card" aria-labelledby="pt-price"><h2 className="d4" id="pt-price">Price</h2>
            <PriceBreakdown lines={lines} hst={o.hst_cents} total={o.renter_due_cents} totalLabel="Total due at booking" insurer={o.insurer_share_cents || undefined}
              depositNote={cardOff ? `Refundable deposit of ${money(depState?.offline_cents ?? o.deposit_cents)} by e-Transfer or cash, given back the same way.`
                : o.deposit_cents ? `Refundable deposit of ${money(o.deposit_cents)} is a hold on the day of pickup, not today.${offlineDeposit ? ` By e-Transfer, cash or debit: ${money(offlineDeposit)}.` : debitDeposit ? ` With a debit or prepaid card: ${money(debitDeposit)}.` : ''}` : undefined} />
            {lines.some((l) => PLAN_LINE_TYPES.includes(l.charge_type)) && <p className="small"><PlanCovers /></p>}
            <OfferActions number={b.booking_number} version={o.version} licenceMissing={!!missing?.length} pickupPast={past} />
          </section>
        </aside>
      </div>
    </>
  );
}
