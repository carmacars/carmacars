import 'server-only';
import { OWNER_CARS } from '@/features/mobile-api/routes/owner-cars';
import type { AreaHandlers, Ctx } from '../routes';
import type { PageBlock, PageDoc, RouteId } from '@/features/mobile-api/contract';
import { fail, me, ok, SR } from '../util';
import { rpc } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { door, rolesOf } from '@/server/door';
import { day } from '@/features/owner/Blocks';
import { carsOutLine, earnedThisMonth } from '@/features/owner/now';
import { carThisMonth, inCarsOrder, payoutLine, payoutWaitingOn, upcoming } from '@/features/owner/insights';
import { MODE_LABEL, ONBOARDING_STATUS, TRACKER_LATER, type OwnerHome } from '@/features/owner/types';
import { bookingMoney, bucketTotals, firstBucket, nights, sortBookings, statusOf, timeline, windowFor, BUCKETS, type Tl } from '@/features/owner/bookings';
import { carText, earnedText, pageCount, stateLabel, torontoWhen, type HistoryQuery } from '@/features/owner/history';
import { buyoutStatus, type BuyoutRow } from '@/features/owner/buyout';
import type { ExitTerms } from '@/features/owner/OwnerForms';
import type { OwnerForecast } from '@/features/owner/forecast';
import type { OwnerHistory } from '@/features/maintenance/model';
import { STATUS_LABEL } from '@/features/maintenance/model';
import type { SignStatus } from '@/features/owner-path/path';
import { ownerNow, UPLOAD_TEXT, uploadKinds, withStageNext, type Stages } from '@/features/owner-stages/model';
import { plateMissing } from '@/features/vehicles/plate';
import { fmtDay, m as termMoney, payLine, pc, sinceLine, type CarTermsData } from '@/features/owner-billing/terms-shared';
import { limitsText, type PriceLimitsData } from '@/features/rates/price-limits';
import { locationLine, mapLink, type OwnerLoc } from '@/features/tracking/location';
import { eventLabel, mapUrl, type OwnerEvent } from '@/features/tracking/events';
import { torontoInstant } from '@/lib/dates';
import { BOOKINGS, CARS, CARS_TAB_LABELS, HISTORY, HOME, ATTENTION, OWNER_LANDING, ownerNextStep, VEHICLE } from '@/features/app-words/owner-cars';
import { LEDGER, PAYOUT_WAITING } from '@/features/app-words/owner-money';
import type { AppTaskView, BookingCard, CalendarMonth, OwnerBookingsPage, OwnerCarsPage, OwnerHomePage, OwnerVehiclePage, TimelineView } from '@/features/app-words/owner-cars-view';
import { carCard, checklistView, comingView, fleetView, forecastView, invoiceView, kmLines, monthsView, pathView, photoView, pillOf, stagesView } from './owner-cars-view';

// Handlers for the routes in src/features/mobile-api/routes/owner-cars.ts (REQ-844 slice 4). Each is a thin call to the server
// action or read the website's page already uses; nothing here decides who may do what. The page handlers read what the
// website's page reads (app/owner/page.tsx, app/owner/vehicles/...) and word it with the same rules (owner-cars-view.ts).
type C = Ctx<RouteId>;
const cents = (c: number) => money(c, { cents: true });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const data = () => import('@/server/owner/data');
const user = (c: C) => { const u = me(c); return { id: u.id, email: u.email }; };
async function owner(c: C): Promise<{ u: { id: string; email: string }; home: OwnerHome } | null> {
  const u = user(c);
  const home = await (await data()).ownerHome(u);
  return home ? { u, home } : null;
}
const NOT_OWNER = () => fail('not_owner', 'This account is not an owner account.', 403);

