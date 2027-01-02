import { stop } from '../../lib/clock.ts';
import 'server-only';
import { rpc } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { photoUrl } from '@/lib/photo';
import { getFleet, getSettings } from '@/lib/site';
import { when } from '@/features/agreement/model';
import { partDay, rentalDays } from '@/lib/rental-days';
import { renterStep } from '@/server/portal/next-step';
import { instantPath } from '@/server/portal/book-now';
import { AWAITING_SIGNATURE, STATUS, awaitingSignature, bookingPath, group, nextStep, progress } from '@/features/portal/status';
import { ourPlace } from '@/features/portal/our-place';
import { nextAction, onTripPage, splitActions, stageSummary, stages, todos } from '@/features/portal/next-action';
import { samePage, stageMilestones } from '@/features/portal/stage-hints';
import { docTitle, newestCopies } from '@/features/portal/document-copies';
import { quickLinks } from '@/features/portal/quick-links';
import { showNeeds, stillNeededOf } from '@/features/portal/still-needed';
import { depositOnly, signPayOf, signPayOpen, signPayWords } from '@/features/portal/sign-pay';
import { extendable, mapLink, moneyParts, shortWhen, tripClock } from '@/features/portal/trip-model';
import { carTitle, ourAddress, tripPhoto } from '@/features/portal/trip';
import { chargesFirst, placeText, priceLabel } from '@/features/portal/Blocks';
import { licenceState, renterMissing } from '@/features/portal/LicenceNotice';
import { returnReportable, selfPickupOffered } from '@/features/returns/claim';
import { STAGES, type Walk } from '@/features/walkthrough/model';
import { accidentSteps, coverageBlock, type AccidentCardData } from '@/features/accident-card/model';
import { incidentHref } from '@/features/incident-cards/digital';
import { READING_CHARGE_KEYS } from '@/features/handover/reading';
import { signOnSite } from './site-signing';
import { nextLine } from '@/features/checkins/model';
import { WIZ } from '@/features/booking/wizard-copy';
import { cardOn, type RenterEtransfer } from '@/features/money/card-pay';
import type { HandoverReportData } from '@/features/handover/types';
import type { MyAddons } from '@/features/addons/PortalAddons';
import type { BookingSummary, MyBooking } from '@/features/portal/types';
import type { Photo, SiteSettings } from '@/lib/types';
import type { TipOptions } from '@/features/money/tips';
import type { RequestNote } from '@/server/actions/portal';
import type { AddonBox, BookingView, DetailsView, Hero, HomeView, LoyaltyView, NextActionView, Price, ProtectionView, StatusView, TodoView, TrackView, TripRow } from '@/features/mobile-api/renter-views';
import { TITLE, changeText, label, planText, whatHappens, type ProtectionOptions } from '@/features/protection/model';
import { addonNotes, addonPrice, selectable } from '@/features/addons/model';
import { ladderView, type RewardsState } from '@/features/rewards/types';
import { stampsOf, tierMember } from '@/features/loyalty/stamps';
import type { SavedDiscount } from '@/features/rewards/discounts';
import { cardName, type CardList } from '@/features/coverage/cards';
import { bookingDriverLinks } from '@/server/portal/driver-links';
import { askNow, depositView, onPlan, type DepositView } from '@/features/portal/after-trip';
import { afterTrip, askedNow, myBookings, myTripPhotos, reviewState } from '@/server/portal/data';
import { renterCheckin } from '@/server/checkins';
import { renterDetails } from '@/server/portal/renter-details';
import { cardPayments } from '@/server/card-provider';
import { door } from '@/server/door';
import { creditWords, homeOweRows, OWED_STATUSES, oweRows, type RenterBalance, type RenterOwed } from '@/features/portal/owed';
import { googleWalletReady, walletReady } from '@/server/wallet';
import type { SessionUser } from '@/lib/auth';

// REQ-844 slice 1: the renter's Trips page and booking page as the app draws them. The same reads as the site's pages
// (src/app/account/page.tsx and src/app/account/bookings/[number]/page.tsx), worded by the same functions, so the app
// shows the site's own words. Display only: every write goes through the site's server actions (handlers-renter.ts).
const SR = { role: 'service_role' as const };
const c$ = (cents: number) => money(cents, { cents: true });

export function statusOf(b: Pick<BookingSummary, 'status'> & { readiness?: unknown }): StatusView {
  const awaiting = awaitingSignature(b as BookingSummary);
  const s = STATUS[b.status as keyof typeof STATUS];
  const badge = awaiting ? 'badge--red' : s?.badge ?? '';
  return { label: awaiting ? AWAITING_SIGNATURE.label : s?.label ?? b.status, tone: badge.includes('red') ? 'red' : badge.includes('grey') || badge.includes('outline') ? 'muted' : 'dark',
    blurb: awaiting ? AWAITING_SIGNATURE.blurb : s?.blurb ?? '' };
}
const photoOf = (p: Photo | null, alt: string) => (p ? { url: photoUrl(p.path), alt } : null);

