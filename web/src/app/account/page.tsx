import { SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { incidentHref } from '@/features/incident-cards/digital';
import { pageMeta } from '@/features/seo/meta';
import { getFleet, getSettings } from '@/lib/site';
import { renterStep } from '@/server/portal/next-step';
import { group, nextStep, bookingPath, progress } from '@/features/portal/status';
import { askNow, depositView, onPlan } from '@/features/portal/after-trip';
import { DepositCard } from '@/features/portal/AfterTripCards';
import { afterTrip, askedNow, currentUser, findBooking, myBookings, myTripPhotos, requireUser, reviewState } from '@/server/portal/data';
import { redirect } from 'next/navigation';
import { pendingToken } from '@/server/capture';
import { rpc } from '@/lib/db/repo';
import { when } from '@/features/agreement/model';
import { LinkedNotice } from '@/features/portal/LinkedNotice';
import { More, ChromePageHeader } from '@/features/portal/Chrome';
import { MyDiscounts } from '@/features/rewards/MyDiscounts';
import type { SavedDiscount } from '@/features/rewards/discounts';
import { PastTripCard, TripCard, TripHero, carTitle, ourAddress, tripPhoto } from '@/features/portal/trip';
import { placeText } from '@/features/portal/Blocks';
import { nextAction, stages, todos } from '@/features/portal/next-action';
import { NextActionPanel } from '@/features/portal/NextActionPanel';
import { StepTracker } from '@/features/portal/StepTracker';
import { EmptyState, PortalCard, PortalIcon } from '@/components/portal-ui';
import { licenceState, renterMissing } from '@/features/portal/LicenceNotice';
import { quickLinks } from '@/features/portal/quick-links';
import { SignPayCard } from '@/features/portal/SignPayCard';
import { stillNeededOf } from '@/features/portal/still-needed';
import { PerkHint } from '@/features/rewards/RewardsClient';
import { InstantHint } from '@/features/booking/BookChoice';
import { BookNowPopup } from '@/features/booking/BookNow';
import { instantPath } from '@/server/portal/book-now';
import { CheckinCard } from '@/features/checkins/CheckinCard';
import { renterCheckin } from '@/server/checkins';
import { OwedList } from '@/features/portal/OwedList';
import { homeOweRows, type RenterOwed } from '@/features/portal/owed';
import { LoyaltyCard } from '@/features/loyalty/LoyaltyCard';

type Links = { verified: boolean; new: Array<{ kind: string; detail: string | null; booking_number: string | null }>; driver_trips: Array<{ booking_number: string; status: string; pickup_at: string; return_at: string; vehicle_name: string; accepted: boolean }> };

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Your trips', path: '/account', noindex: true, description: 'Your CarmaCars bookings, offers, agreements and payments.' });

// The portal's front door (r27 portals): what to do now first (one sentence with the car, the time and the place, the
// one button, then Pay a balance, Extend, Message, Call), then the nearest trip with the car's photo and its clock, the
// other current and upcoming trips, then past trips with "Book again".
export default async function Account({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  // a browser that started a request without a sign-in (0090) sees what it made there; everything else needs the sign-in
  if (!(await currentUser()) && (await pendingToken())) redirect('/my-request');
  const user = await requireUser('/account');
  const [list, fleet, sp, links, photos, settings, codes] = await Promise.all([myBookings(user), getFleet(), searchParams,
    // earlier requests attached when the address was confirmed, and trips as an additional driver (migration 0040)
    rpc('server_my_account_links', { p_user: user.id }, { role: 'service_role' }).then((x) => x as unknown as Links).catch(() => null),
    myTripPhotos(user), getSettings().catch(() => null),
    // r40 (2423): every discount code the renter holds (points, tier, free day, referral, our team's), with its status
    rpc('server_my_discounts' as never, { p_user: user.id } as never, { role: 'service_role' }).then((x) => x as unknown as SavedDiscount[]).catch(() => [] as SavedDiscount[])]);
  // r40 (2421): Platinum's Any car, any time, remembered on this device for the car page
  const [anyCar, canInstant, owed] = await Promise.all([
    rpc('my_any_car' as never, {} as never, { role: 'authenticated', userId: user.id }).catch(() => null) as Promise<unknown> as Promise<{ any_car?: boolean; hours?: number } | null>,
    // r50 (3900): the hint that lets the car page offer Book instantly on this device
    rpc('server_instant_book_available' as never, { p_user: user.id } as never, { role: 'service_role' }).then((x) => x === true).catch(() => false),
    // 7526 (REQ-1346): charges after a trip and invoices of their own, each with its Pay
    rpc('renter_owed' as never, { p_by: user.id } as never, { role: 'service_role' }).then((x) => x as unknown as RenterOwed).catch(() => null)]);
  const cover = (slug: string | null) => fleet.find((c) => c.slug === slug)?.cover ?? null;
  const photo = (b: (typeof list)[number]) => tripPhoto(photos, b, cover(b.slug));
  const { current, upcoming, past, nearest } = group(list);
  const raw = nearest ? await findBooking(user, nearest.booking_number) : null;
  // REQ-1314: a payment plan asks only for what is due by now
  const trip = raw && raw.booking_type !== 'owner' && ['confirmed', 'on_rent', 'returned'].includes(raw.status) ? await afterTrip(user, raw.id) : null;
  const plan = trip?.plan ?? null;
  const full = raw ? onPlan(raw, plan) : null;
  const step = full ? await renterStep(full, user.id) : null;
  // REQ-1420: the pop-up on an open request that can become an offer by itself
  const bookNow = full?.status === 'requested' && !full.info_requests.some((q) => q.status === 'open') ? await instantPath(full.booking_number, user.id) : null;
  // what is still owing on the nearest trip after a change or a charge (tolls, damage, a late return: 0132), with Pay
  const open = full && ['confirmed', 'on_rent', 'returned'].includes(full.status) && !full.link_due
    ? Number(((await rpc('renter_balance', { p_booking: full.id, p_by: user.id }, { role: 'service_role' }).catch(() => null)) as unknown as { balance_cents?: number } | null)?.balance_cents ?? 0) : 0;
  const balance = askNow(open, plan);
  // r32: the licence, the proof of insurance and the card coverage checker, one tap each while the booking needs them
  const lic = full && ['requested', 'offered', 'pending_payment', 'confirmed', 'on_rent'].includes(full.status) ? await licenceState(full.id, user.id) : null;
  const quick = full ? quickLinks({ ...full, missing: full.readiness?.missing ?? null }, (renterMissing(lic)?.length ?? 0) > 0) : [];
  const addr = ourAddress(settings);
  // r40: no trip ahead: the latest complete rental not reviewed yet asks for its review
  const lastClosed = !full ? past.find((b) => b.status === 'closed' && b.booking_type !== 'owner') ?? null : null;
  const reviewDue = lastClosed ? await reviewState(user, lastClosed.id).then((r) => !r.review && !!r.can_review).catch(() => false) : false;
  const target = full ?? (reviewDue ? lastClosed : null);
  const tStep = full ? step : target ? nextStep(target) : null;
  // r40 "Do this next": the one action for the nearest trip, from its next step, what is still needed and the balance
  const now = target && tStep ? nextAction(target, tStep, { pickupPlace: placeText(target.pickup_place ?? addr, target.pickup_method, true), returnPlace: placeText(target.return_place ?? addr, target.return_method, false),
    balanceCents: balance, needs: stillNeededOf(target), reviewDue }) : null;
  const track = full ? stages(progress(full), full.status) : null;
  // REQ-1314: a deposit still on its way back from the last trip shows here, not only on that booking
  const lastBack = past.filter((b) => ['returned', 'closed'].includes(b.status) && b.booking_type !== 'owner').sort((x, y) => y.return_at.localeCompare(x.return_at)).slice(0, 3);
  const deps = (await Promise.all(lastBack.map(async (b) => ({ b, v: depositView((await afterTrip(user, b.id))?.deposit, b.status) })))).filter((x) => x.v && ['checking', 'late', 'held_back', 'sending'].includes(x.v.state));
  const depOpen = deps.find((x) => x.v?.state === 'late') ?? deps[0];
  const phone = settings?.phone_display ?? settings?.phone ?? null;
  const others = await askedNow(user, [...current, ...upcoming].filter((b) => b.id !== nearest?.id));
  // r50 (4000): the monthly check-in visit of a long rental (a suggestion, nothing to pay)
  const checkin = full && ['confirmed', 'on_rent'].includes(full.status) ? await renterCheckin(user.id, full.booking_number) : null;
  return (
    <>
      <InstantHint on={canInstant} />
      {full && bookNow && <BookNowPopup number={full.booking_number} path={bookNow} car={carTitle(full)} />}
      {anyCar && <PerkHint anyCar={!!anyCar.any_car} hours={anyCar.hours ?? 4} />}
      {sp.welcome && <p className="alert alert--ok" role="status"><span className="alert__title">Account created</span><span>You are signed in.</span></p>}
      {sp.password && <p className="alert alert--ok" role="status"><span className="alert__title">Password saved</span><span>You are signed in with your new password.</span></p>}
      {links && links.new.length > 0 && <LinkedNotice bookings={links.new.filter((l) => l.kind === 'booking').map((l) => l.booking_number ?? '')} drivers={links.new.filter((l) => l.kind === 'driver').length} />}
      <ChromePageHeader title="Your trips" purpose={list.length ? 'Your next trip first, with what to do next. Then your other trips.' : undefined}
        action={list.length ? <Link prefetch={false} className="btn btn--ghost btn--sm" href="/cars"><PortalIcon name="car" size={18} />Book a car</Link> : undefined} />
      {!list.length ? (
        <EmptyState title="No trips yet" testId="trips-empty" action={<Link prefetch={false} className="btn btn--primary" href="/cars">Find a car<PortalIcon name="arrow" size={18} /></Link>}>
          <p>Pick a car and dates and send a request. Nothing is charged until you approve an offer.</p>
        </EmptyState>
      ) : (
        <div className="pu-home">
          {now && <NextActionPanel a={now} testId="next-step" titleId="now-renter"
            extra={<>{phone && full && ['confirmed', 'on_rent'].includes(full.status) ? <a className="btn now__btn" href={`tel:${settings?.phone ?? phone}`} data-testid="now-call">Call us</a> : null}
              {/* 1150: the digital incident card of the trip in progress */}
              {full?.status === 'on_rent' ? <Link prefetch={false} className="btn now__btn" href={incidentHref(full.booking_number)} data-testid="now-incident-card">Incident card</Link> : null}</>} />}
          <OwedList rows={homeOweRows(owed)} />
          {/* r40: one place for the to-dos: the stages, then what is still needed (1203) and the quick links (r32), one small button each */}
          {full && track && ['requested', 'offered', 'pending_payment', 'confirmed', 'on_rent'].includes(full.status) && (
            <PortalCard id="pt-track" title="Your rental, step by step" testId="trip-steps"><StepTracker number={full.booking_number} stages={track} todos={todos(full.booking_number, stillNeededOf(full), quick)} /></PortalCard>
          )}
          {depOpen?.v && <DepositCard v={depOpen.v} number={depOpen.b.booking_number} href={bookingPath(depOpen.b.booking_number)} />}
          {full && checkin?.on && <CheckinCard s={checkin} number={full.booking_number} />}
          {/* r33: every other trip still to sign or pay, one card each (the nearest one's is the card above) */}
          {others.map((b) => <SignPayCard key={`sp-${b.id}`} quiet b={b} testId={`sign-pay-${b.booking_number}`} label={`${carTitle(b)}, ${b.booking_number}`} />)}
          {full && <TripHero b={full} photo={photo(full)} titleAs="h2" settings={settings} href={bookingPath(full.booking_number)} deposit={trip ? depositView(trip.deposit, full.status) : undefined} />}
          {others.length > 0 && (
            <section className="stack" aria-labelledby="pt-more-trips">
              <h2 className="pu-section-title" id="pt-more-trips">{current.length + upcoming.length > 1 && current.some((b) => b.id !== nearest?.id) ? 'Current and upcoming' : 'Upcoming'}</h2>
              <ul className="pu-trips pu-trips--grid">{others.map((b) => <TripCard key={b.id} b={b} photo={photo(b)} />)}</ul>
            </section>
          )}
          {/* past trips fold away once there are other trips to show (portal cleanup, October 23, 2026) */}
          {past.length > 0 && (current.length + upcoming.length ? (
            <section className="stack" aria-labelledby="pt-Past"><More summary={<span id="pt-Past">Past trips ({past.length})</span>} testId="past-trips">
              <SortBar list="renter-trips" rows={past} /><ul className="pu-trips pu-trips--grid"><SortedItems list="renter-trips" rows={past}>{(b) => <PastTripCard key={b.id} b={b} photo={photo(b)} />}</SortedItems></ul></More></section>
          ) : (
            <section className="stack" aria-labelledby="pt-Past">
              <h2 className="pu-section-title" id="pt-Past">Past trips</h2>
              <SortBar list="renter-trips" rows={past} /><ul className="pu-trips pu-trips--grid"><SortedItems list="renter-trips" rows={past}>{(b) => <PastTripCard key={b.id} b={b} photo={photo(b)} />}</SortedItems></ul>
            </section>
          ))}
        </div>
      )}
      <More summary="Rewards and discount codes" testId="account-rewards-more"><LoyaltyCard userId={user.id} trips={list.filter((b) => b.status === 'closed' && b.booking_type !== 'owner').length} /><MyDiscounts list={codes} compact /></More>
      {links && links.driver_trips.length > 0 && (
        <section className="stack" aria-labelledby="pt-driver-trips" data-testid="driver-trips">
          <h2 className="pu-section-title" id="pt-driver-trips">Trips where you are a driver</h2>
          <ul className="pu-trips pu-trips--grid">{newestFirst(links.driver_trips, 'pickup_at').map((d) => <li key={d.booking_number} className="pu-panel"><b>{d.vehicle_name}</b><p className="small">{when(d.pickup_at)} to {when(d.return_at)} · booking {d.booking_number}</p><p className="small muted">{d.accepted ? 'You accepted the agreement.' : 'Use the link in your email from CarmaCars to accept the agreement before pickup.'}</p><p><Link prefetch={false} className="link small" href={incidentHref(d.booking_number)} data-testid={`driver-incident-${d.booking_number}`}>Incident card</Link></p></li>)}</ul>
        </section>
      )}
    </>
  );
}