/** /owner: app/owner/page.tsx, read for read. */
async function homePage(c: C) {
  const o = await owner(c);
  if (!o) return NOT_OWNER();
  const { u: user, home } = o;
  const d = await data();
  const shownCars = home.vehicles.slice(0, 4).filter((v) => !['declined', 'exited', 'total_loss'].includes(v.status));
  const { onboardingData } = await import('@/server/onboarding');
  const [checklistRaw, appTaskRaw, changesRaw, [view, mtd], onboarding, serviceRows, forecast, sign, stages] = await Promise.all([
    rpc('server_my_signing_checklist', { p_by: user.id }, SR).catch(() => null),
    rpc('server_owner_application_task', { p_by: user.id }, SR).catch(() => null),
    rpc('server_owner_schedule_changes', { p_by: user.id }, SR).catch(() => []),
    Promise.all([d.ownerView(user, home), d.ownerMonthToDate(user)]),
    home.kind !== 'partner' && home.vehicles.some((v) => v.checklist && v.onboarding_status !== 'enrolled')
      ? onboardingData(user.id, 'ops_read', { owner_id: home.owner.id }).then((x) => x.overview) : Promise.resolve(null),
    Promise.all(shownCars.map(async (v) => [v.vehicle_id, await door<OwnerHistory>(user.id, 'ops_read', 'maint_owner', { vehicle_id: v.vehicle_id }).catch(() => null)] as const)),
    door<OwnerForecast>(user.id, 'ops_read', 'owner_forecast', { owner_id: home.owner.id }).catch(() => null),
    home.kind === 'partner' ? Promise.resolve(null) : door<SignStatus>(user.id, 'ops_read', 'owner_sign_status', { owner_id: home.owner.id }).catch(() => null),
    home.kind === 'partner' || !home.vehicles.length ? Promise.resolve(null) : door<Stages>(user.id, 'ops_read', 'owner_stages', { owner_id: home.owner.id }).catch(() => null)]);
  const tracked = (stages?.cars.length ?? 0) > 0;
  const handsOff = !!home.owner.is_shareholder; // REQ-1262: a shareholder has nothing to do by hand
  const path = handsOff ? null : pathView(sign);
  const guided = !!path;
  const untracked = (onboarding?.cars ?? []).filter((c) => !(stages?.cars ?? []).some((t) => t.vehicle_id === c.vehicle_id));
  const offered = (stages?.cars ?? []).map((c) => ownerNow(c)?.action?.href);
  const signOnCard = tracked ? offered.includes('/owner/sign') : guided;
  const checklist = checklistRaw as unknown as { items: Array<{ status: string; how: string; label: string; preview?: boolean }>; done: number; total: number } | null;
  const onScreen = (checklist?.items ?? []).filter((i) => i.status === 'open' && (i.how === 'screen' || i.how === 'registry'));
  const previewOnly = !home.signing.needed && onScreen.length > 0 && onScreen.every((i) => i.preview);
  const changes = (changesRaw ?? []) as unknown as Array<{ change_id: string; vehicle_name: string; effective_from: string }>;
  const formsCar = onboarding?.cars.find((x) => (x.forms.to_sign ?? 0) > 0) ?? null;
  const due = home.invoices.filter((i) => i.payable);
  const pending = home.invoices.filter((i) => i.pending && i.status !== 'paid');
  const partner = home.kind === 'partner' ? home.partner ?? null : null;
  const next = ownerNextStep({ changes: handsOff ? [] : changes, partner, previewOnly: !handsOff && previewOnly, signingNeeded: !handsOff && home.signing.needed, onScreen: handsOff ? [] : onScreen, checklist, formsCar, due }, day, cents);
  const a = appTaskRaw as unknown as { id: string; application_number: string; message: string | null; items: string[]; answered?: boolean } | null;
  const appTask: AppTaskView | null = a ? { id: a.id, number: a.application_number, items: a.items, message: a.message, answered: !!a.answered } : null;
  const { months, live, photo, bookings } = view;
  const kicker = partner ? HOME.partnerKicker(partner.partner_number) : HOME.kicker;
  const base: OwnerHomePage = {
    kicker, hello: HOME.hello(home.owner.first_name), noCars: !home.vehicles.length, partner: partner ? { number: partner.partner_number, signed: partner.agreement_status === 'signed' } : null,
    appTask, path, showPathTop: false, stages: null, next: null, lead: '', stats: [], hero: [], more: 0, attention: [], attentionTitle: '', fleetLease: null, coming: [], trackerLater: null,
    months: [], forecast: null, pending: [], onboarding: null, cars: [], count: home.vehicles.length, canAdd: !partner
  };
  if (!home.vehicles.length) return ok(base);
  const payout = payoutLine(home, mtd);
  const enrolled = home.vehicles.filter((v) => live[v.vehicle_id]?.key !== 'onboarding' && live[v.vehicle_id]?.key !== 'off');
  const onRent = enrolled.filter((v) => live[v.vehicle_id]?.key === 'on_rent').length;
  const nextOf = (id: string) => upcoming(bookings.filter((b) => b.vehicle_id === id), new Date(), 1)[0] ?? null;
  const service: Record<string, OwnerHistory | null> = Object.fromEntries(serviceRows);
  const earned = earnedThisMonth(mtd);
  const dueCents = due.reduce((s, i) => s + i.balance_cents, 0);
  // the same condition as the page: the guided path's button opens /owner/sign itself
  const showNext = !!next && !(signOnCard && next.href === '/owner/sign') && !(tracked && next.href.startsWith('/owner/sign/forms/'));
  const purchase = partner?.payout_basis === 'purchase';
  const stats = [
    ...(purchase ? [] : [{ label: earned.final ? HOME.earnedFinal : HOME.earnedSoFar, value: earned.cents === null ? HOME.onStatement : cents(earned.cents), sub: earned.cents === null ? null : earned.final ? HOME.approved : HOME.provisional, testId: 'owner-month-earned' }]),
    { label: HOME.carsOut, value: `${onRent} of ${enrolled.length}`, sub: null, testId: 'owner-cars-out' },
    ...(purchase ? [{ label: HOME.howPaid, value: HOME.perRental, sub: HOME.agreedRate, testId: 'partner-per-rental' }] : [{ label: HOME.nextPayout, value: payout.cents !== null ? cents(payout.cents) : day(payout.date), sub: LEDGER.payout(payout.state, day(payout.date)), testId: 'owner-next-payout' }]),
    ...(purchase ? [] : [home.fleet_lease ? { label: HOME.leasePayment, value: home.fleet_lease.next_payment_on ? day(home.fleet_lease.next_payment_on) : HOME.afterCheck, sub: HOME.noFees, testId: 'owner-fleet-payment' }
      : partner ? { label: HOME.commission, value: `${(partner.commission_effective_bps / 100).toFixed(partner.commission_effective_bps % 100 ? 2 : 0)}%`, sub: null, testId: 'partner-commission' }
      : { label: HOME.feesDue, value: cents(dueCents), sub: home.auto_debit.next_debit_on ? HOME.nextDebit(cents(home.auto_debit.next_debit_cents), day(home.auto_debit.next_debit_on)) : HOME.nextBilling(day(home.next_billing_date)), testId: 'owner-due' }])
  ];
  return ok({
    ...base,
    showPathTop: !tracked, stages: tracked && !handsOff ? stagesView(stages, 'Your next step') : null,
    next: showNext && next ? { ...next, review: next.href === '/owner/sign' && !partner && !previewOnly } : null,
    lead: carsOutLine(onRent, enrolled.length), stats,
    hero: home.vehicles.slice(0, 3).map((v) => ({ vehicle_id: v.vehicle_id, name: v.name, plate: plateMissing(v.plate) ? HOME.plateToCome : v.plate ?? '', photo: photoView(photo[v.vehicle_id]), pill: pillOf(live[v.vehicle_id], '') })),
    more: Math.max(0, home.vehicles.length - 3),
    attention: [
      ...(!next && pending.length ? [{ key: 'processing', ...ATTENTION.processing, urgent: false }] : []),
      // as the page: each step a payout waits for, the bank account among them
      ...(purchase ? [] : payoutWaitingOn(home)).filter((s) => !(next && s.code === 'agreement')).map((s, i) => ({ key: `wait-${s.code}-${i}`, title: s.label, note: PAYOUT_WAITING.title, href: s.href, cta: s.code === 'bank' ? ATTENTION.payout.cta : 'Open', urgent: true })),
      ...(!home.payout_accounts.length && !payoutWaitingOn(home).some((s) => s.code === 'bank') ? [{ key: 'payout', ...ATTENTION.payout, urgent: true }] : [])],
    attentionTitle: next ? HOME.alsoNeeds : HOME.needsAttention,
    fleetLease: home.fleet_lease ? fleetView(home.fleet_lease) : null,
    coming: upcoming(bookings, new Date(), 6).map((b) => ({ ...comingView(b, b.vehicle_name), photo: photoView(photo[b.vehicle_id]) })),
    trackerLater: !home.trackers_available && home.tracker_pending.length > 0 ? TRACKER_LATER : null,
    months: monthsView(months), forecast: forecast ? forecastView(forecast) : null,
    pending: pending.slice(0, 3).map(invoiceView),
    onboarding: onboarding && untracked.length > 0 ? checklistView({ ...onboarding, cars: untracked }, 'Onboarding checklist') : null,
    cars: withStageNext(home.vehicles.slice(0, 4), stages).map((v) => carCard(v, { trackers: home.trackers_available, photo: photo[v.vehicle_id], live: live[v.vehicle_id], month: carThisMonth(months, v.vehicle_id), next: nextOf(v.vehicle_id), service: service[v.vehicle_id] ?? null }))
  } satisfies OwnerHomePage);
}