export function heroOf(b: BookingSummary | MyBooking, photo: Photo | null, settings: SiteSettings | null, o: { kmDriven?: number | null; prepaidFuel?: boolean; /** as TripHero (trip.tsx): undefined when it was not read */ deposit?: DepositView | null } = {}): Hero {
  const clock = tripClock(b);
  const addr = ourAddress(settings);
  const live = ['confirmed', 'on_rent'].includes(b.status);
  const place = (label: string, at: string, p: string | null, method: string, pickup: boolean) => ({ key: label.toLowerCase(), label, value: shortWhen(at), sub: placeText(ourPlace(p, addr), method, pickup), href: mapLink(p ?? addr) });
  const tiles = [
    place('Pickup', b.pickup_at, b.pickup_place, b.pickup_method, true),
    place('Return', b.return_at, b.return_place, b.return_method, false),
    { key: 'km', label: 'Kilometres', value: b.km_allowance_total ? `${b.km_allowance_total.toLocaleString('en-CA')} km` : 'Unlimited',
      sub: o.kmDriven !== null && o.kmDriven !== undefined ? `${o.kmDriven.toLocaleString('en-CA')} km driven` : b.km_allowance_total && b.overage_cents_per_km ? `included, then ${c$(b.overage_cents_per_km)} per km` : 'included', href: null },
    { key: 'fuel', label: 'Fuel', value: o.prepaidFuel ? 'Prepaid' : 'Same as pickup', sub: o.prepaidFuel ? 'return it at any level' : 'return it with the same fuel or charge', href: null },
    ...(live && (o.deposit === undefined ? b.deposit_cents > 0 : !!o.deposit) ? [{ key: 'deposit', label: 'Deposit', value: money(o.deposit?.amount_cents ?? b.deposit_cents), sub: o.deposit?.tile ?? 'refundable', href: null }] : []),
    { key: 'length', label: 'Length', value: rentalDays(b.billable_days, b.pickup_at, b.return_at), sub: partDay(b.billable_days, b.pickup_at, b.return_at) ? `return by ${when(b.return_at)}` : `${when(b.pickup_at, false)} to ${when(b.return_at, false)}`, href: null }
  ];
  return { number: b.booking_number, car: carTitle(b), subtitle: [b.vehicle_colour, b.car_code ? `car code ${b.car_code}` : null].filter(Boolean).join(' · ') || rentalDays(b.billable_days, b.pickup_at, b.return_at),
    photo: photoOf(photo, `${carTitle(b)}${b.vehicle_colour ? `, ${b.vehicle_colour}` : ''}`), status: statusOf(b),
    clock: clock ? { label: clock.label, until: clock.until, before: clock.before, after: clock.after, initial: clock.initial } : null, tiles };
}

/** NextActionPanel's split (splitActions); on the booking page without what its tiles do (onTripPage). */
function nextOf(a: ReturnType<typeof nextAction>, onBookingPage = false): NextActionView {
  const { shown, more } = splitActions(onBookingPage ? onTripPage(a.actions) : a.actions);
  return { kicker: a.kicker, headline: a.headline, detail: a.detail, urgent: a.urgent, actions: [...shown, ...more].map((x) => ({ key: x.key, label: x.label, href: x.href, primary: x.primary })), in_view: shown.length,
    deadline: a.deadline ? { label: a.deadline.label, at: a.deadline.at, late: a.deadline.late, soon: a.deadline.soon } : null };
}
/** skip: REQ-1430, the page the next-step button already opens (the to-do for it is not listed again, as on the site). */
function trackOf(b: MyBooking, licMissing: boolean, details: DetailsView | null = null, skip: string | null = null): TrackView {
  const t = stages(progress(b), b.status);
  return { summary: stageSummary(t).text, stages: stageMilestones(t, skip).map((m) => ({ key: m.key, label: m.label, state: m.state, hint: m.hint, href: m.href, yours: m.yours })),
    todos: todos(b.booking_number, stillNeededOf(b), quickLinks({ ...b, missing: b.readiness?.missing ?? null }, licMissing)).filter((t) => !t.href || !samePage(t.href, skip)), details };
}
export function priceOf(lines: Parameters<typeof priceLabel>[0][], hst: number, total: number, totalLabel: string, insurer: number | null | undefined, deposit: number | null): Price {
  return { lines: chargesFirst(lines).map((l) => ({ label: priceLabel(l), amount_cents: l.amount_cents })), hst_cents: hst, total_cents: total, total_label: totalLabel, insurer_cents: insurer || 0, deposit_cents: deposit };
}

/** REQ-1420: what is left before an open request becomes an offer by itself (a question from our team comes first). */
const openPath = async (b: MyBooking, userId: string) => (b.status === 'requested' && !b.info_requests.some((q) => q.status === 'open') ? instantPath(b.booking_number, userId) : null);

