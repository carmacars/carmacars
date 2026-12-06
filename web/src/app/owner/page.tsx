import Link from '@/components/Link';
import { VisitorPulse } from '@/features/pulse/VisitorPulse';
import { pageMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { CarPhoto, day, InvoiceRows, VehicleCard } from '@/features/owner/Blocks';
import { ownerMonthToDate, ownerView, requireOwner } from '@/server/owner/data';
import { carsOutLine, earnedThisMonth } from '@/features/owner/now';
import { rpc } from '@/lib/db/repo';
import { door } from '@/server/door';
import type { OwnerHistory } from '@/features/maintenance/model';
import { TRACKER_LATER } from '@/features/owner/types';
import { ApplicationTask, type AppTask } from '@/features/owner/ApplicationTask';
import { amountText, carThisMonth, nextPayout, upcoming, viewOf } from '@/features/owner/insights';
import { OwnerMonths } from '@/features/owner/OwnerMonths';
import { ForecastPanel } from '@/features/owner/Forecast';
import type { OwnerForecast } from '@/features/owner/forecast';
import { PageHeader } from '@/features/portal/Chrome';
import { OnboardingChecklist } from '@/features/onboarding/OnboardingChecklist';
import { onboardingData } from '@/server/onboarding';
import { FleetLeaseCard } from '@/features/owner/FleetLeaseCard';
import { OwnerPathCard } from '@/features/owner-path/OwnerPath';
import { ownerPath, type SignStatus } from '@/features/owner-path/path';
import { StageTracker } from '@/features/owner-stages/StageTracker';
import { plateMissing } from '@/features/vehicles/plate';
import type { Stages } from '@/features/owner-stages/model';
import { ActionTiles, PortalHero, Sparkline, StatCard, Timeline, TimelineItem, type ActionTileItem } from '@/components/portal-ui';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Owner portal', path: '/owner', noindex: true, description: 'Your vehicles, agreements, invoices, statements and payouts with CarmaCars.' });

// Home (04-owner.md section 2; r27 portals): the one next thing to do first, then one line and four figures (earned this
// month, cars out, the next payout, fees due) beside the cars' photos and their status, then what is coming up and the
// months. The figures are the owner's own (features/owner/insights.ts, the month to date): their cars, bookings,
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
  const guided = !!path?.current;
  // r50: the tracker carries the sign step only when a car's current stage is Agreements; before that (3800: sign first,
  // before approval) the owner still gets the sign-first card
  const trackedSign = (stages?.cars ?? []).some((c) => c.stage === 'agreements');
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
  const next = changes.length
    ? { title: `Sign the updated Vehicle Schedule for the ${changes[0]!.vehicle_name}`, note: `The terms we agreed apply from ${day(changes[0]!.effective_from)} once you sign. Your current terms stay until then.`, href: `/owner/sign/schedule/${changes[0]!.change_id}`, cta: 'Read and sign' }
    : partner && partner.agreement_status !== 'signed'
    ? { title: 'Sign your partner agreement', note: `Your partner agreement with CarmaCars is ready: your cars, our commission and how we pay you. It is filled in for you; check it and sign on this screen.`, href: '/owner/sign', cta: 'Check and sign' }
    : previewOnly
    ? { title: 'Your agreements are filled in: terms pending approval', note: 'Read them now, filled in from your application. You can sign once CarmaCars approves your terms; we email you when they are ready.', href: '/owner/sign', cta: 'Read your agreements' }
    : home.signing.needed || onScreen.length
    ? { title: `Sign your documents (${checklist ? `${checklist.done} of ${checklist.total} signed` : 'ready'})`, note: `${onScreen.map((i) => i.label).filter((v, n, a) => a.indexOf(v) === n).join(', ') || 'Your agreements'}: filled in from what you gave us. Check the key values and sign once for all of them, in about a minute.`, href: '/owner/sign', cta: 'Check and sign' }
    : formsCar
    ? { title: (formsCar.forms.changed ?? 0) > 0 ? `Sign the government forms for the ${formsCar.name} again` : `Sign your government forms for the ${formsCar.name}`,
        note: (formsCar.forms.changed ?? 0) > 0 ? 'A value on a form changed after you signed it. Check it and sign it again; it takes a minute.'
          : `${formsCar.forms.to_sign} of ${formsCar.forms.needed} form${formsCar.forms.needed === 1 ? '' : 's'} to sign on screen. Each is the official form, filled in from your application and your car; check it, then sign it.`,
        href: `/owner/sign/forms/${formsCar.vehicle_id}`, cta: 'Check and sign' }
    : due.length
      ? { title: due.length === 1 ? `Pay invoice ${due[0]!.invoice_number}` : `Pay ${due.length} invoices`, note: `${money(due.reduce((s, i) => s + i.balance_cents, 0), { cents: true })} due: ${due.map((i) => i.vehicle_name).join(', ')}. Pay by card or pre-authorized debit.`, href: due.length === 1 ? `/owner/invoices/${due[0]!.invoice_number}` : '/owner/money?tab=invoices', cta: due.length === 1 ? 'Pay now' : 'See invoices' }
      : null;
  const attention: ActionTileItem[] = [
    ...(!next && pending.length ? [{ key: 'processing', title: 'Your payment is processing', note: 'A pre-authorized debit takes 3 to 5 business days to clear. We email you when it does.', href: '/owner/money?tab=invoices', cta: 'See invoices', testId: 'owner-next-step', icon: 'clock' as const }] : []),
    ...(home.vehicles.length && !home.payout_accounts.length ? [{ key: 'payout', title: 'Add the bank account we pay you into', note: 'Payouts need it.', href: '/owner/account?tab=banking', cta: 'Banking', icon: 'bank' as const, urgent: true }] : []),
    ...(home.auto_debit.enabled && !home.auto_debit.mandate && !home.auto_debit.pending_setup && home.invoices.some((i) => i.payable)
      ? [{ key: 'debit', title: 'Set up a pre-authorized debit', note: 'Your fees are debited automatically once it is set up.', href: '/owner/account?tab=banking', cta: 'Banking', testId: 'owner-debit-missing', icon: 'pay' as const }] : [])
  ];
  const { months, live, photo, bookings } = view;
  const payout = nextPayout(home);
  const enrolled = home.vehicles.filter((v) => live[v.vehicle_id]?.key !== 'onboarding' && live[v.vehicle_id]?.key !== 'off');
  const onRent = enrolled.filter((v) => live[v.vehicle_id]?.key === 'on_rent').length;
  const coming = upcoming(bookings, new Date(), 6);
  const nextOf = (id: string) => upcoming(bookings.filter((b) => b.vehicle_id === id), new Date(), 1)[0] ?? null;
  const service: Record<string, OwnerHistory | null> = Object.fromEntries(serviceRows);
  const banners = (
    <>
      {sp.signed && <p className="alert alert--ok" role="status" data-testid="owner-signed-banner"><span className="alert__title">Signed</span><span>Thank you: your signature is recorded and CarmaCars countersigned. Your signed copies appear in Documents within a few minutes, and we email them to you.</span></p>}
      {sp.account && <p className="alert alert--ok" role="status" data-testid="owner-account-banner"><span className="alert__title">Your owner account is open</span><span>Add your first car whenever you are ready.</span></p>}
      {sp.applied && <p className="alert alert--ok" role="status"><span className="alert__title">Application received</span><span>We reply within 1 business day with the terms for each vehicle.</span></p>}
    </>
  );
  const kicker = partner ? `Partner portal · ${partner.partner_number}` : 'Owner portal';
  if (!home.vehicles.length) {
    return (
      <>
        {banners}
        <PageHeader kicker={kicker} title={`Hello, ${home.owner.first_name}`} />
        {appTask && <ApplicationTask t={appTask} />}
        {guided ? <OwnerPathCard status={sign} /> : partner ? <div className="pt-empty" data-testid="partner-no-cars"><p className="d4">No cars yet</p><p className="muted">CarmaCars adds your cars once we agree which ones join. Questions? Reply to any of our emails.</p>{partner.agreement_status !== 'signed' && <Link prefetch={false} className="btn btn--primary" href="/owner/partner-agreement">Read and sign your partner agreement</Link>}</div>
          : <section className="pt-card pt-card--next" aria-labelledby="ow-first-car" data-testid="owner-first-car"><p className="pt-kicker">Next step</p><h2 className="d3" id="ow-first-car">Add your first car</h2>
              <p>Start with the VIN: we look the car up and fill in the details. Then choose how it will work and we reply within 1 business day with its terms.</p>
              <p><Link prefetch={false} className="btn btn--primary" href="/list-your-car/apply" data-testid="owner-add-first-car">Add your first car</Link></p></section>}
      </>
    );
  }
  const shown = home.vehicles.slice(0, 3);
  const earned = earnedThisMonth(mtd);
  const dueCents = due.reduce((s, i) => s + i.balance_cents, 0);
  const lead = carsOutLine(onRent, enrolled.length);
  return (
    <>
      {banners}
      {/* r50 (4511): with a car on its way, the stage tracker is the guided path (its Agreements step opens /owner/sign) */}
      {tracked && guided && !trackedSign && <OwnerPathCard status={sign} />}
      {tracked ? <StageTracker data={stages} base="/owner" refresh={['/owner']} title="Your next step" /> : <OwnerPathCard status={sign} />}
      {/* the guided path's button opens /owner/sign itself; an updated Vehicle Schedule or a government form to sign is its own next step */}
      {next && !((guided || tracked) && next.href === '/owner/sign' && (!tracked || trackedSign || guided)) && !(tracked && next.href.startsWith('/owner/sign/forms/')) && (
        <section className="pt-card pt-card--next pu-next" aria-labelledby="ow-next" data-testid="owner-next-step" data-guide="owner-next-step">
          <p className="pt-kicker">Next step</p>
          <h2 className="d3" id="ow-next">{next.title}</h2>
          <p>{next.note}</p>
          <p className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}><Link prefetch={false} className="btn btn--primary" href={next.href}>{next.cta}</Link>
            {next.href === '/owner/sign' && !partner && !previewOnly && <Link prefetch={false} className="btn btn--ghost" href="/owner/review" data-testid="owner-review-link">Review or correct your details</Link>}</p>
        </section>
      )}
      {appTask && <ApplicationTask t={appTask} />}
      <PortalHero testId="owner-hero" titleId="ow-hello" kicker={kicker} title={`Hello, ${home.owner.first_name}`}
        lead={<span data-testid="owner-now">{lead}</span>}
        stats={<>
          <StatCard label={earned.final ? 'Earned this month' : 'Earned so far this month'} value={earned.cents ?? 'On your statement'} format="cents" testId="owner-month-earned"
            sub={earned.cents === null ? undefined : earned.final ? 'Statement approved' : 'Provisional until the statement'} />
          <StatCard label="Cars out now" value={`${onRent} of ${enrolled.length}`} testId="owner-cars-out" sub={<Sparkline values={months.map((m) => m.days)} className="ow-hero-spark" />} />
          <StatCard label="Next payout" value={payout.cents !== null ? payout.cents : day(payout.date)} format="cents" testId="owner-next-payout" sub={payout.cents !== null ? `On ${day(payout.date)}` : 'Amount on your statement'} />
          {home.fleet_lease
            ? <StatCard label="Next lease payment" value={home.fleet_lease.next_payment_on ? day(home.fleet_lease.next_payment_on) : 'After our check'} testId="owner-fleet-payment" sub="No fees: no invoices or debits" />
            : partner
            ? <StatCard label="CarmaCars commission" value={`${(partner.commission_effective_bps / 100).toFixed(partner.commission_effective_bps % 100 ? 2 : 0)}%`} testId="partner-commission" />
            : <StatCard label="Fees due now" value={dueCents} format="cents" testId="owner-due" sub={home.auto_debit.next_debit_on ? `Next debit ${money(home.auto_debit.next_debit_cents, { cents: true })} on ${day(home.auto_debit.next_debit_on)}` : `Next billing ${day(home.next_billing_date)}`} />}
        </>}
        media={
          <ul className="ow-hero-cars" data-count={shown.length} aria-label="Your cars right now">
            {shown.map((v, i) => (
              <li key={v.vehicle_id} className="ow-hero-car">
                <Link prefetch={false} href={`/owner/vehicles/${v.vehicle_id}`} className="ow-hero-car__link">
                  <CarPhoto photo={photo[v.vehicle_id]} name={v.name} eager={i === 0} />
                  <span className="ow-hero-car__shade" aria-hidden="true" />
                  <span className={`pu-pill pu-pill--${live[v.vehicle_id]?.tone ?? 'muted'}`}>{live[v.vehicle_id]?.label}</span>
                  <span className="ow-hero-car__name">{v.name}<small>{plateMissing(v.plate) ? 'Plate to come' : v.plate}</small></span>
                </Link>
              </li>
            ))}
            {home.vehicles.length > shown.length && <li className="ow-hero-more"><Link prefetch={false} href="/owner/vehicles">+{home.vehicles.length - shown.length} more</Link></li>}
          </ul>
        } />
      <ActionTiles items={attention} title={next ? 'Also needs you' : 'Needs your attention'} />
      {/* REQ-677: the live visitor map and the visitor totals, anonymous */}
      <VisitorPulse />
      {home.fleet_lease && <FleetLeaseCard lease={home.fleet_lease} />}
      <div className="pu-grid-2 pu-grid-2--wide">
        <section className="pu-panel" aria-labelledby="ow-coming" data-testid="owner-coming-up">
          <div className="pu-panel__head"><h2 className="pu-title" id="ow-coming">Coming up</h2><Link prefetch={false} className="link small" href="/owner/vehicles?tab=bookings">All bookings</Link></div>
          {coming.length ? (
            <Timeline label="Bookings coming up">
              {coming.map((b) => (
                <TimelineItem key={b.booking_id} date={b.pickup_at} dateLabel={when(b.pickup_at, false)} state={b.status === 'on_rent' ? 'now' : 'future'}
                  title={b.vehicle_name} amount={amountText(b, (c) => money(c))}
                  meta={<><span>{viewOf(b) === 'unavailable' ? 'Unavailable' : b.status === 'on_rent' ? 'On rent now' : 'Confirmed'}</span><span>{when(b.pickup_at)} to {when(b.return_at)}</span></>} />
              ))}
            </Timeline>
          ) : <p className="small muted">No bookings coming up yet.</p>}
          {!home.trackers_available && home.tracker_pending.length > 0 && <p className="small muted">{TRACKER_LATER}</p>}
        </section>
        <OwnerMonths months={months} />
      </div>
      {forecast && <ForecastPanel f={forecast} />}
      {pending.length > 0 && <section className="stack" aria-labelledby="ow-open"><div className="row" style={{ justifyContent: 'space-between' }}><h2 className="pt-section-title" id="ow-open">Invoices being paid</h2><Link prefetch={false} className="link small" href="/owner/money?tab=invoices">All invoices</Link></div><InvoiceRows items={pending.slice(0, 3)} /></section>}
      {onboarding && onboarding.cars.length > 0 && <OnboardingChecklist data={onboarding} />}
      <section className="stack" aria-labelledby="ow-cars">
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 className="pt-section-title" id="ow-cars">Your cars ({home.vehicles.length})</h2>{!partner && <Link prefetch={false} className="btn btn--ghost btn--sm" href="/list-your-car/apply">Add a vehicle</Link>}</div>
        <ul className="ow-cars">{home.vehicles.slice(0, 4).map((v) => <VehicleCard key={v.vehicle_id} v={v} compact trackers={home.trackers_available} photo={photo[v.vehicle_id]} live={live[v.vehicle_id]} month={carThisMonth(months, v.vehicle_id)} next={nextOf(v.vehicle_id)} service={service[v.vehicle_id] ?? null} />)}</ul>
        {home.vehicles.length > 4 && <p><Link prefetch={false} className="link" href="/owner/vehicles">All {home.vehicles.length} cars</Link></p>}
      </section>
    </>
  );
}