/** /owner/vehicles, the Your cars tab (app/owner/vehicles/page.tsx). */
async function carsPage(c: C) {
  const o = await owner(c);
  if (!o) return NOT_OWNER();
  const { u, home } = o;
  const [referredRaw, signRaw, terms, limits, view] = await Promise.all([
    rpc('server_owner_referred_cars', { p_by: u.id }, SR).catch(() => null),
    rpc('server_referral_agreements', { p_by: u.id }, SR).catch(() => null),
    rpc('server_owner_car_terms', { p_by: u.id }, SR).catch(() => null) as Promise<unknown>,
    home.fleet_supplier || !home.vehicles.length ? Promise.resolve(null) : rpc('server_owner_price_limits', { p_by: u.id }, SR).catch(() => null) as Promise<unknown>,
    (await data()).ownerView(u, home)]);
  const stages = home.kind === 'partner' || !home.vehicles.length ? null : await door<Stages>(u.id, 'ops_read', 'owner_stages', { owner_id: home.owner.id }).catch(() => null);
  const referred = (referredRaw as unknown as Array<{ vehicle_id: string; name: string | null; fleet_number: string | null; share_bps: number; days_booked_30: number; bookings_month: number; revenue_month_cents: number; revenue_3m_cents: number; share_paid_cents: number; upcoming: Array<{ pickup_at: string; return_at: string }> }> | null) ?? [];
  const toSign = ((signRaw as unknown as Array<{ link_id: string; referred: string; status: string }> | null) ?? []).filter((r) => r.status !== 'signed');
  const t = terms as CarTermsData | null;
  const l = limits as PriceLimitsData | null;
  const { months, live, photo, bookings } = view;
  const nextOf = (id: string) => upcoming(bookings.filter((b) => b.vehicle_id === id), new Date(), 1)[0] ?? null;
  const STATE: Record<string, string> = { not_set: 'Being set', pending: 'To sign', signed: 'Signed', fixed: 'Fixed' };
  return ok({
    partner: home.kind === 'partner',
    tabs: [{ key: 'cars', label: CARS_TAB_LABELS.cars }, { key: 'bookings', label: CARS_TAB_LABELS.bookings }, ...(referred.length ? [{ key: 'referred', label: CARS_TAB_LABELS.referred }] : [])],
    toSign: toSign.map((r) => ({ label: CARS.referralLine(r.referred), href: `/owner/referral-agreement/${r.link_id}` })),
    cars: withStageNext(home.vehicles, stages).map((v) => carCard(v, { trackers: home.trackers_available, photo: photo[v.vehicle_id], live: live[v.vehicle_id], month: carThisMonth(months, v.vehicle_id), next: nextOf(v.vehicle_id) })),
    terms: t && t.cars.length ? { note: CARS.termsNote(t.notice_days), rows: inCarsOrder(t.cars, home.vehicles).map((x) => {
      const flat = x.pay?.arrangement === 'flat_monthly';
      const f = x.scheduled[0];
      const coming = x.pay?.next ? (x.pay.next.arrangement === 'flat_monthly' ? payLine(x) : `From ${fmtDay(x.pay.next.from)}: revenue share again`)
        : x.awaiting ? { label: `Updated Vehicle Schedule to sign (from ${fmtDay(x.awaiting.effective_from)})`, href: `/owner/sign/schedule/${x.awaiting.change_id}` }
        : f ? `From ${fmtDay(f.from)}: ${termMoney(f.insurance_fee_cents)} insurance, ${termMoney(f.tracker_fee_cents)} tracker, ${pc(f.revenue_share_bps)}` : 'Nothing';
      return { vehicle_id: x.vehicle_id, name: x.name, state: `${STATE[x.state] ?? x.state}${x.schedule_number ? `, ${x.schedule_number}` : ''}`,
        insurance: flat ? 'None' : termMoney(x.current.insurance_fee_cents), tracker: flat ? 'None' : termMoney(x.current.tracker_fee_cents),
        share: flat ? `Flat ${termMoney(x.pay!.monthly_cents)} a month` : pc(x.current.revenue_share_bps), since: sinceLine(x), coming };
    }) } : null,
    limits: l ? { min_daily_cents: l.owner.min_daily_cents, max_daily_cents: l.owner.max_daily_cents } : null,
    referred: referred.map((x) => ({ vehicle_id: x.vehicle_id, title: `${x.name ?? 'Car'}${x.fleet_number ? ` · ${x.fleet_number}` : ''}`, share: `Your share: ${(x.share_bps / 100).toFixed(x.share_bps % 100 ? 2 : 0)} points of its revenue`,
      rows: [['Used in the last 30 days', `${Math.round((Number(x.days_booked_30) / 30) * 100)}% (${Number(x.days_booked_30).toFixed(1)} days)`], ['Bookings this month', String(x.bookings_month)],
        ['Revenue this month', cents(x.revenue_month_cents)], ['Revenue, last 3 months', cents(x.revenue_3m_cents)], ['Referral share paid to you', cents(x.share_paid_cents)]] as Array<[string, string]>,
      booked: x.upcoming.slice(0, 6).map((b) => `${when(b.pickup_at)} to ${when(b.return_at)}`) }))
  } satisfies OwnerCarsPage);
}