// ---------------------------------------------------------------- Trips (src/app/account/page.tsx)
export async function homeView(user: SessionUser): Promise<HomeView> {
  const { findBooking } = await import('@/server/portal/data');
  const [list, fleet, links, photos, settings] = await Promise.all([myBookings(user), getFleet(),
    rpc('server_my_account_links', { p_user: user.id }, SR).then((x) => x as unknown as { new: Array<{ kind: string; booking_number: string | null }>; driver_trips: Array<{ booking_number: string; pickup_at: string; return_at: string; vehicle_name: string; accepted: boolean }> }).catch(() => null),
    myTripPhotos(user), getSettings().catch(() => null)]);
  const cover = (slug: string | null) => fleet.find((c) => c.slug === slug)?.cover ?? null;
  const photo = (b: BookingSummary) => tripPhoto(photos, b, cover(b.slug));
  const { current, upcoming, past, nearest } = group(list);
  const raw = nearest ? await findBooking(user, nearest.booking_number) : null;
  // REQ-1314: a payment plan asks only for what is due by now (the site's own rule)
  const trip = raw && raw.booking_type !== 'owner' && ['confirmed', 'on_rent', 'returned'].includes(raw.status) ? await afterTrip(user, raw.id) : null;
  const plan = trip?.plan ?? null;
  const full = raw ? onPlan(raw, plan) : null;
  const step = full ? await renterStep(full, user.id) : null;
  const balance = askNow(full && ['confirmed', 'on_rent', 'returned'].includes(full.status) && !full.link_due
    ? Number(((await rpc('renter_balance', { p_booking: full.id, p_by: user.id }, SR).catch(() => null)) as unknown as { balance_cents?: number } | null)?.balance_cents ?? 0) : 0, plan);
  const lic = full && ['requested', 'offered', 'pending_payment', 'confirmed', 'on_rent'].includes(full.status) ? await licenceState(full.id, user.id) : null;
  const addr = ourAddress(settings);
  const lastClosed = !full ? past.find((b) => b.status === 'closed' && b.booking_type !== 'owner') ?? null : null;
  const reviewDue = lastClosed ? await reviewState(user, lastClosed.id).then((r) => !r.review && !!r.can_review).catch(() => false) : false;
  const target = full ?? (reviewDue ? lastClosed : null);
  const tStep = full ? step : target ? nextStep(target) : null;
  const now = target && tStep ? nextAction(target, tStep, { pickupPlace: placeText(target.pickup_place ?? addr, target.pickup_method, true), returnPlace: placeText(target.return_place ?? addr, target.return_method, false),
    balanceCents: balance, needs: stillNeededOf(target), reviewDue }) : null;
  const others = await askedNow(user, [...current, ...upcoming].filter((b) => b.id !== nearest?.id));
  const checkin = full && ['confirmed', 'on_rent'].includes(full.status) ? await renterCheckin(user.id, full.booking_number) : null;
  const phone = settings?.phone_display ?? settings?.phone ?? null;
  // the loyalty card and the saved discounts under the trips (r40 2423, queue 240)
  const [loyalty, codes, owed] = await Promise.all([loyaltyOf(user.id, list.filter((b) => b.status === 'closed' && b.booking_type !== 'owner').length),
    rpc('server_my_discounts' as never, { p_user: user.id } as never, SR).then((x) => (x ?? []) as unknown as SavedDiscount[]).catch(() => [] as SavedDiscount[]),
    rpc('renter_owed' as never, { p_by: user.id } as never, SR).then((x) => x as unknown as RenterOwed).catch(() => null)]);
  const row = (b: BookingSummary, isPast: boolean): TripRow => {
    const clock = tripClock(b);
    return { number: b.booking_number, car: carTitle(b), status: statusOf(b), meta: !isPast && clock ? clock.label : `${when(b.pickup_at, false)} to ${when(b.return_at, false)}`,
      photo: photoOf(photo(b), carTitle(b)), total: isPast && ['returned', 'closed'].includes(b.status) && b.renter_due_at_booking_cents > 0 ? c$(b.renter_due_at_booking_cents) : '', slug: b.slug ?? null, past: isPast, pickup_at: b.pickup_at };
  };
  const signPay = others.flatMap((b) => {
    const s = signPayOf(b);
    const w = signPayOpen(s) ? signPayWords(s) : null;
    if (!w) return [];
    return [{ number: b.booking_number, label: `${carTitle(b)}, ${b.booking_number}`, title: w.title, left: w.left, href: bookingPath(b.booking_number, 'checkout'), cta: w.cta }];
  });
  const view: HomeView = {
    empty: list.length === 0, next: now ? nextOf(now) : null,
    phone: phone && full && ['confirmed', 'on_rent'].includes(full.status) ? { display: phone, tel: settings?.phone ?? phone } : null,
    incident: full?.status === 'on_rent' ? incidentHref(full.booking_number) : null,
    track: full && ['requested', 'offered', 'pending_payment', 'confirmed', 'on_rent'].includes(full.status) ? trackOf(full, (renterMissing(lic)?.length ?? 0) > 0) : null,
    checkin: checkin?.on ? nextLine(checkin) : null, sign_pay: signPay, owed: homeOweRows(owed),
    hero: full ? heroOf(full, photo(full), settings, { deposit: trip ? depositView(trip.deposit, full.status) : undefined }) : null,
    others_title: current.length + upcoming.length > 1 && current.some((b) => b.id !== nearest?.id) ? 'Current and upcoming' : 'Upcoming',
    others: others.map((b) => row(b, false)), past: past.map((b) => row(b, true)), past_folded: current.length + upcoming.length > 0,
    driver_trips: (links?.driver_trips ?? []).map((d) => ({ number: d.booking_number, car: d.vehicle_name, dates: `${when(d.pickup_at)} to ${when(d.return_at)} · booking ${d.booking_number}`,
      note: d.accepted ? 'You accepted the agreement.' : 'Use the link in your email from CarmaCars to accept the agreement before pickup.' })),
    linked: links && links.new.length ? { bookings: links.new.filter((l) => l.kind === 'booking').map((l) => l.booking_number ?? ''), drivers: links.new.filter((l) => l.kind === 'driver').length } : null,
    loyalty, discounts: codes, book_now: full ? await openPath(full, user.id) : null
  };
  return [target, ...others].reduce((v, b) => (b ? signOnSite(v, b.booking_number, signPayOf(b).step === 'sign') : v), view);
}

// ---------------------------------------------------------------- one booking (src/app/account/bookings/[number]/page.tsx)
const CHANGE: Record<string, string> = { requested: 'asked for, waiting for our answer', proposed: 'suggested by us, waiting for your answer', approved: 'approved, waiting for your signature',
  applied: 'done', declined: 'declined', cancelled: 'withdrawn', expired: 'not accepted in time' };
