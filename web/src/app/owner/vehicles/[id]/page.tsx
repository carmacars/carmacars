import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { money, pct } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { Back, Dl } from '@/features/portal/Blocks';
import { Tabs } from '@/features/admin/ui';
import { BlocksCarPhoto, day, InvoiceRows, OwnerBookingRow } from '@/features/owner/Blocks';
import { BuyoutForm, ExitNoticeForm, OwnerPlateForm, type ExitTerms } from '@/features/owner/OwnerForms';
import { buyoutStatus, type BuyoutRow } from '@/features/owner/buyout';
import { plateMissing } from '@/features/vehicles/plate';
import { OwnerUpload, type UploadKind } from '@/features/owner/OwnerUpload';
import { MODE_LABEL, ONBOARDING_STATUS, TRACKER_LATER } from '@/features/owner/types';
import { ownerView, requireOwner } from '@/server/owner/data';
import { amountText, upcoming, viewOf } from '@/features/owner/insights';
import { OwnerMonths } from '@/features/owner/OwnerMonths';
import { Timeline, TimelineItem } from '@/components/portal-ui';
import { door } from '@/server/door';
import { ListingCapture, type Capture } from '@/features/listing/ListingCapture';
import { ListingSteps, type Progress, type Steps } from '@/features/listing/ListingProgress';
import { StartListing } from '@/features/listing/StartListing';
import { ServiceHistory } from '@/features/maintenance/OwnerHistory';
import type { OwnerHistory } from '@/features/maintenance/model';
import { rpc } from '@/lib/db/repo';
import { OwnerCarLocation, OwnerTrackerEvents } from '@/features/tracking/CarLocation';
import type { OwnerEvent } from '@/features/tracking/events';
import type { OwnerLoc } from '@/features/tracking/location';
import { OwnerTermsHistory } from '@/features/owner-billing/OwnerTerms';
import type { CarTermsData } from '@/features/owner-billing/terms-shared';
import { OwnerHandoffs } from '@/features/handover/OwnerHandoffs';
import { OnboardingChecklist } from '@/features/onboarding/OnboardingChecklist';
import { OnboardingPhotos } from '@/features/onboarding/OnboardingPhotos';
import { onboardingData } from '@/server/onboarding';
import { StageTracker } from '@/features/owner-stages/StageTracker';
import { UPLOAD_TEXT, uploadKinds, type Stages } from '@/features/owner-stages/model';
import { PriceLimitsForm } from '@/features/rates/PriceLimits';
import type { PriceLimitsData } from '@/features/rates/price-limits';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Vehicle', path: '/owner/vehicles', noindex: true, description: 'One of your vehicles: status, fees, bookings and leaving.' });

const EXIT_ALLOWED = ['ready_to_list', 'available', 'on_rent', 'cleaning', 'out_of_service'];