const TZ = 'America/Toronto';
const ymd = (dt: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(dt);
const dm = (iso: string) => { const dt = new Date(iso); return { d: new Intl.DateTimeFormat('en-CA', { timeZone: TZ, day: 'numeric' }).format(dt), m: new Intl.DateTimeFormat('en-CA', { timeZone: TZ, month: 'short' }).format(dt).replace('.', '') }; };
const EXPENSE: Record<string, string> = { cleaning: 'Cleaning', repair: 'Repair', fuel: 'Fuel', platform_fee: 'Platform fee', other: 'Other' };
const tlView = (t: Tl, title: string): TimelineView | null => (t.rows.length ? { title, weeks: t.weeks, today: t.today, rows: t.rows.map((r) => ({ vehicle_id: r.vehicle_id, name: r.name, bars: r.bars.map((b) => ({ id: b.id, left: b.left, width: b.width, kind: b.kind, title: b.title })) })) } : null);

/** /owner/vehicles?tab=bookings (app/owner/vehicles/BookingsTab.tsx and RentalHistory.tsx); /owner/bookings redirects there. */
async function bookingsPage(c: C) {
  const o = await owner(c);
  if (!o) return NOT_OWNER();
  const { u, home } = o;
  const d = await data();
  const q: HistoryQuery = { car: c.query.get('hcar') || null, sort: c.query.get('order'), page: Math.max(1, Number(c.query.get('page')) || 1) };
  const { listSort } = await import('@/server/list-sorts');
  const newest = (await listSort(q.sort ?? undefined, 'owner-rental-history', ['newest', 'oldest'])) === 'newest';
  const [list, h] = await Promise.all([d.ownerBookings(u), d.ownerRentalHistory(u, q, newest).catch(() => null)]);
  const now = new Date();
  const [y, mo] = ymd(now).split('-').map(Number) as [number, number];
  const bookable = home.vehicles.filter((v) => !['exited', 'total_loss', 'declined'].includes(v.status)).map((v) => ({ id: v.vehicle_id, name: v.name }));
  const cars = home.vehicles.filter((v) => v.status !== 'declined').map((v) => ({ vehicle_id: v.vehicle_id, name: v.name }));
  const asked = c.query.get('car');
  const car = asked && cars.some((x) => x.vehicle_id === asked) ? asked : null;
  const t = now.getTime();
  const sorted = sortBookings(list, t, car);
  const todayStart = Date.parse(torontoInstant(ymd(now), '00:00') ?? '') || t;
  const shownCars = car ? cars.filter((x) => x.vehicle_id === car) : cars;
  const ahead = windowFor('upcoming', todayStart), back = windowFor('past', todayStart);
  const card = (b: (typeof list)[number]): BookingCard => {
    const v = b.owner_view ?? (b.rental_charge_cents === null ? 'booked' : 'full');
    const mny = bookingMoney(b);
    const n = nights(b);
    return { id: b.booking_id, from: dm(b.pickup_at), to: dm(b.return_at), car: b.vehicle_name, number: v !== 'unavailable' ? b.booking_number : null, pill: statusOf(b),
      range: `${when(b.pickup_at)} to ${when(b.return_at)}`, days: BOOKINGS.days(n),
      lines: [...(v !== 'unavailable' && b.renter_name ? [BOOKINGS.renter(`${b.renter_name}${b.renter_mobile ? `, ${b.renter_mobile}` : ''}`)] : []),
        ...(b.owner_expenses ?? []).map((e) => `Booking expense: ${EXPENSE[e.category] ?? e.category} ${cents(-e.amount_cents)}, ${e.reason}${e.receipt ? ' (receipt on file)' : ''}`),
        ...(b.booking_share_bps !== null && b.booking_share_bps !== undefined ? [`Revenue Share for this booking: ${(b.booking_share_bps / 100).toFixed(2).replace(/\.?0+$/, '')}%`] : [])],
      moneyLabel: mny.kind === 'amount' ? mny.label : BOOKINGS.money, amount: mny.kind === 'amount' ? cents(mny.cents ?? 0) : mny.label, note: mny.note, kind: mny.kind };
  };
  const bucket = (k: 'trip' | 'upcoming' | 'past', label: string, max?: number) => {
    const l = sorted[k];
    const tt = l.length ? bucketTotals(l) : null;
    return { key: k, label, count: l.length, cards: (max ? l.slice(0, max) : l).map(card), older: max && l.length > max ? BOOKINGS.older(max, l.length) : null,
      totals: tt ? [[BOOKINGS.totals.bookings, String(tt.bookings)], [BOOKINGS.totals.days, String(tt.days)], [BOOKINGS.totals.shown, tt.shown ? cents(tt.cents) : BOOKINGS.totals.none],
        ...(tt.onStatement > 0 ? [[BOOKINGS.totals.toCome, BOOKINGS.totals.withStatement(tt.onStatement)]] : [])] as Array<[string, string]> : null };
  };
  const month = (year: number, m0: number): CalendarMonth => {
    const first = new Date(Date.UTC(year, m0, 1));
    const n = new Date(Date.UTC(year, m0 + 1, 0)).getUTCDate();
    const iso = (dd: number) => `${year}-${String(m0 + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    const on = (s: string) => list.filter((b) => ymd(new Date(b.pickup_at)) <= s && ymd(new Date(b.return_at)) >= s);
    const count = list.filter((b) => ymd(new Date(b.return_at)) >= iso(1) && ymd(new Date(b.pickup_at)) <= iso(n)).length;
    return { title: new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first), summary: count ? BOOKINGS.calSome(count) : BOOKINGS.calNone, lead: first.getUTCDay(),
      days: Array.from({ length: n }, (_, i) => ({ d: i + 1, booked: on(iso(i + 1)).slice(0, 2).map((b) => ({ id: b.booking_id, label: b.booking_number ?? 'Unavailable', own: b.booking_type === 'owner' })) })) };
  };
  const pages = h ? pageCount(h.count) : 1;
  const page = Math.min(q.page, pages);
  return ok({
    cars, car, first: firstBucket(sorted), bookable,
    ahead: tlView(timeline(list, shownCars, ahead.from, ahead.days, t), BOOKINGS.next6), back: tlView(timeline(list, shownCars, back.from, back.days, t), BOOKINGS.last6),
    buckets: [bucket('trip', BUCKETS[0]![1]), bucket('upcoming', BUCKETS[1]![1]), bucket('past', BUCKETS[2]![1], 12)],
    history: h ? {
      failed: false, totals: [[HISTORY.rentals, String(h.count)], [HISTORY.days, String(h.days)], [HISTORY.earned, cents(h.earned_cents)], [HISTORY.notOn, String(h.not_on_statement)]],
      cars: h.cars.map((x) => ({ vehicle_id: x.vehicle_id, label: carText({ car: x.name, plate: x.plate }) })),
      showing: h.rows.length ? HISTORY.showing(h.count ? h.offset + 1 : 0, h.offset + h.rows.length, h.count, newest) : null,
      empty: h.rows.length ? null : q.car ? HISTORY.noneCar : HISTORY.none,
      rows: h.rows.map((r) => ({ id: `${r.booking_id}-${r.vehicle_id}`, booking: r.booking_number ?? '', car: carText(r), pickup: torontoWhen(r.pickup_at), ret: torontoWhen(r.return_at), days: r.days, status: stateLabel(r.state), earned: earnedText(r) })),
      page, pages, newest, car: q.car
    } : { failed: true, totals: [], cars: [], showing: null, empty: null, rows: [], page: 1, pages: 1, newest, car: q.car },
    calendar: [month(y, mo - 1), month(mo === 12 ? y + 1 : y, mo % 12)]
  } satisfies OwnerBookingsPage);
}

const EXIT_ALLOWED = ['ready_to_list', 'available', 'on_rent', 'cleaning', 'out_of_service'];
const monthsText = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

/** /owner/vehicles/[id] (app/owner/vehicles/[id]/page.tsx). */
async function vehiclePage(c: C) {
  const id = c.params.id!;
  if (!UUID.test(id)) return fail('not_found', 'Vehicle not found', 404);
  const o = await owner(c);
  if (!o) return NOT_OWNER();
  const { u: user, home } = o;
  const v = home.vehicles.find((x) => x.vehicle_id === id);
  if (!v) return fail('not_found', 'Vehicle not found', 404);
  const d = await data();
  const view = await d.ownerView(user, home, { months: 12 });
  const bookings = view.bookings.filter((b) => b.vehicle_id === id);
  const live = view.live[id]!;
  const withUs = !['declined', 'exited', 'total_loss', 'withdrawn'].includes(v.status);
  const fleetCar = home.fleet_supplier ? home.fleet_lease?.cars.find((x) => x.vehicle_id === id) ?? null : null;
  const { onboardingData } = await import('@/server/onboarding');
  const listable = !['exited', 'total_loss', 'declined'].includes(v.status) && v.management_mode !== 'turo_only';
  const [loc, leaving, service, ob, stages, limits, termsAll, handoffs, current] = await Promise.all([
    withUs ? door<OwnerLoc>(user.id, 'ops_read', 'owner_car_location', { vehicle: id }).catch(() => null) : Promise.resolve(null),
    door<{ terms: ExitTerms; buyouts: BuyoutRow[] }>(user.id, 'ops_read', 'owner_buyouts', { vehicle_id: id }).catch(() => null),
    !['declined', 'exited', 'total_loss'].includes(v.status) ? door<OwnerHistory>(user.id, 'ops_read', 'maint_owner', { vehicle_id: id }).catch(() => null) : Promise.resolve(null),
    v.checklist ? onboardingData(user.id, 'ops_read', { owner_id: home.owner.id, vehicle_id: id }) : Promise.resolve(null),
    v.checklist && !home.fleet_supplier ? door<Stages>(user.id, 'ops_read', 'owner_stages', { vehicle_id: id }).catch(() => null) : Promise.resolve(null),
    fleetCar ? Promise.resolve(null) : (rpc('server_owner_price_limits', { p_by: user.id }, SR).catch(() => null) as Promise<unknown>),
    fleetCar ? Promise.resolve(null) : (rpc('server_owner_car_terms', { p_by: user.id }, SR).catch(() => null) as Promise<unknown>),
    rpc('server_owner_handoffs' as never, { p_by: user.id, p_vehicle: id } as never, { ...SR, skipViewAs: true }).catch(() => null) as Promise<unknown>,
    // the site shows Listing photos (StartListing) only while no listing capture is open
    listable ? door<{ intake_id: string; open: boolean } | null>(user.id, 'ops_read', 'listing_current', { vehicle: id }).catch(() => null) : Promise.resolve(null)]);
  // while a listing is open the site draws its steps and the photo capture (ListingSteps, ListingCapture) in its place
  const [cap, prog, lsteps] = current?.open
    ? await Promise.all([door<{ intake_id: string }>(user.id, 'ops_read', 'listing_capture', { intake: current.intake_id }).catch(() => null),
      door<Record<string, unknown>>(user.id, 'ops_read', 'listing_progress', { intake: current.intake_id }).catch(() => null),
      door<unknown>(user.id, 'ops_read', 'listing_steps', { intake: current.intake_id }).catch(() => null)])
    : [null, null, null];
  const events = (loc as OwnerLoc | null)?.tracker ? await door<{ days: number; events: OwnerEvent[] }>(user.id, 'ops_read', 'owner_tracker_events', { vehicle: id }).catch(() => null) : null;
  const terms: ExitTerms = leaving?.terms ?? { exit_notice_months: 2, free_retransfer_months: 6, buyout_premium_bps: 1000 };
  const exit = home.exits.find((x) => x.vehicle_id === id && x.status === 'notice');
  const buyout = leaving?.buyouts.find((b) => b.status === 'offered' || b.status === 'accepted') ?? null;
  const lastDeclined = leaving?.buyouts.find((b) => b.status === 'declined') ?? null;
  const track = (stages as Stages | null)?.cars.find((x) => x.vehicle_id === id) ?? null;
  const kinds = track ? uploadKinds(track).filter((k) => UPLOAD_TEXT[k]) : [];
  const docDone = (k: string) => track?.stages.flatMap((x) => x.items).find((i) => i.kind === k)?.done ?? false;
  const l = limits as PriceLimitsData | null;
  const carLimits = l?.cars.find((x) => x.vehicle_id === id) ?? null;
  const carTerms = (termsAll as CarTermsData | null)?.cars.find((x) => x.vehicle_id === id) ?? null;
  const noticeText = terms.exit_notice?.text ?? monthsText(terms.exit_notice_months);
  const pctB = `${terms.buyout_premium_bps / 100}%`;
  const ho = (handoffs as Array<{ kind: 'pickup_from_owner' | 'return_to_owner'; at: string; odometer_km: number | null; notes: string | null; photos: unknown[]; recorded_by_name: string | null }> | null) ?? [];
  const L = loc as OwnerLoc | null;
  return ok({
    vehicle_id: id, name: v.name, photo: photoView(view.photo[id]), pill: pillOf(live, ''),
    kicker: `${plateMissing(v.plate) ? HOME.plateToCome : v.plate} · ${MODE_LABEL[v.management_mode] ?? v.management_mode}`,
    badge: v.onboarding_status && v.onboarding_status !== 'enrolled' ? ONBOARDING_STATUS[v.onboarding_status] ?? v.onboarding_status : v.status.replace(/_/g, ' '),
    plateStep: plateMissing(v.plate) && !['exited', 'total_loss', 'declined'].includes(v.status),
    stages: track ? stagesView(stages as Stages, VEHICLE.stepsTitle, id) : null,
    onboarding: !track && v.checklist && ob ? checklistView(ob.overview, VEHICLE.onboarding, id) : null,
    uploads: track && kinds.length ? kinds.map((k) => ({ kind: k, title: UPLOAD_TEXT[k]!.title, hint: UPLOAD_TEXT[k]!.hint, done: docDone(k) })) : null,
    photos: v.checklist && v.status === 'onboarding' && !track ? [
      { kind: 'ownership_permit', title: UPLOAD_TEXT.ownership_permit!.title, hint: UPLOAD_TEXT.ownership_permit!.hint, done: v.checklist.some((x) => x.code === 'documents' && x.status === 'done') },
      ...(!home.fleet_supplier ? [{ kind: 'finance_party_permission', title: 'Lender or lessor permission', hint: 'If your vehicle is financed or leased: their written permission.', done: false },
        { kind: 'owner_insurance_proof', title: UPLOAD_TEXT.owner_insurance_proof!.title, hint: UPLOAD_TEXT.owner_insurance_proof!.hint, done: false }] : [])] : null,
    estimate: v.checklist && v.status === 'onboarding' && !track && v.estimate_cents !== null && !home.fleet_supplier ? VEHICLE.estimate(money(v.estimate_cents)) : null,
    listing: listable && !current?.open ? (v.listing_path ? VEHICLE.listingOn : VEHICLE.listingNew) : null,
    capture: cap ? { cap, steps: lsteps ?? null, progress: prog?.[cap.intake_id] ?? null } : null,
    months: live.key !== 'onboarding' ? monthsView(view.months) : null,
    coming: upcoming(bookings, new Date(), 5).map((b) => comingView(b, b.booking_number ?? 'Unavailable', true)),
    handoffs: ho.length ? ho.map((h) => ({ title: `${h.kind === 'pickup_from_owner' ? 'Pickup from owner' : 'Return to owner'} ${when(h.at)}${h.odometer_km != null ? ` · ${h.odometer_km.toLocaleString('en-CA')} km` : ''}${h.recorded_by_name ? ` · by ${h.recorded_by_name}` : ''}`, notes: h.notes, photos: h.photos.length })) : null,
    location: L ? { line: locationLine(L, Date.now()), at: L.pos ? when(L.pos.at) : null, map: L.pos ? mapLink(L.pos) : null,
      tripsTitle: L.tracker ? (L.trips.length ? `Trips in the last ${L.days} days` : `No trips in the last ${L.days} days.`) : null,
      trips: L.tracker ? L.trips.map((tr) => `${when(tr.started_at)}: ${tr.km} km`) : [], note: L.tracker ? 'You see your car\'s location and trips only, never the renter or the booking.' : null } : null,
    tracker: L?.tracker ? (events ? events.events.map((e) => `${e.title ?? eventLabel(e)}: ${e.what} (${when(e.at)})${mapUrl(e) ? '' : ''}`) : null) : null,
    trackerNote: L?.tracker ? (events && !events.events.length ? `Nothing recorded in the last ${events.days} days: no speeding, harsh driving, tampering or pound alerts. We tell you by email, text or the app when there is one, as your notification settings say.`
      : events ? 'CarmaCars handles each one with the renter. You see the event and the place only, never the renter or the booking.' : 'The tracker alerts could not be read. Reload the page.') : null,
    bookings: bookings.filter((b) => (b.owner_view ?? 'full') !== 'unavailable').map((b) => {
      const vw = b.owner_view ?? (b.rental_charge_cents === null ? 'booked' : 'full');
      return { id: b.booking_id, title: vw === 'unavailable' ? 'Unavailable' : [b.booking_number].filter(Boolean).join(' · ') + (b.booking_type === 'owner' ? ' · Your booking' : ''),
        amount: bookingMoney(b).kind === 'amount' ? cents(b.rental_charge_cents ?? 0) : bookingMoney(b).label,
        meta: [`${when(b.pickup_at)} to ${when(b.return_at)}`, statusOf(b).label, ...(vw !== 'unavailable' && b.renter_name ? [`${b.renter_name}${b.renter_mobile ? `, ${b.renter_mobile}` : ''}`] : []), ...(vw === 'booked' ? ['Amounts on your statement once approved'] : [])] };
    }),
    service: service ? { km: kmLines(service), tires: service.tires ? `Tires on the car: ${service.tires.season}${service.tires.tread_mm !== null ? `, ${service.tires.tread_mm} mm of tread` : ''}.` : null,
      due: service.items.filter((i) => i.status === 'overdue' || i.status === 'due_soon').map((i) => `${i.label}: ${STATUS_LABEL[i.status].toLowerCase()}${i.detail ? ` (${i.detail})` : ''}`),
      records: service.records.map((r) => ({ title: r.items ?? 'Service', amount: r.billed_to_you_cents !== null ? cents(r.billed_to_you_cents) : '', meta: [day(r.done_on), ...(r.odometer_km ? [`${r.odometer_km.toLocaleString('en-CA')} km`] : []), ...(r.shop ? [r.shop] : []), `Paid by: ${r.paid_by}`] })),
      checkins: (service.checkins ?? []).map((x) => ({ title: x.summary, meta: [day(x.done_on), ...(x.odometer_km ? [`${x.odometer_km.toLocaleString('en-CA')} km`] : []), ...(x.tread_mm !== null ? [`Tread ${x.tread_mm} mm`] : []), ...(x.next_service ? [`Next: ${x.next_service}`] : [])] })) } : null,
    invoices: home.fleet_supplier ? null : home.invoices.filter((i) => i.vehicle_id === id).map(invoiceView),
    fleet: fleetCar ? [['Tier', fleetCar.tier === 'troubled' ? 'Troubled' : 'Regular'], ['Lease a month', fleetCar.monthly_cents !== null ? money(fleetCar.monthly_cents) : ''],
      ['On the lease since', fleetCar.delivered_on ? day(fleetCar.delivered_on) : 'When we approve the car'], ['Next payment', fleetCar.next_payment_on ? day(fleetCar.next_payment_on) : 'After approval']] : null,
    terms: fleetCar ? null : [['Insurance Fee', v.insurance_fee_cents !== null ? `${money(v.insurance_fee_cents)} a month` : 'Being set'], ...(home.trackers_available ? [['Tracker Fee', v.tracker_fee_cents !== null ? `${money(v.tracker_fee_cents)} a month` : '']] as Array<[string, string]> : []),
      ['Revenue Share', v.revenue_share_bps !== null ? `${(v.revenue_share_bps / 100).toFixed(2).replace(/\.?0+$/, '')}%` : ''], ['Enrollment Date', v.enrollment_date ? day(v.enrollment_date) : 'When we confirm in writing'],
      ['Listing', v.listing_path ? VEHICLE.seeListing : VEHICLE.notListed]],
    listingPath: v.listing_path, trackerLater: !home.trackers_available && home.tracker_pending.includes(id) ? TRACKER_LATER : null,
    termsHistory: carTerms ? [...(carTerms.pay?.arrangement === 'flat_monthly' ? [`How you are paid: ${payLine(carTerms)}. We pay you this amount every month, rented or not (part months by the day); there is no Revenue Share and no insurance or tracker fee for this car while it lasts, and the rentals stay with CarmaCars.`] : []),
      `${carTerms.pay?.arrangement === 'flat_monthly' ? 'Your terms for revenue share:' : 'In force:'} ${termMoney(carTerms.current.insurance_fee_cents)} insurance and ${termMoney(carTerms.current.tracker_fee_cents)} tracker a month, ${pc(carTerms.current.revenue_share_bps)} Revenue Share, since ${sinceLine(carTerms).replace(/^From/, 'from')}.`,
      ...carTerms.scheduled.map((p) => `From ${fmtDay(p.from)}: ${termMoney(p.insurance_fee_cents)} insurance, ${termMoney(p.tracker_fee_cents)} tracker, ${pc(p.revenue_share_bps)} Revenue Share.`)] : [],
    limits: l && carLimits ? { car: { min_daily_cents: carLimits.car.min_daily_cents, max_daily_cents: carLimits.car.max_daily_cents }, owner: limitsText(l.owner) } : null,
    leaving: {
      notice: exit ? VEHICLE.noticeGiven(day(exit.exit_date), exit.retransfer_fees_paid_by === 'carmacars' ? 'CarmaCars' : 'you') : null,
      buyout: !exit && buyout ? [VEHICLE.buyout(buyoutStatus(buyout.status), day(buyout.offered_on), day(buyout.closes_by)), buyout.value_note, ...(buyout.decision_note ? [buyout.decision_note] : [])] : null,
      canGive: !exit && !buyout && EXIT_ALLOWED.includes(v.status), canBuy: !exit && !buyout && EXIT_ALLOWED.includes(v.status) && !home.fleet_supplier,
      noticeText: `${noticeText}' notice, on this vehicle only. The Exit Date is the end of the notice or, if later, the end of a rental in progress. Under ${monthsText(terms.free_retransfer_months)} on our fleet policy you pay the transfer-back registry fees; after ${monthsText(terms.free_retransfer_months)} we do. The final month's Insurance Fee comes from your prepaid last month; any unused part is refunded.`,
      buyText: `Want us to buy this car? We can buy it for its Canadian Black Book value plus ${pctB}, plus any sales tax. Ask with ${noticeText}' notice; we answer by the end of it. Any lender or lease company is paid from the price first.`,
      confirmNotice: `I give ${noticeText}' notice to take this vehicle out of the program. My other vehicles are not affected.`,
      confirmBuy: `I offer to sell this car to CarmaCars for its Canadian Black Book value plus ${pctB}, with ${noticeText}' notice. The car keeps earning until then.`,
      stop: !exit && !buyout && !EXIT_ALLOWED.includes(v.status) ? (v.status === 'onboarding' ? VEHICLE.onboardingStop : VEHICLE.noNotice) : null,
      declined: !exit && !buyout && lastDeclined ? VEHICLE.declined(day(lastDeclined.offered_on), lastDeclined.decision_note ?? null) : null
    }
  } satisfies OwnerVehiclePage);
}