const BADGE: Record<string, string> = { id_front: 'ID', id_back: 'ID', face: 'IMG', condition_report: 'PDF' };
const KIND: Record<string, string> = { rental_amendment: 'Booking amendment', rental_agreement: 'Rental agreement', receipt: 'Receipt', renter_statement: 'Statement', condition_report: 'Condition Report', coverage_proof: 'Proof of coverage', id_front: 'Licence, front', id_back: 'Licence, back', face: 'Selfie' };

export async function bookingView(user: SessionUser, b: MyBooking): Promise<BookingView> {
  const [files, thread, photos, fleet, s] = await Promise.all([
    door<Array<{ kind: string; key: string; title: string; at: string }>>(user.id, 'ops_read', 'files', { for: 'booking', id: b.id }).catch(() => []),
    rpc('my_booking_messages', { p_number: b.booking_number }, { role: 'authenticated', userId: user.id }).then((x) => (x ?? []) as unknown as unknown[]).catch(() => []),
    myTripPhotos(user), getFleet().catch(() => []), getSettings()]);
  const [addons, report, walk] = await Promise.all([
    b.booking_type === 'owner' ? Promise.resolve(null) : rpc('server_my_booking_addons', { p_booking: b.id, p_by: user.id }, SR).then((x) => x as unknown as MyAddons).catch(() => null),
    b.checked_in_at ? rpc('server_renter_handover_report', { p_booking: b.id, p_by: user.id }, SR).then((x) => x as unknown as HandoverReportData | null).catch(() => null) : Promise.resolve(null),
    rpc('server_my_walkthrough', { p_booking: b.id, p_by: user.id }, SR).then((x) => x as unknown as Walk | null).catch(() => null)]);
  const open = (st: string[]) => st.includes(b.status);
  const reqNotes = open(['requested', 'offered', 'pending_payment']) ? await rpc('renter_request_notes', { p_booking: b.id, p_by: user.id }, SR).then((x) => (x ?? []) as unknown as RequestNote[]).catch(() => [] as RequestNote[]) : null;
  const accident = open(['pending_payment', 'confirmed', 'on_rent']) && b.booking_type !== 'owner'
    ? await rpc('server_accident_card' as never, { p_booking: b.id, p_by: user.id } as never, SR).then((x) => x as unknown as AccidentCardData).catch(() => null) : null;
  const second = b.booking_type !== 'owner' && !open(['closed', 'cancelled', 'declined', 'expired'])
    ? await rpc('server_secondary_contact', { p_by: user.id, p_booking: b.id }, SR).then((x) => x as unknown as { profile: { name: string; relationship: string } | null; booking: { name: string; relationship: string } | null }).catch(() => null) : null;
  const rideshareOpen = b.booking_type !== 'owner' && open(['pending_payment', 'confirmed', 'on_rent']);
  // r41 (2540, 2541): Change my protection, once the offer is approved and until the return
  const protection = b.booking_type !== 'owner' && open(['pending_payment', 'confirmed', 'on_rent'])
    ? await rpc('renter_protection_options' as never, { p_booking: b.id, p_by: user.id } as never, SR).then((x) => x as unknown as ProtectionOptions).catch(() => null) : null;
  const protectionCards = protection && protection.option !== 4 ? (((await rpc('card_coverage_public', {}).catch(() => null)) as unknown as CardList | null)?.cards ?? [])
    .filter((c) => c.is_active && c.coverage !== 'none').map((c) => ({ id: c.id, label: cardName(c) })) : [];
  const links = b.agreement && b.drivers.some((d) => d.role === 'additional') ? await bookingDriverLinks(b.id, user.id) : [];
  const readingCharges = (report?.charges ?? []).filter((c) => READING_CHARGE_KEYS.has(c.key) && c.amount_cents !== 0);
  const laterLines = new Set((addons?.items ?? []).filter((a) => a.after_booking).map((a) => a.line_item_id).filter(Boolean));
  // REQ-1314: on a payment plan only what is due by now is asked for, never the whole rental (asked: the booking without that ask)
  const trip = b.booking_type !== 'owner' && open(['confirmed', 'on_rent', 'returned']) ? await afterTrip(user, b.id) : null;
  const dep = trip ? depositView(trip.deposit, b.status) : undefined;
  const plan = trip?.plan ?? null;
  const asked = onPlan(b, plan);
  const step = await renterStep(asked, user.id);
  const balance = open(OWED_STATUSES) ? ((await rpc('renter_balance', { p_booking: b.id, p_by: user.id }, SR).catch(() => null)) as unknown as RenterBalance | null) : null;
  const balanceDue = askNow(balance && balance.balance_cents > 0 ? balance.balance_cents : 0, plan);
  const owed = oweRows(balance);  // 7526 (REQ-1346)
  const depOwed = b.status === 'on_rent' && b.booking_type !== 'owner' ? ((await rpc('server_my_deposit_pending', { p_booking: b.id, p_by: user.id }, SR).catch(() => null)) as unknown as { pending: boolean; amount_cents?: number } | null) : null;
  const depositAlone = b.status === 'pending_payment' && depositOnly(signPayOf(b));   // REQ-1313, as on the site
  const cardState = (depositAlone || owed.length > 0 || open(['confirmed', 'on_rent', 'returned'])) && b.booking_type !== 'owner' ? await cardPayments() : null;
  const cardOff = !!cardState && !cardOn(cardState);
  const etDep = cardOff && (depositAlone || open(['confirmed', 'on_rent'])) && (b.deposit_cents ?? 0) > 0 ? ((await rpc('server_renter_etransfer_state', { p_booking: b.id, p_user: user.id }, SR).catch(() => null)) as unknown as RenterEtransfer | null) : null;
  const showEtDep = !!etDep && ((etDep.deposit_method === 'e_transfer' && etDep.deposit_cents > 0) || !!etDep.open);
  const licMissing = open(['requested', 'offered', 'pending_payment']) ? renterMissing(await licenceState(b.id, user.id)) : null;
  const rd = await renterDetails(b, user.id);
  const waiting = b.change_requests.find((c) => ['proposed', 'approved'].includes(c.status));
  const live = open(['confirmed', 'on_rent']);
  const ext = b.extensions[b.extensions.length - 1];
  const phone = s.phone_display ?? s.phone;
  const tel = s.phone ?? phone;
  const roadside = s.roadside_phone ?? null;
  const card = b.payments.find((p) => p.purpose === 'booking_total' && p.card_last4);
  const photo = tripPhoto(photos, b, fleet.find((c) => c.slug === b.slug)?.cover ?? null);
  const rule = signPayOf(asked);
  const signed = rule.signed || (!signPayOpen(rule) && !!b.agreement?.renter_signed_at);
  const reviewDue = b.status === 'closed' && b.booking_type !== 'owner' ? await reviewState(user, b.id).then((r) => !r.review && !!r.can_review).catch(() => false) : false;
  const tips = open(['returned', 'closed']) && b.booking_type !== 'owner' ? ((await rpc('server_tip_options', { p_booking: b.id }, SR).catch(() => null)) as unknown as TipOptions | null) : null;
  const checkin = live && b.booking_type !== 'owner' ? await renterCheckin(user.id, b.booking_number) : null;
  const addr = ourAddress(s);
  const pickupLeft = new Date(b.pickup_at).getTime() - Date.now();
  const countdownOn = open(['offered', 'pending_payment', 'confirmed']) && pickupLeft > -6 * 3600e3 && !b.handed_over_at;
  const act = nextAction(asked, step, { pickupPlace: placeText(b.pickup_place ?? addr, b.pickup_method, true), returnPlace: placeText(b.return_place ?? addr, b.return_method, false),
    balanceCents: balanceDue, needs: stillNeededOf(asked), reviewDue });
  // REQ-1430: one button for one thing, as on the site
  const heroHref = act.actions.find((a) => a.primary)?.href ?? null;
  const inHero = (sub?: string) => !!sub && bookingPath(b.booking_number, sub) === heroHref;
  const m = moneyParts({ status: b.status, renter_due_at_booking_cents: b.renter_due_at_booking_cents, deposit_cents: b.deposit_cents, link_due: asked.link_due, signed,
    payments: b.payments, refunds: b.refunds, extensions: b.extensions, addons: addons?.items ?? [], changes: b.change_requests });
  const parts = m.parts.map((p) => ({ key: p.key, label: p.label, amount: c$(p.cents), state: p.state, note: p.note ?? null, href: p.sub ? bookingPath(b.booking_number, p.sub) : null,
    cta: (p.state === 'owing' || p.state === 'info') && !inHero(p.sub) ? p.cta ?? null : null }));
  if (balanceDue && !asked.link_due) parts.push({ key: 'owe-balance', label: 'Balance due', amount: c$(balanceDue), state: 'owing', note: plan ? 'due now on your payment plan' : 'after a change or a charge added', href: null, cta: null });
  for (const r of owed) parts.push({ key: `owe-${r.key}`, label: r.title, amount: c$(r.cents), state: 'owing', note: null, href: null, cta: null });
  const firstOwing = m.parts.find((p) => p.state === 'owing');
  const receipts = [...b.documents.filter((d) => !d.purged && ['receipt', 'renter_statement'].includes(d.kind)).map((d) => ({ key: d.id, title: KIND[d.kind] ?? d.title ?? 'Receipt', meta: when(d.created_at, false), href: `/account/documents/${d.id}`, badge: 'PDF' })),
    ...files.filter((f) => ['receipt', 'renter_statement', 'statement'].includes(f.kind)).map((f) => ({ key: `${f.kind}:${f.key}`, title: f.title, meta: when(f.at, false), href: `/files/${f.kind}/${f.key}`, badge: 'PDF' }))];
  const n = b.booking_number;
  const tile = (key: string, title: string, note: string, href: string, tone: 'neutral' | 'brand' | 'warn' = 'neutral') => ({ key, title, note, href, tone });
  const actions = [
    ...(open(['requested', 'offered', 'confirmed', 'pending_payment']) || (b.status === 'on_rent' && b.added_mode === 'in_progress') ? [tile('verify', open(['requested', 'offered']) ? 'Your licence' : 'Licence and coverage', 'Photos, selfie and proof of coverage', bookingPath(n, 'verify'))] : []),
    ...(live ? [tile('extend', ext?.status === 'approved' ? 'Pay for the extension' : 'Extend', ext?.status === 'requested' ? `Asked for ${when(ext.new_return_at)}` : 'Ask for more time with the car', bookingPath(n, 'extend'), ext?.status === 'approved' ? 'brand' : 'neutral')] : []),
    ...(selfPickupOffered(b.status) ? [tile('self-pickup', b.status === 'on_rent' ? 'Your pickup photos' : 'Check in yourself', b.status === 'on_rent' ? 'Add your own photos, km and fuel from pickup' : 'Your photos, km and fuel at pickup', bookingPath(n, 'pickup'))] : []),
    ...(returnReportable(b.status, b.return_at, new Date(), b.pickup_at, b.handed_over_at) ? [tile('returned', 'Return the car yourself', 'Photos, km and fuel: done in one step', bookingPath(n, 'returned'))] : []),
    ...(b.status === 'confirmed' ? [tile('change', 'Ask to change dates', 'See the difference first', bookingPath(n, 'change'))] : []),
    tile('message', 'Message us', thread.length ? `${thread.length} ${thread.length === 1 ? 'message' : 'messages'} on this booking` : 'About this booking', `${bookingPath(n)}#messages`),
    ...(phone ? [tile('call', `Call us ${phone}`, s.opening_hours_text ?? 'We answer day and night', `tel:${tel}`)] : []),
    ...(open(['offered', 'pending_payment', 'confirmed', 'on_rent']) ? [tile('add-driver', 'Add a driver', 'Tell us who; they sign with their own link', `${bookingPath(n)}?ask=driver#messages`)] : []),
    ...(b.status === 'on_rent' ? [tile('problem', 'Report a problem', roadside ? `Roadside help ${s.roadside_phone_display ?? roadside}` : 'A breakdown, damage or anything wrong', roadside ? `tel:${roadside}` : `${bookingPath(n)}?ask=problem#messages`, 'warn')] : []),
    ...(open(['on_rent', 'returned', 'closed']) ? [tile('report', 'Photo report', 'What was recorded at check-in and check-out', bookingPath(n, 'condition-report'))] : []),
    tile('documents', 'Documents', 'Agreements, receipts, statements', `${bookingPath(n)}#documents`),
    ...(['returned', 'closed'].includes(b.status) && b.booking_type !== 'owner' ? [tile('review', 'Review your rental', 'Stars and a few words', bookingPath(n, 'review'))] : []),
    ...(b.status === 'confirmed' ? [tile('cancel', 'Cancel booking', 'See what you get back first', bookingPath(n, 'cancel'))] : []),
    ...(open(['closed', 'returned', 'cancelled', 'expired', 'declined']) ? [tile('book-again', 'Book again', 'Same car, new dates', b.slug ? `/cars/${b.slug}` : '/cars')] : [])
  ];
  const needs = stillNeededOf(asked);
  const closedish = open(['cancelled', 'declined', 'expired', 'closed']);
  const stillNeeded: TodoView[] | null = closedish && showNeeds(needs) ? todos(n, needs) : null;
  const cov = accident ? coverageBlock(accident.coverage) : null;
  const sum = (c: { amount_cents: number; hst_cents: number }) => c.amount_cents + c.hst_cents;
  return {
    number: n, status: b.status,
    hero: (() => { const h = heroOf(b, photo, s, { kmDriven: report?.km_driven ?? null, prepaidFuel: (addons?.items ?? []).some((a) => a.prepaid_fuel), deposit: dep });
      return { ...h, status: { ...h.status, blurb: h.status.blurb + (b.status === 'confirmed' ? ` Bring your original licence${card ? ` and the card ending ${card.card_last4}` : ', and your card if you paid by card'}.` : '') } }; })(),
    next: nextOf(act, true), wallet: { apple: live && walletReady(), google: live && googleWalletReady() }, phone: phone ? { display: phone, tel: tel ?? phone } : null,
    pickup_countdown: countdownOn ? { on: b.status === 'confirmed', until: b.pickup_at, place: placeText(b.pickup_place ?? addr, b.pickup_method, true),
      calendar: { car: `${b.vehicle_year} ${b.vehicle_make} ${b.vehicle_model}`, pickup: b.pickup_at, ret: b.return_at, place: placeText(b.pickup_place ?? addr, b.pickup_method, true) } } : null,
    track: !closedish ? trackOf(asked, (licMissing?.length ?? 0) > 0, rd.missing.length ? { missing: rd.missing, known: rd.known } : null, heroHref) : null, still_needed: stillNeeded,
    request_notice: b.status === 'requested', book_now: await openPath(b, user.id), checkin: checkin?.on ? nextLine(checkin) : null,
    etransfer: showEtDep ? etDep : null,
    deposit_owed: depOwed?.pending && !showEtDep ? money(Number(depOwed.amount_cents ?? b.deposit_cents ?? 0), { cents: true }) : null,
    balance: balanceDue > 0 ? { cents: balanceDue, card_off: cardOff, e_transfer_email: cardState?.e_transfer_email ?? null } : null,
    owed: { rows: owed, card_off: cardOff, e_transfer_email: cardState?.e_transfer_email ?? null }, credit: creditWords(balance?.credit_cents ?? 0),
    change_waiting: waiting ? { title: waiting.status === 'proposed' ? 'We suggest a change to your booking' : 'Your change is approved', note: waiting.note ?? 'Review the new details and answer.' } : null,
    questions: b.info_requests.filter((q) => q.status === 'open').map((q) => ({ id: q.id, question: q.question, reply_by: q.reply_by ? `Please answer by ${stop(when(q.reply_by))}` : null })),
    walk: walk?.enabled && b.status !== 'closed' ? { done: walk.done ?? 0, total: walk.total ?? 13, stage: STAGES.find((x) => x.key === walk.stage)?.title ?? 'Before pickup', started: (walk.done ?? 0) > 0 } : null,
    actions, can_withdraw: open(['requested', 'pending_payment']),
    request_notes: reqNotes ? reqNotes.map((r) => ({ id: r.id, at: r.at, body: r.body })) : null,
    tips: tips?.on ? tips : null,
    accident: accident && cov ? { steps: accidentSteps(accident), coverage: { ...cov, waiting: accident.coverage.kind !== 'none' && !accident.coverage.confirmed }, incident: incidentHref(n) } : null,
    return_receipt: report && report.km_in !== null ? {
      line: `${report.km_driven !== null ? `${report.km_driven.toLocaleString('en-CA')} km driven, ${(report.km_allowance ?? 0).toLocaleString('en-CA')} km included${report.km_over > 0 ? `: ${report.km_over.toLocaleString('en-CA')} km over` : ''}.` : ''}${report.fuel_out_pct !== null && report.fuel_in_pct !== null ? ` ${report.electric ? 'Charge' : 'Fuel'}: ${report.fuel_short_pct > 0 ? `${Math.max(1, Math.round(report.fuel_short_pct / 12.5))}/8 lower than at pickup` : 'as at pickup'}.` : ''}`,
      charges: readingCharges.map((c) => ({ label: c.label, amount_cents: sum(c) })) } : null,
    addons: (addons?.items ?? []).map((a) => ({ name: `${a.quantity > 1 ? `${a.quantity} x ` : ''}${a.name}${a.hours ? `, ${+a.hours} hours` : ''}${a.status === 'pending' ? ' · waiting for our confirmation' : a.after_booking && !a.paid ? ' · to pay' : ''}`,
      amount: a.amount_cents !== null ? c$((a.amount_cents ?? 0) + (a.hst_cents ?? 0)) : '' })),
    drivers: b.drivers.map((d) => ({ id: d.id, name: d.full_name, role: d.role === 'renter' ? 'Renter' : 'Additional driver',
      line: `${d.identity_verified_on ? 'Verified' : 'Not verified yet'}${d.role === 'additional' ? `. ${d.accepted_at ? 'Accepted the agreement' : `Waiting for ${d.full_name} to accept`}` : ''}` })),
    changes: b.change_requests.map((c) => ({ id: c.id, status: c.status, text: `${CHANGE[c.status] ?? c.status.replace(/_/g, ' ')}${c.decline_reason ? `. ${c.decline_reason}` : ''}` })),
    extensions: b.extensions.filter((e) => e.status !== 'approved' || extendable(b.status)).map((e) => ({ id: e.id, approved: e.status === 'approved', text: `Extension to ${when(e.new_return_at)}: ${e.status}${e.total_cents ? `, ${c$(e.total_cents)}` : ''}` })),
    more: second || rideshareOpen ? { secondary: second ? (second.booking ? `For this trip: ${second.booking.name} (${second.booking.relationship}).` : second.profile ? `From your profile: ${second.profile.name} (${second.profile.relationship}). Change it for this trip below.` : 'Someone we may call if we cannot reach you during the trip. Optional.') : null, rideshare: rideshareOpen } : null,
    messages: thread.length, thread: thread as BookingView['thread'],
    documents: [...newestCopies(b.documents.filter((d) => !d.purged)).map((d) => ({ key: d.id, title: docTitle(d, KIND) ?? 'Document', meta: when(d.created_at, false), href: `/account/documents/${d.id}`, badge: BADGE[d.kind] ?? 'PDF' })),
      ...files.map((f) => ({ key: `${f.kind}:${f.key}`, title: f.title, meta: when(f.at, false), href: `/files/${f.kind}/${f.key}`, badge: 'PDF' }))],
    money: { none: open(['requested', 'offered']) ? 'Not yet' : 'Nothing', paid_cents: m.paidCents, owing_cents: m.owingCents + (asked.link_due ? 0 : balanceDue) + owed.reduce((k, r) => k + r.cents, 0), parts,
      pay: firstOwing?.sub && !inHero(firstOwing.sub) ? { href: bookingPath(n, firstOwing.sub), label: `${firstOwing.key === 'owe-booking' && !signed ? 'Sign and pay' : 'Pay'} ${c$(firstOwing.cents)}` } : null,
      price_title: b.status === 'requested' ? 'Estimated price (not final)' : 'Price details', price_open: open(['offered', 'pending_payment', 'requested']),
      price: priceOf(b.lines.filter((l) => l.stage === 'booking' && !laterLines.has(l.id)), b.hst_at_booking_cents, b.renter_due_at_booking_cents,
        plan ? 'Rental total' : b.link_due ? 'Due now' : open(['confirmed', 'on_rent', 'returned', 'closed']) ? 'Paid at booking' : 'Due at booking', b.insurer_pays_cents,
        // the app's sentence is about a card hold to come: a deposit taken, or by cash or e-Transfer, is on the tile above
        dep === undefined ? b.deposit_cents : b.status === 'confirmed' && dep?.state === 'to_come' && !['cash', 'e_transfer'].includes(trip?.deposit.pay_method ?? '') ? dep.amount_cents : null),
      // REQ-1171: an insurance replacement request shows no price (the insurer sets the rate), as the website's booking page
      price_note: b.status === 'requested' && b.insurance_replacement ? WIZ.insPrice : null,
      receipts },
    id: b.id,
    moments: {
      paid: b.status === 'confirmed' ? `Your card was charged ${c$(card?.amount_cents ?? b.renter_due_at_booking_cents)} and the car is reserved for you. Your signed agreement and receipt are below.` : null,
      paid_live: b.status === 'on_rent' && b.added_live && !b.link_due ? `Your card was charged ${c$(b.renter_due_at_booking_cents)} for your rental. Your signed agreement and receipt are below.` : null,
      confirmed: b.status === 'confirmed', done: b.status === 'closed' && b.booking_type !== 'owner',
      vault: b.payments.some((p) => p.purpose === 'deposit' && p.kind === 'release' && p.status === 'succeeded'), push: b.status === 'confirmed' },
    protection: protection ? protectionOf(protection, protectionCards) : null,
    addon_box: addons && (addons.items.length > 0 || addons.can_add) ? addonBoxOf(addons) : null,
    driver_links: b.drivers.flatMap((d) => {
      const l = links.find((x) => x.booking_driver_id === d.id && !x.signed_at);
      return l && !d.accepted_at ? [{ driver_id: d.id, signer_id: l.signer_id, name: d.full_name, url: l.url, expired: l.expired, expires: when(l.expires_at), sent: l.sent_at ? `Last emailed ${stop(when(l.sent_at))}` : null }] : [];
    }),
    secondary: second ? (second.booking ?? second.profile) as BookingView['secondary'] : null,
    accident_report: accident && cov ? { on: b.status === 'on_rent', phone: phone ?? null } : null
  };
}

