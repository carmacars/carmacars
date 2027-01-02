import Link from '@/components/Link';
import { VisitorPulse } from '@/features/pulse/VisitorPulse';
import { pageMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { BlocksCarPhoto, day, InvoiceRows, VehicleCard } from '@/features/owner/Blocks';
import { PayoutWaiting } from '@/features/owner/PayoutWaiting';
import { ownerMonthToDate, ownerView, requireOwner } from '@/server/owner/data';
import { carsOutLine, earnedThisMonth } from '@/features/owner/now';
import { rpc } from '@/lib/db/repo';
import { door } from '@/server/door';
import type { OwnerHistory } from '@/features/maintenance/model';
import { TRACKER_LATER } from '@/features/owner/types';
import { ApplicationTask, type AppTask } from '@/features/owner/ApplicationTask';
import { amountText, carThisMonth, payoutLine, payoutWaitingOn, upcoming, viewOf } from '@/features/owner/insights';
import { LEDGER } from '@/features/app-words/owner-money';
import { OwnerMonths } from '@/features/owner/OwnerMonths';
import { ForecastPanel } from '@/features/owner/Forecast';
import type { OwnerForecast } from '@/features/owner/forecast';
import { More, ChromePageHeader } from '@/features/portal/Chrome';
import { ATTENTION, HOME, ownerNextStep } from '@/features/app-words/owner-cars';
import { OnboardingChecklist } from '@/features/onboarding/OnboardingChecklist';
import { onboardingData } from '@/server/onboarding';
import { FleetLeaseCard } from '@/features/owner/FleetLeaseCard';
import { OwnerPathCard } from '@/features/owner-path/OwnerPath';
import { ownerPath, type SignStatus } from '@/features/owner-path/path';
import { StageTracker } from '@/features/owner-stages/StageTracker';
import { plateMissing } from '@/features/vehicles/plate';
import { ownerNow, withStageNext, type Stages } from '@/features/owner-stages/model';
import { ActionTiles, PortalHero, Sparkline, StatCard, Timeline, TimelineItem, type ActionTileItem } from '@/components/portal-ui';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Owner portal', path: '/owner', noindex: true, description: 'Your vehicles, agreements, invoices, statements and payouts with CarmaCars.' });

// Home (04-owner.md section 2; r27 portals; REQ-1301): one line and four figures first (earned this month, cars out, the
// next payout, fees due), then what the owner must do, then what is coming up and the months. The figures are the owner's own (features/owner/insights.ts, the month to date): their cars, bookings,
// invoices and statements.
export default async function OwnerHomePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ user, home }, sp] = await Promise.all([requireOwner('/owner'), searchParams]);
  // r48 speed: every read of the page at once (they were seven round trips one after another)
  const shownCars = home.vehicles.slice(0, 4).filter((v) => !['declined', 'exited', 'total_loss'].includes(v.status));
  const [checklistRaw, appTaskRaw, changesRaw, [view, mtd], onboarding, serviceRows, forecast, sign, stages] = await Promise.all([
    // what is left to sign on screen (0049): one package on /owner/sign
    rpc('server_my_signing_checklist', { p_by: user.id }, { role: 'service_role' }).catch(() => null),
    // what CarmaCars asked for on an application (0054), until the owner answers
    rpc('server_owner_application_task', { p_by: user.id }, { role: 'service_role' }).catch(() => null),
    // 0067: an updated Vehicle Schedule to sign comes first; cars set up by staff can be reviewed and corrected before signing
    rpc('server_owner_schedule_changes', { p_by: user.id }, { role: 'service_role' }).catch(() => []),
    Promise.all([ownerView(user, home), ownerMonthToDate(user)]),
    // r34: the one Onboarding checklist, while a car is onboarding
    home.kind !== 'partner' && home.vehicles.some((v) => v.checklist && v.onboarding_status !== 'enrolled')
      ? onboardingData(user.id, 'ops_read', { owner_id: home.owner.id }).then((o) => o.overview) : Promise.resolve(null),
    // 2740: each shown car's kilometres and next service (read only, the owner's own cars through the existing owner read)
    Promise.all(shownCars.map(async (v) => [v.vehicle_id, await door<OwnerHistory>(user.id, 'ops_read', 'maint_owner', { vehicle_id: v.vehicle_id }).catch(() => null)] as const)),
    // r48 O (3081): the next 12 months of each car (the owner's own cars, ops_read owner_forecast)
    door<OwnerForecast>(user.id, 'ops_read', 'owner_forecast', { owner_id: home.owner.id }).catch(() => null),
    // r50 (3800): sign first, then cars: the owner's guided path
    home.kind === 'partner' ? Promise.resolve(null) : door<SignStatus>(user.id, 'ops_read', 'owner_sign_status', { owner_id: home.owner.id }).catch(() => null),
    // r50 (4511): the owner pipeline: each car's steps and the one thing to do now
    home.kind === 'partner' || !home.vehicles.length ? Promise.resolve(null) : door<Stages>(user.id, 'ops_read', 'owner_stages', { owner_id: home.owner.id }).catch(() => null)]);
  const tracked = (stages?.cars.length ?? 0) > 0;
  const path = sign ? ownerPath(sign) : null;
  const handsOff = !!home.owner.is_shareholder; // REQ-1262: nothing to do by hand
  const guided = !!path?.current;
  // REQ-1374: with a car on its way there is one card, the tracker: it also carries the sign-first step while we set the terms
  const untracked = (onboarding?.cars ?? []).filter((c) => !(stages?.cars ?? []).some((t) => t.vehicle_id === c.vehicle_id));
  const offered = (stages?.cars ?? []).map((c) => ownerNow(c)?.action?.href);
  const signOnCard = tracked ? offered.includes('/owner/sign') : guided;
  const checklist = checklistRaw as unknown as { items: Array<{ status: string; how: string; label: string; preview?: boolean }>; done: number; total: number } | null;
  const appTask = appTaskRaw as unknown as AppTask | null;
  const onScreen = (checklist?.items ?? []).filter((i) => i.status === 'open' && (i.how === 'screen' || i.how === 'registry'));
  // before approval (0192): the agreements can be read, filled in, and signed once the terms are approved
  const previewOnly = !home.signing.needed && onScreen.length > 0 && onScreen.every((i) => i.preview);
  const changes = (changesRaw ?? []) as unknown as Array<{ change_id: string; vehicle_name: string; effective_from: string }>;
  // r35 (1000): a government form waiting for the owner's signature (or changed after it was signed) is the next step
  const formsCar = onboarding?.cars.find((c) => (c.forms.to_sign ?? 0) > 0) ?? null;
  const due = home.invoices.filter((i) => i.payable);
  const pending = home.invoices.filter((i) => i.pending && i.status !== 'paid');
  const partner = home.kind === 'partner' ? home.partner ?? null : null;
  const purchase = partner?.payout_basis === 'purchase';
  const next = ownerNextStep({ changes: handsOff ? [] : changes, partner, previewOnly: !handsOff && previewOnly, signingNeeded: !handsOff && home.signing.needed, onScreen: handsOff ? [] : onScreen, checklist, formsCar, due }, day, (c) => money(c, { cents: true }));
  const waiting = purchase ? [] : payoutWaitingOn(home);
  const attention: ActionTileItem[] = [
    ...(!next && pending.length ? [{ key: 'processing', ...ATTENTION.processing, testId: 'owner-next-step', icon: 'clock' as const }] : []),
    // said once: the payout steps above already ask for the bank account
    ...(home.vehicles.length && !home.payout_accounts.length && !waiting.some((w) => w.code === 'bank') ? [{ key: 'payout', ...ATTENTION.payout, icon: 'bank' as const, urgent: true }] : [])
  ];
  const { months, live, photo, bookings } = view;
  const payout = payoutLine(home, mtd);
  const enrolled = home.vehicles.filter((v) => live[v.vehicle_id]?.key !== 'onboarding' && live[v.vehicle_id]?.key !== 'off');
  const onRent = enrolled.filter((v) => live[v.vehicle_id]?.key === 'on_rent').length;
  const coming = upcoming(bookings, new Date(), 6);
  const nextOf = (id: string) => upcoming(bookings.filter((b) => b.vehicle_id === id), new Date(), 1)[0] ?? null;
  const service: Record<string, OwnerHistory | null> = Object.fromEntries(serviceRows);
  const banners = (
    <>
      {sp.signed && <p className="alert alert--ok" role="status" data-testid="owner-signed-banner"><span className="alert__title">{HOME.signed[0]}</span><span>{HOME.signed[1]}</span></p>}
      {sp.account && <p className="alert alert--ok" role="status" data-testid="owner-account-banner"><span className="alert__title">{HOME.account[0]}</span><span>{HOME.account[1]}</span></p>}
      {sp.applied && <p className="alert alert--ok" role="status"><span className="alert__title">{HOME.applied[0]}</span><span>{HOME.applied[1]}</span></p>}
    </>
  );
  const kicker = partner ? HOME.partnerKicker(partner.partner_number) : HOME.kicker;
  if (!home.vehicles.length) {
    return (
      <>
        {banners}
        <ChromePageHeader kicker={kicker} title={HOME.hello(home.owner.first_name)} />
        {appTask && <ApplicationTask t={appTask} />}
        {guided ? <OwnerPathCard status={sign} /> : partner ? <div className="pt-empty" data-testid="partner-no-cars"><p className="d4">{HOME.partnerNoCars[0]}</p><p className="muted">{HOME.partnerNoCars[1]}</p>{partner.agreement_status !== 'signed' ? <Link prefetch={false} className="btn btn--primary" href="/owner/partner-agreement">{HOME.partnerSign}</Link> : <Link prefetch={false} className="btn btn--primary" href="/owner/partner/add">{HOME.partnerAdd}</Link>}</div>
          : <section className="pt-card pt-card--next" aria-labelledby="ow-first-car" data-testid="owner-first-car"><p className="pt-kicker">Next step</p><h2 className="d3" id="ow-first-car">{HOME.firstCar[0]}</h2>
              <p>{HOME.firstCar[1]}</p>
              <p><Link prefetch={false} className="btn btn--primary" href="/list-your-car/apply" data-testid="owner-add-first-car">{HOME.firstCar[0]}</Link></p></section>}
      </>
    );
  }
  const shown = home.vehicles.slice(0, 3);
  const earned = earnedThisMonth(mtd);
  const dueCents = due.reduce((s, i) => s + i.balance_cents, 0);
  const lead = carsOutLine(onRent, enrolled.length);
  // REQ-1301: what the car earned and when it is paid come first; before the first car is live, the steps to get there do
  const heroFirst = enrolled.length > 0;
  const hero = (
      <PortalHero testId="owner-hero" titleId="ow-hello" kicker={kicker} title={HOME.hello(home.owner.first_name)}
        lead={<span data-testid="owner-now">{lead}</span>}
        stats={<>
          {!purchase && <StatCard label={earned.final ? HOME.earnedFinal : HOME.earnedSoFar} value={earned.cents ?? HOME.onStatement} format="cents" testId="owner-month-earned"
            sub={earned.cents === null ? undefined : earned.final ? HOME.approved : HOME.provisional} />}
          <StatCard label={HOME.carsOut} value={`${onRent} of ${enrolled.length}`} testId="owner-cars-out" sub={<Sparkline values={months.map((m) => m.days)} className="ow-hero-spark" />} />
          {!purchase && <StatCard label={HOME.nextPayout} value={payout.cents !== null ? payout.cents : day(payout.date)} format="cents" testId="owner-next-payout" sub={LEDGER.payout(payout.state, day(payout.date))} />}
          {home.fleet_lease
            ? <StatCard label={HOME.leasePayment} value={home.fleet_lease.next_payment_on ? day(home.fleet_lease.next_payment_on) : HOME.afterCheck} testId="owner-fleet-payment" sub={HOME.noFees} />
            : purchase ? <StatCard label={HOME.howPaid} value={HOME.perRental} testId="partner-per-rental" sub={HOME.agreedRate} />
            : partner
            ? <StatCard label={HOME.commission} value={`${(partner.commission_effective_bps / 100).toFixed(partner.commission_effective_bps % 100 ? 2 : 0)}%`} testId="partner-commission" />
            : <StatCard label={HOME.feesDue} value={dueCents} format="cents" testId="owner-due" sub={home.auto_debit.next_debit_on ? HOME.nextDebit(money(home.auto_debit.next_debit_cents, { cents: true }), day(home.auto_debit.next_debit_on)) : HOME.nextBilling(day(home.next_billing_date))} />}
        </>}
        media={
          <ul className="ow-hero-cars" data-count={shown.length} aria-label={HOME.carsNow}>
            {shown.map((v, i) => (
              <li key={v.vehicle_id} className="ow-hero-car">
                <Link prefetch={false} href={`/owner/vehicles/${v.vehicle_id}`} className="ow-hero-car__link">
                  <BlocksCarPhoto photo={photo[v.vehicle_id]} name={v.name} eager={i === 0} />
                  <span className="ow-hero-car__shade" aria-hidden="true" />
                  <span className={`pu-pill pu-pill--${live[v.vehicle_id]?.tone ?? 'muted'}`}>{live[v.vehicle_id]?.label}</span>
                  <span className="ow-hero-car__name">{v.name}<small>{plateMissing(v.plate) ? HOME.plateToCome : v.plate}</small></span>
                </Link>
              </li>
            ))}
            {home.vehicles.length > shown.length && <li className="ow-hero-more"><Link prefetch={false} href="/owner/vehicles">{HOME.more(home.vehicles.length - shown.length)}</Link></li>}
          </ul>
        } />
  );
  return (
    <>
      {banners}
      {heroFirst && hero}
      <PayoutWaiting steps={waiting} />
      {/* r50 (4511): with a car on its way, the stage tracker is the guided path (its Agreements step opens /owner/sign) */}
      {!handsOff && (tracked ? <StageTracker data={stages} base="/owner" refresh={['/owner']} title="Your next step" /> : <OwnerPathCard status={sign} />)}
      {/* the guided path's button opens /owner/sign itself; an updated Vehicle Schedule or a government form to sign is its own next step */}
      {next && !(signOnCard && next.href === '/owner/sign') && !(tracked && next.href.startsWith('/owner/sign/forms/')) && (
        <section className="pt-card pt-card--next pu-next" aria-labelledby="ow-next" data-testid="owner-next-step" data-guide="owner-next-step">
          <p className="pt-kicker">{HOME.nextKicker}</p>
          <h2 className="d3" id="ow-next">{next.title}</h2>
          <p>{next.note}</p>
          <p className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}><Link prefetch={false} className="btn btn--primary" href={next.href}>{next.cta}</Link>
            {next.href === '/owner/sign' && !partner && !previewOnly && <Link prefetch={false} className="btn btn--ghost" href="/owner/review" data-testid="owner-review-link">{HOME.review}</Link>}</p>
        </section>
      )}
      {appTask && <ApplicationTask t={appTask} />}
      {!heroFirst && hero}
      <ActionTiles items={attention} title={next ? HOME.alsoNeeds : HOME.needsAttention} />
      {/* REQ-677: the live visitor map and the visitor totals, anonymous */}
      <More summary="Visitors on the site" testId="owner-visitors-more"><VisitorPulse /></More>
      {home.fleet_lease && <FleetLeaseCard lease={home.fleet_lease} />}
      <div className="pu-grid-2 pu-grid-2--wide">
        <section className="pu-panel" aria-labelledby="ow-coming" data-testid="owner-coming-up">
          <div className="pu-panel__head"><h2 className="pu-title" id="ow-coming">{HOME.comingUp}</h2><Link prefetch={false} className="link small" href="/owner/vehicles?tab=bookings">{HOME.allBookings}</Link></div>
          {coming.length ? (
            <Timeline label="Bookings coming up">
              {/* order: the next booking first */ coming.map((b) => (
                <TimelineItem key={b.booking_id} date={b.pickup_at} dateLabel={when(b.pickup_at, false)} state={b.status === 'on_rent' ? 'now' : 'future'}
                  title={b.vehicle_name} amount={amountText(b, (c) => money(c))}
                  meta={<><span>{viewOf(b) === 'unavailable' ? HOME.unavailable : b.status === 'on_rent' ? HOME.onRentNow : HOME.confirmed}</span><span>{when(b.pickup_at)} to {when(b.return_at)}</span></>} />
              ))}
            </Timeline>
          ) : <p className="small muted">{HOME.noneComing}</p>}
          {!home.trackers_available && home.tracker_pending.length > 0 && <p className="small muted">{TRACKER_LATER}</p>}
        </section>
      </div>
      <More summary="Earnings by month and forecast" testId="owner-months-more"><OwnerMonths months={months} />{forecast && <ForecastPanel f={forecast} />}</More>
      {pending.length > 0 && <section className="stack" aria-labelledby="ow-open"><div className="row" style={{ justifyContent: 'space-between' }}><h2 className="pt-section-title" id="ow-open">{HOME.invoicesPaid}</h2><Link prefetch={false} className="link small" href="/owner/money?tab=invoices">{HOME.allInvoices}</Link></div><InvoiceRows items={pending.slice(0, 3)} /></section>}
      {onboarding && untracked.length > 0 && <OnboardingChecklist data={{ ...onboarding, cars: untracked }} />}
      <section className="stack" aria-labelledby="ow-cars">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 className="pt-section-title" id="ow-cars">{HOME.yourCars(home.vehicles.length)}</h2>{!partner && <Link prefetch={false} className="btn btn--ghost btn--sm" href="/list-your-car/apply">{HOME.addVehicle}</Link>}</div>
        <ul className="ow-cars">{withStageNext(home.vehicles.slice(0, 4), stages).map((v) => <VehicleCard key={v.vehicle_id} v={v} compact trackers={home.trackers_available} photo={photo[v.vehicle_id]} live={live[v.vehicle_id]} month={carThisMonth(months, v.vehicle_id)} next={nextOf(v.vehicle_id)} service={service[v.vehicle_id] ?? null} />)}</ul>
        {home.vehicles.length > 4 && <p><Link prefetch={false} className="link" href="/owner/vehicles">{HOME.allCars(home.vehicles.length)}</Link></p>}
      </section>
    </>
  );
}