/** /list-your-car/apply (app/list-your-car/apply/page.tsx): the program's facts, the draft on the account, the owner on file. */
async function applyStart(c: C) {
  const { blankOwner, blankVehicle, readCalc } = await import('@/features/app-words/owner-apply');
  const u = c.user ? { id: c.user.id, email: c.user.email } : null;
  const roles = u ? await rolesOf(u.id).catch(() => null) : null;
  const applicant = u && !(roles && (roles.admin || roles.va || roles.field)) ? u : null;
  const { readToken } = await import('@/server/links');
  const [facts, draft, home, invite] = await Promise.all([
    rpc('server_owner_program_facts', {}, SR) as unknown as Promise<Record<string, unknown> & { fleet_lease?: { regular_cents: number; troubled_cents: number } }>,
    applicant ? rpc('load_form_draft', { p_form_code: 'owner_application', p_user: applicant.id }, SR).catch(() => null) as Promise<unknown> : Promise.resolve(null),
    applicant ? (await data()).ownerHome(applicant).catch(() => null) : Promise.resolve(null),
    readToken<{ e?: string; n?: string; s?: string }>('owner-invite', c.query.get('invite'))]);
  const dd = (draft as { data?: Record<string, unknown> & { owner?: object; vehicles?: unknown[]; step?: number; started?: boolean; calc?: unknown; invite?: string } } | null)?.data;
  const owner: Record<string, unknown> = { ...blankOwner(), ...(dd?.owner ?? {}) };
  if (home) {
    const o = home.owner;
    const keep = (k: string, v: unknown) => { owner[k] ||= v ?? ''; };
    keep('owner_type', o.owner_type); keep('first_name', o.first_name); keep('last_name', o.legal_name.split(' ').slice(1).join(' ')); keep('corporation_name', o.corporation_name);
    keep('corporation_number', o.corporation_number); keep('signing_officer_title', o.signing_officer_title); keep('address_line1', o.address_line1); keep('city', o.city);
    keep('province', o.province || 'ON'); keep('postal_code', o.postal_code); keep('email', o.email); keep('phone', o.phone); keep('hst_number', o.hst_number);
  }
  if (!owner.email && applicant) owner.email = applicant.email;
  const fleetOnFile = !!home?.fleet_supplier;
  if (fleetOnFile) Object.assign(owner, { owner_type: 'corporation', route: 'fleet_supplier' });
  else if (!home && c.query.get('route') === 'fleet' && !owner.owner_type) Object.assign(owner, { owner_type: 'corporation', route: 'fleet_supplier' });
  if (invite?.e) owner.email ||= invite.e;
  if (invite?.n) { const [first, ...rest] = invite.n.split(' '); owner.first_name ||= first ?? ''; owner.last_name ||= rest.join(' '); }
  const vehicles = (dd?.vehicles ?? []) as unknown[];
  const sp = Object.fromEntries(['year', 'make', 'model', 'vin', 'est'].map((k) => [k, c.query.get(k) ?? undefined]));
  const calc = readCalc(sp);
  const initial: Record<string, unknown> = { step: Math.min(3, Math.max(0, dd?.step ?? 0)), owner, vehicles, active: vehicles.length ? -1 : 0, ...(invite?.s ? { invite: c.query.get('invite') } : dd?.invite ? { invite: dd.invite } : {}),
    started: dd?.started ?? (!!home && !!owner.first_name && !!owner.phone && !!owner.email) };
  if (calc) {
    initial.calc = calc;
    if (!vehicles.length) initial.vehicles = [{ ...blankVehicle('calc'), vin: calc.vin ?? '', year: calc.year ? String(calc.year) : '', make: calc.make ?? '', model: calc.model ?? '' }];
  } else if (dd?.calc) initial.calc = dd.calc;
  if ((initial.step as number) > 0 && !(initial.vehicles as unknown[]).length) initial.step = 0;
  const fleetFacts = home?.fleet_lease?.terms ? { regular_cents: home.fleet_lease.terms.regular_cents, troubled_cents: home.fleet_lease.terms.troubled_cents } : facts.fleet_lease ?? null;
  return ok({ initial, facts, signedIn: !!applicant, ownerOnFile: !!home, fleetOnFile, fleetFacts, resumed: dd ? vehicles.length : null });
}