const PR_STATUS: Record<string, string> = { pending: 'Waiting for our review', approved: 'Approved', declined: 'Not approved', withdrawn: 'Withdrawn', superseded: 'Replaced by a later change' };
const fmt = (c: number | null | undefined) => c$(Number(c ?? 0));
/** MyProtection's words (features/protection/MyProtection.tsx), each option's line and preview from the site's model. */
function protectionOf(x: ProtectionOptions, cards: Array<{ id: string; label: string }>): ProtectionView {
  const req = x.request && x.request.status !== 'superseded' ? x.request : null;
  return {
    now: label(x.option_label), may: x.may, why_not: x.why_not,
    request: req ? { status: req.status, title: `Change to ${req.to_label}: ${PR_STATUS[req.status] ?? req.status}`,
      text: req.status === 'pending' ? 'Our team checks your proof, usually within 2 hours. The Protection Plan stays until then.' : req.decision_note ?? '',
      tone: req.status === 'declined' ? 'bad' : req.status === 'pending' ? 'warn' : 'ok' } : null,
    waiting: req?.status === 'pending',
    options: x.options.map((o) => ({ option: o.option, title: TITLE[o.option], change: changeText(o), disabled: o.current || !o.available, review: o.applies === 'review', change_cents: o.change_cents ?? 0,
      body: `${o.option === 3 && x.plan_cents !== null ? `${planText(x)}. ` : ''}You provide: ${o.needs.replace(/the renter's/g, 'your').replace(/the renter/g, 'you')}.${!o.current && o.problem ? ` ${o.problem}.` : ''}`,
      preview: `${whatHappens(o, x)} New total ${fmt(o.new_total_cents)}.` })),
    card: x.card?.id ?? '', cards
  };
}
/** PortalAddons' list and its Add form; the options as the booking form's list reads them (handlers-book.ts book.addons). */
function addonBoxOf(a: MyAddons): AddonBox {
  return {
    items: a.items.map((x) => ({ id: x.id, name: `${x.quantity > 1 ? `${x.quantity} x ` : ''}${x.name}${x.hours ? `, ${+x.hours} hours` : ''}`,
      note: x.status === 'pending' ? ' · waiting for our confirmation' : x.after_booking && !x.paid ? ' · to pay' : '', amount: x.amount_cents !== null ? c$((x.amount_cents ?? 0) + (x.hst_cents ?? 0)) : '' })),
    can_add: a.can_add && a.options.length > 0, until: when(a.add_until), cutoff_hours: a.cutoff_hours, card_last4: a.card?.last4 ?? null,
    pay_due: a.items.some((x) => x.after_booking && !x.paid && x.status === 'confirmed'),
    options: a.options.map((o) => ({ code: o.code, name: o.name, description: o.description, photo: o.photo_path ? photoUrl(o.photo_path) : null, price: addonPrice(o), notes: addonNotes(o).join(' · '),
      can: selectable(o), max: o.max_per_booking, available: o.available, per_hour: o.pricing_unit === 'per_hour', min_hours: o.min_hours, hst: !!o.hst_applies, confirm: !!o.needs_confirmation }))
  };
}

const day = (d: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(d));
/** The loyalty card (features/loyalty/LoyaltyCard.tsx): null when Rewards are paused or the renter has none yet. */
export async function loyaltyOf(userId: string, trips: number): Promise<LoyaltyView | null> {
  const r = await rpc('my_rewards', {}, { role: 'authenticated', userId }).then((x) => x as unknown as RewardsState).catch(() => null);
  if (!r?.enabled || !r.renter) return null;
  const lv = r.ladder ? ladderView(r.ladder) : null;
  const next = r.occasions?.holidays?.[0] ?? null;
  const pct = r.occasions?.holiday_pct ?? null;
  const st = stampsOf(trips);
  return { tier: tierMember(r.tier.name), points: r.balance.toLocaleString('en-CA'), ladder: lv ? { progress: lv.progress, line: lv.line } : null, stamps: { on: st.onCard, of: st.of, line: st.line },
    wallet: { apple: walletReady(), google: googleWalletReady() },
    season: next ? `${next.name} weekend, ${day(next.from)} to ${day(next.to)}: ${pct ? `${pct} off when you book direct.` : 'book direct and earn points.'}` : null, referral_url: r.referral_url };
}