export default async function OwnerVehicle({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ user, home }, { id }, sp] = await Promise.all([requireOwner('/owner/vehicles'), params, searchParams]);
  const v = home.vehicles.find((x) => x.vehicle_id === id);
  if (!v) notFound();
  const view = await ownerView(user, home, { months: 12 });
  const bookings = view.bookings.filter((b) => b.vehicle_id === id);
  const live = view.live[id]!;
  const soon = upcoming(bookings, new Date(), 5);
  // r48 (3041): where the car is and its trips, the location only (the database checks the car is this owner's)
  const loc = enrolled0(v.status) ? await door<OwnerLoc>(user.id, 'ops_read', 'owner_car_location', { vehicle: id }).catch(() => null) : null;
  const locAt = new Date().getTime();
  // 3320: the tracker's events on this car (the event and the place only), once the car has a tracker
  const trackerEvents = loc?.tracker ? await door<{ days: number; events: OwnerEvent[] }>(user.id, 'ops_read', 'owner_tracker_events', { vehicle: id }).catch(() => null) : null;
  const enrolled = live.key !== 'onboarding';
  const exit = home.exits.find((x) => x.vehicle_id === id && x.status === 'notice');
  // REQ-172 (5322): the exit terms in force and this car's buyout requests
  const leaving = await door<{ terms: ExitTerms; buyouts: BuyoutRow[] }>(user.id, 'ops_read', 'owner_buyouts', { vehicle_id: id }).catch(() => null);
  const exitTerms: ExitTerms = leaving?.terms ?? { exit_notice_months: 2, free_retransfer_months: 6, buyout_premium_bps: 1000 };
  const buyout = leaving?.buyouts.find((b) => b.status === 'offered' || b.status === 'accepted') ?? null;
  // the car's listing: photos and progress while one is open (an owner's listing is reviewed by staff)
  const listable = !['exited', 'total_loss', 'declined'].includes(v.status) && v.management_mode !== 'turo_only';
  const current = listable ? await door<{ intake_id: string; state: string; open: boolean } | null>(user.id, 'ops_read', 'listing_current', { vehicle: id }).catch(() => null) : null;
  const [cap, prog, steps] = current?.open
    ? await Promise.all([door<Capture>(user.id, 'ops_read', 'listing_capture', { intake: current.intake_id }), door<Record<string, Progress>>(user.id, 'ops_read', 'listing_progress', { intake: current.intake_id }),
      door<Steps>(user.id, 'ops_read', 'listing_steps', { intake: current.intake_id }).catch(() => null)])
    : [null, null, null];
  // the car's service history (0089), read only, while the car is with us
  const service = !['declined', 'exited', 'total_loss'].includes(v.status) ? await door<OwnerHistory>(user.id, 'ops_read', 'maint_owner', { vehicle_id: id }).catch(() => null) : null;
  // the car's terms over time and the notices (0135)
  // 0710: a fleet supplier's car: its lease (tier, a month, next payment), the ownership copy only, no fees or invoices
  const fleetCar = home.fleet_supplier ? home.fleet_lease?.cars.find((c) => c.vehicle_id === id) ?? null : null;
  // r34: the one Onboarding checklist and the car's onboarding photos (replace or remove one)
  const [ob, stages] = v.checklist ? await Promise.all([onboardingData(user.id, 'ops_read', { owner_id: home.owner.id, vehicle_id: id }),
    // r50 (4511): this car's steps, the one thing to do now, and the documents its route asks for
    home.fleet_supplier ? Promise.resolve(null) : door<Stages>(user.id, 'ops_read', 'owner_stages', { vehicle_id: id }).catch(() => null)]) : [null, null];
  const track = stages?.cars.find((c) => c.vehicle_id === id) ?? null;
  const kinds = track ? uploadKinds(track).filter((k) => UPLOAD_TEXT[k]) : [];
  // received: the step's item says so, or a photo of it is on file (the new permit has no item of its own once sent)
  const docState = (k: string) => (track?.stages.flatMap((x) => x.items).find((i) => i.kind === k)?.done ?? false) || !!ob?.photos.some((p) => p.vehicle_id === id && p.kind === k && p.review_status !== 'rejected');
  // 1205: the lowest and highest daily rate for this car (empty: the owner's limits for every car, or none)
  const limits = fleetCar ? null : ((await rpc('server_owner_price_limits', { p_by: user.id }, { role: 'service_role' }).catch(() => null)) as unknown as PriceLimitsData | null);
  const carLimits = limits?.cars.find((c) => c.vehicle_id === id) ?? null;
  const terms = fleetCar ? null : ((await rpc('server_owner_car_terms', { p_by: user.id }, { role: 'service_role' }).catch(() => null)) as unknown as CarTermsData | null)?.cars.find((c) => c.vehicle_id === id) ?? null;
  // REQ-141 (5212): the plate, once the car is registered; needed before it is listed or handed over. REQ-474: first only
  // when the car is at that point; before then it sits under the documents, so it is not the first thing asked of a new owner
  const plateNow = !track || ['fleet_policy', 'inspection', 'listed'].includes(track.stage ?? 'listed');
  const plate = plateMissing(v.plate) && !['exited', 'total_loss', 'declined'].includes(v.status) ? (

            <section className="pt-card stack" id="plate" aria-labelledby="ow-plate-h" data-testid="owner-plate-step"><h2 className="d4" id="ow-plate-h">Add the plate</h2>
              <p className="small">Once your car is registered, add its plate here. We need it before the car is listed on the website or handed to a renter.</p>
              <OwnerPlateForm vehicleId={id} />
            </section>
  ) : null;
  const P = `/owner/vehicles/${id}`;
  const tab = sp.tab === 'bookings' || sp.tab === 'terms' || (sp.tab === 'location' && loc) ? sp.tab : 'car';
  return (
    <>
      <Back href="/owner/vehicles">Cars</Back>
      <header className="ow-car-hero" data-testid="vehicle-hero">
        <div className="ow-car-hero__media"><BlocksCarPhoto photo={view.photo[id]} name={v.name} eager /><span className={`pu-pill pu-pill--${live.tone}`} data-testid="vehicle-live">{live.label}</span></div>
        <div className="ow-car-hero__text">
          <p className="pt-kicker">{plateMissing(v.plate) ? 'Plate to come' : v.plate} · {MODE_LABEL[v.management_mode] ?? v.management_mode}</p><h1 className="d2">{v.name}</h1>
          {v.onboarding_status && v.onboarding_status !== 'enrolled' && <p><span className="badge badge--outline">{ONBOARDING_STATUS[v.onboarding_status]}</span></p>}
        </div>
      </header>
      <Tabs label="This car" current={`${P}?tab=${tab}`} items={[[`${P}?tab=car`, 'Car'], [`${P}?tab=bookings`, 'Bookings'], ...(loc ? [[`${P}?tab=location`, 'Location'] as [string, string]] : []), [`${P}?tab=terms`, 'Terms and leaving']]} />
      <div className="stack-lg">
        {tab === 'car' && <>
          {plateNow && plate}
          {track && <StageTracker data={stages} only={id} base="/owner" refresh={[`/owner/vehicles/${id}`]} title="Your car's steps" />}
          {!track && v.checklist && ob && <OnboardingChecklist data={ob.overview} only={id} title="Onboarding" />}
          {track && kinds.length > 0 && (
            <section className="pt-card stack" id="documents" aria-labelledby="ow-docs" data-testid="owner-stage-uploads" data-guide="owner-stage-uploads"><h2 className="d4" id="ow-docs">Your documents</h2>
              <p className="small muted">What your car&apos;s route asks for. Take photos with your phone or choose a PDF; we check each one.</p>
              <div className="pt-uploads">{kinds.map((k) => <OwnerUpload key={k} vehicleId={id} kind={k as UploadKind} title={UPLOAD_TEXT[k]!.title} hint={UPLOAD_TEXT[k]!.hint} done={docState(k)} />)}</div>
            </section>
          )}
          {!plateNow && plate}
          {v.checklist && v.status === 'onboarding' && !track && (
            <section className="pt-card stack" aria-labelledby="ow-up"><h2 className="d4" id="ow-up">Add photos</h2>
              <div className="pt-uploads">
                <OwnerUpload vehicleId={id} kind="ownership_permit" title="Ownership permit" hint="Both sides, flat and readable. Photos or a PDF." done={v.checklist.some((c) => c.code === 'documents' && c.status === 'done')} />
                {!home.fleet_supplier && <>
                <OwnerUpload vehicleId={id} kind="finance_party_permission" title="Lender or lessor permission" hint="If your vehicle is financed or leased: their written permission." done={false} />
                <OwnerUpload vehicleId={id} kind="owner_insurance_proof" title="Your insurance" hint="Your current insurance card. Keep your insurance until we confirm in writing." done={false} /></>}
              </div>
              {v.estimate_cents !== null && !home.fleet_supplier && <p className="small muted">Registry and inspection estimate: about {money(v.estimate_cents)}, which you pay directly to ServiceOntario and the inspection station, not to CarmaCars. Amounts may vary.</p>}
            </section>
          )}
          {ob && (ob.photos.length > 0 || v.status === 'onboarding') && <OnboardingPhotos photos={ob.photos} ownerId={home.owner.id} viewer="owner" refresh={[`/owner/vehicles/${id}`]} only={id} title="Your onboarding photos" />}
          {listable && !current?.open && <section className="pt-card" aria-labelledby="ow-list"><h2 className="d4" id="ow-list">Listing photos</h2>
            <p className="small">{v.listing_path ? 'Your car is on the website. New photos replace the current ones once our team approves them.' : 'Take the photos for the website: 13 set angles and the odometer. We write the details, edit the backgrounds and publish the car after a review.'}</p>
            <StartListing vehicleId={id} label={v.listing_path ? 'Take new photos' : 'Add listing photos'} />
          </section>}
          {cap && steps && <ListingSteps initial={steps} progress={prog?.[cap.intake_id] ?? null} refresh={[`/owner/vehicles/${id}`]} />}
          {cap && <ListingCapture initial={cap} refresh={[`/owner/vehicles/${id}`]} />}
          {enrolled && <OwnerMonths months={view.months} only={id} testId="vehicle-months" />}
          {soon.length > 0 && <section className="pu-panel" aria-labelledby="ow-soon" data-testid="vehicle-coming-up"><h2 className="pu-title" id="ow-soon">Coming up</h2>
            <Timeline label={`Bookings coming up for the ${v.name}`}>{/* order: the next booking first */ soon.map((b) => (
              <TimelineItem key={b.booking_id} date={b.pickup_at} dateLabel={when(b.pickup_at, false)} state={b.status === 'on_rent' ? 'now' : 'future'} title={b.booking_type === 'owner' ? 'Your booking' : b.booking_number ?? 'Booked'}
                amount={b.booking_type === 'owner' ? undefined : amountText(b, (c) => money(c))} meta={<><span>{viewOf(b) === 'unavailable' ? 'Booked' : b.status === 'on_rent' ? 'On rent now' : 'Confirmed'}</span><span>{when(b.pickup_at)} to {when(b.return_at)}</span></>} />))}
            </Timeline></section>}
        </>}
        {tab === 'bookings' && <>
          <OwnerHandoffs vehicleId={id} userId={user.id} owner />
          <section className="pt-card" aria-labelledby="ow-bk"><h2 className="d4" id="ow-bk">Bookings</h2>
            {bookings.length ? <ul className="ow-rows">{bookings.map((b) => <OwnerBookingRow key={b.booking_id} b={b} withCar={false} />)}</ul>
              : <p className="muted small">No bookings yet.</p>}
            <p><Link prefetch={false} className="btn btn--ghost btn--sm" href={`/owner/vehicles?tab=bookings&vehicle=${id}#book-own`}>Book it for myself</Link></p>
          </section>
          {service && <ServiceHistory h={service} />}
          {!home.fleet_supplier && <section className="pt-card" aria-labelledby="ow-inv"><h2 className="d4" id="ow-inv">Invoices</h2><InvoiceRows items={home.invoices.filter((i) => i.vehicle_id === id)} /></section>}
        </>}
        {tab === 'location' && <>
          {loc && <section className="pt-card" aria-labelledby="ow-loc" data-testid="vehicle-location"><h2 className="d4" id="ow-loc">Where your car is</h2><OwnerCarLocation d={loc} at={locAt} /></section>}
          {loc?.tracker && <section className="pt-card" aria-labelledby="ow-trk" data-testid="vehicle-tracker-alerts"><h2 className="d4" id="ow-trk">Tracker alerts</h2><OwnerTrackerEvents d={trackerEvents} /></section>}
        </>}
        {tab === 'terms' && <>
          {fleetCar ? <section className="pt-card" aria-labelledby="ow-terms" data-testid="vehicle-fleet-lease"><h2 className="d4" id="ow-terms">Fleet lease</h2>
            <Dl rows={[['Tier', fleetCar.tier === 'troubled' ? 'Troubled' : 'Regular'], ['Lease a month', fleetCar.monthly_cents !== null ? money(fleetCar.monthly_cents) : ''],
              ['On the lease since', fleetCar.delivered_on ? day(fleetCar.delivered_on) : 'When we approve the car'], ['Next payment', fleetCar.next_payment_on ? day(fleetCar.next_payment_on) : 'After approval']]} />
            <p className="small muted">The tier was set when you added the car and does not change. You pay CarmaCars no fees.</p>
          </section> : <section className="pt-card" aria-labelledby="ow-terms"><h2 className="d4" id="ow-terms">Terms</h2>
            <Dl rows={[['Insurance Fee', v.insurance_fee_cents !== null ? `${money(v.insurance_fee_cents)} a month` : 'Being set', 'insurance_fee'], ...(home.trackers_available ? [['Tracker Fee', v.tracker_fee_cents !== null ? `${money(v.tracker_fee_cents)} a month` : '', 'tracker_fee']] as Array<[string, string, string]> : []), ['Revenue Share', v.revenue_share_bps !== null ? pct(v.revenue_share_bps) : '', 'revenue_share'], ['Enrollment Date', v.enrollment_date ? day(v.enrollment_date) : 'When we confirm in writing'], ['Listing', v.listing_path ? <Link prefetch={false} key="l" href={v.listing_path}>See the listing</Link> : 'Not listed yet']]} />
            {!home.trackers_available && home.tracker_pending.includes(id) && <p className="small muted">{TRACKER_LATER}</p>}
            {terms && <OwnerTermsHistory car={terms} />}
          </section>}
          {limits && carLimits && <section className="pt-card stack" aria-labelledby="ow-limits" data-testid="vehicle-price-limits"><h2 className="d4" id="ow-limits">Price limits</h2>
            <p className="small">The lowest and highest daily rate this car is rented at. Short-notice and booked-ahead pricing, promo codes and our offers stay between them.</p>
            <PriceLimitsForm who="owner" scope="car" vehicleId={id} min={carLimits.car.min_daily_cents} max={carLimits.car.max_daily_cents} inherited={limits.owner} /></section>}
          <section className="pt-card stack" id="leaving" aria-labelledby="ow-exit" data-testid="vehicle-leaving"><h2 className="d4" id="ow-exit">Leaving</h2>
            {exit ? <p>Notice given. Exit Date <b>{day(exit.exit_date)}</b>. Transfer-back fees are paid by {exit.retransfer_fees_paid_by === 'carmacars' ? 'CarmaCars' : 'you'}.</p>
              : buyout ? <div className="stack" data-testid="vehicle-buyout"><p><b>{buyoutStatus(buyout.status)}.</b> Asked {day(buyout.offered_on)}; the notice ends <b>{day(buyout.closes_by)}</b>.</p><p className="small">{buyout.value_note}</p>
                  {buyout.decision_note && <p className="small muted">{buyout.decision_note}</p>}</div>
              : EXIT_ALLOWED.includes(v.status) ? <>
                <ExitNoticeForm vehicleId={id} terms={exitTerms} />
                {!home.fleet_supplier && <BuyoutForm vehicleId={id} terms={exitTerms} />}</>
              : <p className="small muted">{v.status === 'onboarding' ? 'This vehicle is still being onboarded. To stop, call or message us and we withdraw it.' : 'Notice cannot be given on this vehicle now.'}</p>}
            {!exit && !buyout && (() => { const last = leaving?.buyouts.find((b) => b.status === 'declined'); return last ? <p className="small muted">Your buyout request of {day(last.offered_on)} was declined{last.decision_note ? `: ${last.decision_note}` : ''}.</p> : null; })()}
          </section>
        </>}
      </div>
    </>
  );
}

/** r48 (3041): a car still with us (not declined or gone) shows where it is, or "No tracker yet". */
const enrolled0 = (status: string) => !['declined', 'exited', 'total_loss', 'withdrawn'].includes(status);