/** /list-your-car/[slug] (features/chauffeur-owner/ChauffeurOwnerPage.tsx, the owner family) as page blocks. */
async function landing(c: C) {
  const { resolve, OWNER_INTENTS, FAMILY_CITIES, ownerPath: intentPath, ownerCityPath } = await import('@/features/chauffeur-owner/content');
  const slug = c.params.slug!;
  if (!resolve('owner', slug)) return fail('not_found', 'This page does not exist.', 404);
  const [{ specFor }, { fill, getTokens }] = await Promise.all([import('@/features/chauffeur-owner/page-meta'), import('@/lib/site')]);
  const spec = specFor('owner', slug);
  const t = await getTokens();
  const F = (x: string) => fill(x, t);
  return ok({
    page: spec.path.slice(1), title: F(spec.h1), h1: F(spec.h1), eyebrow: spec.kicker, lead: F(spec.lead),
    blocks: [
      { t: 'facts', rows: OWNER_LANDING.rows.map(([k, v]): [string, string] => [k, F(v)]) },
      ...spec.sections.flatMap((x): PageBlock[] => [{ t: 'h', text: F(x.h) }, { t: 'p', text: F(x.p) }]),
      { t: 'cta', label: OWNER_LANDING.cta, to: '/list-your-car/apply' },
      { t: 'h', text: OWNER_LANDING.stepsTitle },
      { t: 'steps', items: OWNER_LANDING.steps.map(([title, body]) => ({ title, body })) },
      { t: 'faq', title: OWNER_LANDING.faqTitle, items: spec.faq.map((q) => ({ question: F(q.question), answer: F(q.answer) })) },
      { t: 'h', text: OWNER_LANDING.moreTitle },
      { t: 'links', title: OWNER_LANDING.byNeed, items: OWNER_INTENTS.map((i) => ({ label: F(i.kicker), to: intentPath(i.slug) })) },
      { t: 'links', title: OWNER_LANDING.byCity, chips: true, items: FAMILY_CITIES.map((x) => ({ label: OWNER_LANDING.city(x.name), to: ownerCityPath(x.slug) })) },
      { t: 'links', items: [{ label: OWNER_LANDING.back, to: '/list-your-car' }] }]
  } satisfies PageDoc);
}

export const OWNER_CARS_H: AreaHandlers<keyof typeof OWNER_CARS> = {
  'owner.homePage': homePage,
  'owner.carsPage': carsPage,
  'owner.bookingsPage': bookingsPage,
  'owner.vehiclePage': vehiclePage,
  'owner.addPage': async (c) => { const o = await owner(c); return o ? ok({ ownerId: o.home.owner.id, fleet: !!o.home.fleet_supplier, partner: o.home.kind === 'partner' }) : NOT_OWNER(); },
  'owner.notOwner': async (c) => {
    const { portalsFor } = await import('@/server/portals');
    const r = await rolesOf(me(c).id).catch(() => null);
    return ok({ email: me(c).email, portals: r ? portalsFor(r).map((p) => ({ label: p.label, href: p.href })) : [], owner: !!r?.owner });
  },
  'owner.plate': async ({ params, body }) => (await import('@/server/actions/owner')).addOwnerPlate(params.id!, body.plate),
  'owner.exitNotice': async ({ params, body }) => (await import('@/server/actions/owner')).giveExitNotice(params.id!, body.reason, body.returnTo, body.confirmed),
  'owner.buyout': async ({ params, body }) => (await import('@/server/actions/owner')).requestBuyout(params.id!, body.note, body.confirmed),
  'owner.stage': async ({ params, body }) => {
    const { ownerStageAct } = await import('@/server/actions/owner-stages');
    if (body.op === 'appointment') {
      // the phone sends the Toronto wall clock it was given ("2026-12-10T09:30"), as the site's form does
      const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(body.at ?? '');
      const at = m ? torontoInstant(m[1]!, m[2]!) : null;
      if (!at) return fail('invalid', 'Enter the date and time of the appointment.');
      if (!(body.place ?? '').trim()) return fail('invalid', 'Which ServiceOntario centre? Its name or address.');
      return ownerStageAct(params.id!, { op: 'appointment', at, place: body.place!.trim() });
    }
    if (!body.fees_paid) return fail('invalid', 'Tick that the registry fees are paid.');
    return ownerStageAct(params.id!, { op: 'visited', fees_paid: true });
  },
  'owner.uploadStart': async ({ params, body }) => (await import('@/server/actions/owner')).createOwnerUpload(params.id!, body.kind, body.contentType, body.size),
  'owner.uploadDone': async ({ body }) => (await import('@/server/actions/owner')).confirmOwnerUpload(body.ticket),
  'owner.priceLimits': async ({ body }) => (await import('@/server/actions/owner')).saveOwnerPriceLimits({ scope: body.scope, vehicle_id: body.vehicle_id ?? null, min_daily_cents: body.min_daily_cents ?? null, max_daily_cents: body.max_daily_cents ?? null }),
  'owner.bookOwn': async ({ body }) => {
    // the phone sends the Toronto wall clock; the site's form sends the browser's instant
    const inst = (s: string) => { const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(s); return m ? torontoInstant(m[1]!, m[2]!) ?? '' : ''; };
    return (await import('@/server/actions/owner')).bookOwnCar(body.vehicle_id, inst(body.pickup), inst(body.ret), body.note, body.who, body.who === 'other' ? body.driver : undefined, body.ack);
  },
  'owner.appAnswer': async ({ params, body }) => (await import('@/server/actions/applications')).answerApplication(params.id!, body.reply),
  'apply.start': applyStart,
  'apply.save': async ({ body }) => (await import('@/server/actions/apply')).saveApplyDraft(body.state as never),
  'apply.vin': async ({ body }) => (await import('@/server/actions/apply')).lookupVin(body.vin),
  'apply.calc': async () => ok(await rpc('owner_calc_data', {}).catch(() => null)),
  'apply.models': async ({ body }) => (await import('@/server/actions/vin')).vinModels(body.make, body.year),
  'apply.methods': async ({ body }) => (await import('@/server/actions/apply')).methodOptions(body.held_by, body.title_status, body.mode),
  'apply.submit': async ({ body }) => (await import('@/server/actions/apply')).submitApplication(body.state as never, body.password, body.turnstile ?? null),
  'apply.link': async ({ body }) => (await import('@/server/actions/apply')).emailResumeLink(body.email),
  'apply.landing': landing,
  'vin.read': async (c) => {
    const { readVinPhoto, vinClientKey, VIN_PHOTO_RE } = await import('@/server/vin/read-photo');
    if (!VIN_PHOTO_RE.test(c.body.image)) return fail('invalid', 'Send a JPEG or PNG photo under 3 MB.', 400);
    const r = await readVinPhoto(c.body.image, c.user?.id ?? null, await vinClientKey((n) => c.req.headers.get(n)));
    return r.ok ? ok(r.vins) : fail(r.reason, r.message, 422);
  }
};
