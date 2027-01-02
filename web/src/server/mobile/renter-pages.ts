import 'server-only';
import { rpc } from '@/lib/db/repo';
import { viewAs } from '@/server/view-as';
import { depositOwnLine } from '@/features/money/deposit-own-line';
import { money } from '@/lib/format';
import { torontoParts } from '@/lib/dates';
import { getFacts, getSettings } from '@/lib/site';
import { when } from '@/features/agreement/model';
import { rentalDays } from '@/lib/rental-days';
import { amendmentBlocks, AMENDMENT_STATEMENT, moneyLine } from '@/features/agreement/amendment';
import { CONSENTS } from '@/features/agreement/extra';
import { carName, offerChanges } from '@/features/portal/status';
import { licenceCleared, licenceInReview, stillNeededOf } from '@/features/portal/still-needed';
import { addedLive } from '@/features/portal/types';
import { companionOf } from '@/server/portal/blindspot';
import { placeText } from '@/features/portal/Blocks';
import { ourPlace } from '@/features/portal/our-place';
import { ourAddress } from '@/features/portal/trip';
import { licenceState, renterMissing } from '@/features/portal/LicenceNotice';
import { closedOffer, offerLapsed } from '@/features/offers/pickup-passed';
import { depositBox, depositOnly, depositWords, payBoxPlan, signPayOf, signPaySteps, signPayWords } from '@/features/portal/sign-pay';
import { mapLink } from '@/features/portal/trip-model';
import { accidentSteps, coverageBlock, type AccidentCardData } from '@/features/accident-card/model';
import { angleLabel } from '@/features/handover/angles';
import { fmtDuration } from '@/features/handover/late';
import { READING_CHARGE_KEYS, pickDash } from '@/features/handover/reading';
import type { ConditionSide, HandoverReportData } from '@/features/handover/types';
import { dayWords, nextLine, slotsByDay, timeWords } from '@/features/checkins/model';
import { cardOn, type RenterEtransfer } from '@/features/money/card-pay';
import { depositPayLine, type DepositState } from '@/features/money/deposit-state';
import { debitFeeLine, payOptions, type PayChoiceState } from '@/features/money/pay-choice';
import { carWords, RIDESHARE_WAIT_NOTE, type LetterKind, type RideshareFacts } from '@/features/rideshare/model';
import type { Facts, Walk } from '@/features/walkthrough/model';
import type { TipOptions } from '@/features/money/tips';
import type { MyBooking } from '@/features/portal/types';
import type { GiftState, VerifyView } from '@/features/mobile-api/renter-views';
import type { CardList } from '@/features/coverage/cards';
import { acceptMissing, idConsentWords, licencesToConfirm, sentSteps, verifySteps } from '@/features/portal/verify-steps';
import { licenceReadState } from '@/features/portal/LicenceNotice';
import { myCoverage, myProfile, myTripPhotos } from '@/server/portal/data';
import { instantPath } from '@/server/portal/book-now';
import { renterDetails, renterSignStop } from '@/server/portal/renter-details';
import { photoUrl } from '@/lib/photo';
import type { AccidentView, AddonPayView, CancelView, ChangeView, CheckinVisitView, CheckoutView, ExtendView, ExtOffers, OfferView, PickupPageView, ReportView, ReviewView, RideshareView, WalkView } from '@/features/mobile-api/renter-views';
import type { SessionUser } from '@/lib/auth';
import { cancellationPreview, reviewState } from '@/server/portal/data';
import { cardPayments } from '@/server/card-provider';
import { changeFacts } from '@/server/portal/change';
import { renterCheckin } from '@/server/checkins';
import { unpaidAddons } from '@/server/portal/addon-payment';
import { PUSH_BACK } from '@/server/portal/payment';
import { storage, type Bucket } from '@/integrations/storage';
import { accountGate } from '@/server/sign-in-settings';
import { stepsOf } from '@/features/handover/steps';
import type { PickupView } from '@/features/pickup-identity/model';
import { priceOf } from './renter-views';

// REQ-844 slice 1: the renter's booking sub-pages as the app draws them: the same reads as each site page
// (src/app/account/bookings/[number]/<page>/page.tsx) and the same word rules. Display only.
const SR = { role: 'service_role' as const };
const c$ = (cents: number) => money(cents, { cents: true });
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export async function offerView(user: SessionUser, b: MyBooking): Promise<OfferView> {
  const missing = renterMissing(await licenceState(b.id, user.id));
  const o = b.offers.find((x) => x.version === b.current_offer_version);
  const [debitDeposit, depState, card, f, s] = await Promise.all([
    rpc('server_booking_debit_deposit', { p_booking: b.id }, SR).catch(() => null) as Promise<number | null>,
    rpc('server_booking_deposit_options', { p_booking: b.id }, SR).catch(() => null) as unknown as Promise<{ card_cents: number; offline_cents: number } | null>,
    cardPayments(), getFacts(), getSettings()]);
  const offlineDeposit = depState && depState.offline_cents !== depState.card_cents ? depState.offline_cents : null;
  const cardOff = !cardOn(card);
  const addr = ourAddress(s);
  const c = (f as unknown as { cancellation?: { grace_bps: number; early_bps: number; mid_bps: number; late_bps: number; grace_hours: number; early_hours: number; late_hours: number } }).cancellation;
  const pc = (bps: number) => `${bps / 100}%`;
  const tiers = c ? [
    `Within ${c.grace_hours} hours of booking, and ${c.early_hours} hours or more before pickup: ${pc(c.grace_bps)} back`,
    `${c.early_hours} hours or more before pickup: ${pc(c.early_bps)} back`,
    `${c.late_hours} to ${c.early_hours} hours before pickup: ${pc(c.mid_bps)} back`,
    `Less than ${c.late_hours} hours before pickup: ${c.late_bps ? pc(c.late_bps) : 'no refund'}`
  ] : [];
  const base = { number: b.booking_number, licence_missing: missing, cancel: { non_refundable: b.booking_type === 'non_refundable', tiers } };
  const lapsed = offerLapsed(b);
  if (lapsed || b.status !== 'offered' || !o || o.status !== 'sent') {
    return { ...base, open: false, version: 0, expires_at: null, title: '', message: null, changes: null, trip: [], price: priceOf([], 0, 0, '', 0, null),
      closed: { ...closedOffer(lapsed ? { ...b, status: 'expired' } : b), reopen: lapsed || b.status === 'expired' } };
  }
  const changes = offerChanges(b);
  const lines = (o.line_items ?? []).filter((l) => l.amount_cents !== 0 || l.charge_type === 'rental_charge');
  const substituted = !!(o.vehicle && b.request.vehicle && `${o.vehicle.make} ${o.vehicle.model}` !== `${b.request.vehicle.make} ${b.request.vehicle.model}`);
  const trip: Array<[string, string]> = [
    ['Pickup', `${when(o.pickup_at)}, ${placeText(ourPlace(b.pickup_place, addr), b.pickup_method, true)}`],
    ['Return', `${when(o.return_at)}, ${placeText(ourPlace(b.return_place, addr), b.return_method, false)}`],
    ['Length', rentalDays(o.billable_days, o.pickup_at, o.return_at)],
    ['Rate', b.booking_type === 'non_refundable' ? 'Non-refundable (10% off the rental charge)' : 'Standard: cancel under our policy'],
    cardOff ? ['Deposit (refundable)', `${money(depState?.offline_cents ?? o.deposit_cents)} by e-Transfer or cash, given back the same way`]
      : ['Deposit (on the day of pickup)', `${money(o.deposit_cents)}${offlineDeposit ? `; ${money(offlineDeposit)} by e-Transfer, cash or debit` : debitDeposit ? `; ${money(debitDeposit)} with a debit or prepaid card` : ''}`],
    ...(cardOff ? [['How you pay', 'By Interac e-Transfer after you accept and sign: the email, the message and the exact amounts are on the next page'] as [string, string]] : []),
    ['Kilometres', b.km_allowance_total ? `${b.km_allowance_total} km included, then ${c$(b.overage_cents_per_km ?? 0)} per km` : '']
  ];
  return { ...base, open: true, closed: null, version: o.version, expires_at: o.expires_at,
    title: `Your offer for the ${o.vehicle ? `${o.vehicle.year ? `${o.vehicle.year} ` : ''}${o.vehicle.make} ${o.vehicle.model}` : carName(b)}`, message: o.message,
    changes: changes.length ? { title: `What changed from your ${b.offers.length > 1 ? 'last offer' : 'request'}`, rows: changes, substituted } : null,
    trip: trip.filter(([, v]) => v), price: priceOf(lines, o.hst_cents, o.renter_due_cents, 'Total due at booking', o.insurer_share_cents, null) }; // the deposit is said once, in the trip rows
}

const TIER: Record<string, string> = { within_24h_of_booking: 'Within 24 hours of booking, 48 hours or more before pickup', notice_48h_plus: '48 hours or more before pickup', notice_24_to_48h: '24 to 48 hours before pickup', under_24h_or_after_start: 'Less than 24 hours before pickup', non_refundable: 'Non-refundable booking', carmacars_cancelled: 'Cancelled by CarmaCars' };
export async function cancelView(user: SessionUser, b: MyBooking): Promise<CancelView> {
  const base = { number: b.booking_number, cancelled_text: null, rows: [], tier: null, non_refundable: false, no_refund: false, can_cancel: false, message: null };
  if (['requested', 'offered', 'pending_payment'].includes(b.status)) return { ...base, mode: 'withdraw' };
  if (b.status === 'cancelled') return { ...base, mode: 'cancelled', cancelled_text: b.cancellation?.refund_cents ? `Your refund of ${c$(b.cancellation.refund_cents)} goes back the way you paid, within 10 business days.` : 'No refund applies to this cancellation.' };
  if (b.status !== 'confirmed') return { ...base, mode: 'none' };
  const p = await cancellationPreview(user, b.id);
  const tier = `${TIER[p.tier] ?? p.tier} (${p.refund_bps / 100}%)`;
  return { ...base, mode: 'preview', tier, non_refundable: p.non_refundable, no_refund: !p.non_refundable && p.refund_cents === 0 && p.total_paid_cents > 0, can_cancel: p.can_cancel, message: p.message ?? null,
    rows: ([['Booked', when(p.booking_made_at)], ['Now', when(p.received_at)], ['Pickup', when(p.start_at)], ['Rule that applies', tier], ['Paid', c$(p.total_paid_cents)], ['Refund', c$(p.refund_cents)],
      ['Kept by CarmaCars', c$(p.retained_cents)], ['Refund sent by', p.refund_cents && p.refund_due_by ? when(`${p.refund_due_by}T12:00:00Z`, false) : '']] as Array<[string, string]>).filter(([, v]) => v) };
}

export async function changeView(user: SessionUser, b: MyBooking): Promise<ChangeView> {
  const waiting = b.change_requests.find((c) => ['proposed', 'approved'].includes(c.status));
  const asked = b.change_requests.find((c) => c.status === 'requested');
  if (waiting) {
    const f = await changeFacts(waiting.id, user.id);
    const d = f.change.total_difference_cents ?? 0;
    return { number: b.booking_number, mode: 'answer', ask: null, answer: {
      kicker: f.change.requested_by_role === 'staff' ? 'A change we suggest' : 'Your change is approved', reason: f.change.note ?? null, accept_by: f.change.accept_by ?? null, open: f.open,
      rows: f.rows, money: d > 0 ? `Extra to pay: ${c$(d)} (HST included)` : d < 0 ? `Back to you: ${c$(-d)} (HST included)` : 'The price stays the same.',
      blocks: amendmentBlocks(f) as NonNullable<ChangeView['answer']>['blocks'],
      pay_line: moneyLine(f).replace(/\*\*/g, ''), legal_name: f.renter.legal_name, signed_unpaid: f.amendment?.status === 'signed' && f.change.status !== 'applied',
      request_id: waiting.id, stamp: `${d}:${f.change.accept_by ?? ''}:${(f.change.after?.total_cents as number | undefined) ?? ''}`, statement: AMENDMENT_STATEMENT, consents: { ...CONSENTS } } };
  }
  if (b.status !== 'confirmed') return { number: b.booking_number, mode: 'none', answer: null, ask: null };
  const p = torontoParts(b.pickup_at), r = torontoParts(b.return_at);
  return { number: b.booking_number, mode: asked ? 'asked' : 'ask', answer: null, ask: { pickup_date: p.date, pickup_time: hm(p.minutes), return_date: r.date, return_time: hm(r.minutes) } };
}

export async function extendView(user: SessionUser, b: MyBooking): Promise<ExtendView> {
  const [offers, card] = await Promise.all([rpc('my_extension_offers', { p_booking: b.id }, { role: 'authenticated', userId: user.id }).catch(() => null) as unknown as Promise<ExtOffers | null>, cardPayments()]);
  const cardOff = !cardOn(card);
  const r = torontoParts(b.return_at);
  const open = b.extensions.find((e) => ['requested', 'approved'].includes(e.status));
  return { number: b.booking_number, status: open?.status ?? b.status, return_at: b.return_at, return_date: r.date, return_time: hm(Math.round(r.minutes / 30) * 30 % 1440),
    approved: open ? { id: open.id, total_cents: open.total_cents ?? 0, new_return_at: open.new_return_at, rolling: open.rolling } : null, has_card: offers ? !!offers.card : true,
    offline: open?.status === 'approved' && cardOff ? { email: card?.e_transfer_email ?? null, amount: c$(open.total_cents ?? 0) } : null,
    offers: offers?.offers && !cardOff ? offers : null, card_off: cardOff,
    message: offers?.message ?? null, waits: offers?.open?.waits ?? null, discount: offers?.offers && offers.discount_bps ? `Extensions are ${offers.discount_bps / 100}% off the regular price. ` : '' };
}

export async function checkoutView(user: SessionUser, b: MyBooking): Promise<CheckoutView> {
  const s = signPayOf(b);
  const noPay = !s.pay_after;
  const live = !!b.link_due;
  const paying = s.step === 'pay' && s.pay_after;
  const sends = paying || depositOnly(s);   // REQ-1313: the deposit alone, as on the site
  const card = await cardPayments();
  const cardOff = !cardOn(card);
  if (cardOff && sends && !(await viewAs())) await rpc('server_card_off_prepare', { p_booking: b.id }, SR).catch(() => false);
  if (cardOff && sends) await rpc('server_renter_etransfer_request', { p_booking: b.id, p_user: user.id }, SR).catch(() => null);
  // REQ-1107: the renter's choice of credit card, debit card or e-Transfer (the site's PayChoice); the box follows it
  const payChoice = paying ? ((await rpc('server_renter_pay_choice', { p_booking: b.id, p_user: user.id }, SR).catch(() => null)) as unknown as PayChoiceState | null) : null;
  // REQ-1424: the renter's e-Transfer request that waited for a new signature goes out now (once per amount)
  if (!cardOff && payChoice?.chosen && payChoice.choice === 'e_transfer') await rpc('server_renter_etransfer_request', { p_booking: b.id, p_user: user.id }, SR).catch(() => null);
  // card coverage is paid by that card only (a booking whose e-Transfer was arranged before the rule keeps it)
  const cardOnly = (await rpc('server_booking_card_pays_only', { p_booking: b.id }, SR).catch(() => false)) === true;
  const [etAll, offline, depState, debitDeposit, tips, lic, gift] = await Promise.all([
    s.pay_after || sends ? (rpc('server_renter_etransfer_state', { p_booking: b.id, p_user: user.id }, SR).catch(() => null) as unknown as Promise<RenterEtransfer | null>) : Promise.resolve(null),
    rpc('renter_offline_pay_facts', { p_booking: b.id }, SR).catch(() => null) as unknown as Promise<{ rental_pay_method: string; deposit_pay_method: string; e_transfer_email: string | null; open_cents: number } | null>,
    rpc('server_booking_deposit_options', { p_booking: b.id }, SR).catch(() => null) as unknown as Promise<DepositState | null>,
    rpc('server_booking_debit_deposit', { p_booking: b.id }, SR).catch(() => null) as Promise<number | null>,
    paying ? (rpc('server_tip_options', { p_booking: b.id }, SR).catch(() => null) as unknown as Promise<TipOptions | null>) : Promise.resolve(null),
    paying ? licenceState(b.id, user.id) : Promise.resolve(null),
    // 3600: the renter's gift cards and what they pay of this booking (the balance before the card)
    paying ? (rpc('server_booking_gift_state', { p_booking: b.id, p_user: user.id }, SR).catch(() => null) as unknown as Promise<GiftState | null>) : Promise.resolve(null)]);
  // REQ-1424: card coverage is paid by that card only: never an e-Transfer box while it is the coverage
  const et = !cardOnly && (cardOff || etAll?.request || payChoice?.choice === 'e_transfer') ? etAll : null;
  const due = c$(s.due_cents || b.renter_due_at_booking_cents);
  // REQ-1043: a deposit taken, waived, or set to e-Transfer or cash says so, never "held on your card"
  const depositLine = (await depositOwnLine(b.id)) ?? (cardOff
    ? `The refundable deposit of ${money(et?.deposit_cents || depState?.offline_cents || b.deposit_cents)} is paid by e-Transfer (or in cash at pickup) and given back the same way after the trip.`
    : depositPayLine(depState, b.deposit_cents, debitDeposit, c$));
  const payOffline = !!offline && offline.rental_pay_method !== 'card' && b.status === 'pending_payment' && !live;
  const o = payOffline && offline ? offline : null;
  const l = renterMissing(lic);
  const deposit = depositBox(s, et);
  const words = deposit ? depositWords(deposit) : signPayWords(s);
  const sign = s.step === 'sign' && b.agreement?.status === 'open' ? await signWords(user, b, noPay, live, due) : null;
  // the site's sign step: "Complete your details" while a blank no staff override covers still stops the signature (5921)
  const rd = s.step === 'sign' ? await renterDetails(b, user.id) : { missing: [], known: {} };
  const stop = rd.missing.length ? await renterSignStop(b, user.id) : [];
  const { notices } = payBoxPlan({ detailsMissing: 0, gate: paying ? await accountGate(user.id, 'pay') : null });
  return {
    number: b.booking_number, step: s.step, kicker: noPay ? 'Your rental agreement' : 'Sign and pay', title: noPay ? 'Sign your rental agreement' : live ? 'Sign and pay for your rental' : 'Sign and pay for your booking',
    words: words ? { title: words.title, left: words.left } : null, steps: signPaySteps(s), no_pay: noPay, due, deposit_line: depositLine, signed_at: s.signed_at ? when(s.signed_at) : null,
    agreement_doc: b.agreement?.document_id ?? null, waiting: s.waiting, before_pickup: l?.length ? [`Driver's licence (${l.join(', ')})`] : [], card_off: cardOff, card_closed: cardOff && cardOnly, paying,
    pushed_back: paying && b.status !== 'pending_payment' && !live ? PUSH_BACK : null, etransfer: s.pay_after ? et : deposit,
    offline: o ? { text: o.rental_pay_method === 'e_transfer' ? `Send an Interac e-Transfer of ${c$(o.open_cents)} to ${o.e_transfer_email}, with ${b.booking_number} as the message. We confirm your booking as soon as it arrives.`
        : o.rental_pay_method === 'cash' ? `Pay ${c$(o.open_cents)} in cash, as agreed with our team. We confirm your booking when it is received.`
        : o.rental_pay_method === 'insurer' ? 'Your insurer is billed for this rental: nothing to pay now. We confirm your booking shortly.'
        : o.rental_pay_method === 'platform_payout' ? 'This rental is paid on the platform you booked through: nothing to pay here. We confirm your booking shortly.'
        : `Pay ${c$(o.open_cents)} as agreed with our team (${o.rental_pay_method.replace(/_/g, ' ')}). We confirm your booking when it is received.`,
      deposit: o.deposit_pay_method === 'card' ? depositLine : o.deposit_pay_method === 'none' ? 'No deposit on this booking.' : `The refundable deposit of ${money(depState?.offline_cents ?? b.deposit_cents)} is paid ${o.deposit_pay_method === 'cash' ? 'in cash' : 'by e-Transfer'} and given back the same way${depState && depState.offline_cents !== depState.card_cents ? ` (${depState.set_by_staff ? 'set for this booking' : `${Number(depState.multiplier)}x the ${money(depState.card_cents)} card deposit`})` : ''}.` } : null,
    price: priceOf(b.lines.filter((x) => x.stage === 'booking'), b.hst_at_booking_cents, b.renter_due_at_booking_cents, 'Total due now', b.insurer_pays_cents, b.deposit_cents),
    tips: tips?.on ? tips : null,
    gift: !cardOff && !o ? gift : null, deposit_cents: b.deposit_cents,
    sign, head: await stepHead(user, b),
    summary: s.step === 'sign' ? sign?.rows ?? summaryRows(b, noPay, live, due, null, await depositSaid(b)) : null,
    details: s.step === 'sign' && stop.length ? { missing: rd.missing, known: rd.known } : null,
    prepare: s.step === 'sign' && !stop.length && b.agreement?.status !== 'open', account: notices.includes('email') ? 'email' : notices.includes('unconfirmed') ? 'unconfirmed' : null,
    pay_choice: payChoice?.may_choose ? { state: payChoice, options: payOptions(payChoice, c$), fee: debitFeeLine(payChoice, c$) } : null
  };
}

/** REQ-1293 (7747): the deposit for the card on file, cash or e-Transfer, as the emails say it. */
const depositSaid = async (b: MyBooking): Promise<number> => (await rpc('server_deposit_amount', { p_booking: b.id }, SR).catch(() => null)) ?? b.deposit_cents;

/** The summary strip above the signature (checkout/page.tsx sign-summary), shown while the step is Sign. */
function summaryRows(b: MyBooking, noPay: boolean, live: boolean, due: string, charge: number | null, deposit: number): Array<[string, string]> {
  return [['Car', carName(b)], ['Dates', `${when(b.pickup_at)} to ${when(b.return_at)}`],
    ...(!noPay ? [[live ? 'Paid online after you sign' : 'Due now', due] as [string, string]] : []),
    ...(charge !== null ? [['Charged when you sign', c$(charge)] as [string, string]] : []),
    ['Deposit (on the day of pickup)', money(deposit)], ['Deductible', money(b.deductible_cents)], ['Cancellation', b.booking_type === 'non_refundable' ? 'Non-refundable' : 'Standard tiers']];
}

/** The signing part of Sign and pay (checkout/page.tsx #sign): the summary strip and the words around the signature. */
async function signWords(user: SessionUser, b: MyBooking, noPay: boolean, live: boolean, due: string): Promise<NonNullable<CheckoutView['sign']>> {
  const charge = addedLive(b) ? ((await rpc('server_manual_rental_sign_charge', { p_booking: b.id, p_by: user.id }, SR).catch(() => null)) as unknown as { amount_cents: number; last4: string | null } | null) : null;
  const companion = await companionOf(b.id).catch(() => null);
  const rows = summaryRows(b, noPay, live, due, charge?.amount_cents ?? null, await depositSaid(b));
  return { rows, button: charge ? 'Accept and sign' : noPay ? 'Sign the agreement' : `Sign, then pay ${due} below`,
    charge_note: charge ? `Read and sign your rental agreement; your card is charged when you sign. We charge ${c$(charge.amount_cents)} to the card ending ${charge.last4 ?? 'on file'} when you press Accept and sign.` : null,
    countersign: `CarmaCars countersigns ${noPay ? 'as soon as you sign' : 'when you pay'}.`,
    companion: companion?.document_id ?? null };
}

/** The site's StepHeader (features/portal/trip.tsx): the car's photo and "car (car code) · pickup to return". */
async function stepHead(user: SessionUser, b: MyBooking): Promise<VerifyView['head']> {
  const ph = (await myTripPhotos(user))[b.vehicle_id] ?? null;
  return { meta: `${carName(b)} · ${when(b.pickup_at)} to ${when(b.return_at)}`, photo: ph ? { url: photoUrl(ph.path), alt: carName(b) } : null };
}

// ---------------------------------------------------------------- /verify: what the trip read does not carry
export async function verifyView(user: SessionUser, b: MyBooking): Promise<VerifyView> {
  const early = ['requested', 'offered'].includes(b.status);
  const [lic, rd, head] = await Promise.all([licenceState(b.id, user.id), licenceReadState(b.id, user.id), stepHead(user, b)]);
  const book_now = b.status === 'requested' ? await instantPath(b.booking_number, user.id) : null;
  const pr = book_now?.items.some((i) => ['address', 'mobile'].includes(i.key) && i.state !== 'done') ? await myProfile(user).catch(() => null) : null;
  const r = pr?.renter;
  const me = lic?.drivers.find((d) => d.role === 'renter');
  const mine = rd?.drivers.find((x) => x.driver_id === me?.driver_id);
  const cov = early ? null : await myCoverage(user, b.id).catch(() => null);
  const cards = cov?.option === 2 ? (((await rpc('card_coverage_public', {}).catch(() => null)) as unknown as CardList | null)?.cards ?? []) : [];
  const steps = !early && b.readiness ? verifySteps(b.readiness.missing ?? [], b.drivers, sentSteps(b.uploads, rd?.drivers ?? [], cov)) : null;
  const fmtDay = (d: string) => when(`${d.slice(0, 10)}T12:00:00Z`, false);
  const sw = cov?.last_switch;
  return {
    number: b.booking_number, consent: idConsentWords(b.agreement?.status), early, swap: rd?.swap?.state === 'needed' && !rd.swap.to_driver_id,
    head, book_now,
    contact: r ? { mobile: r.mobile ?? pr?.user?.phone ?? '', address_line1: r.address_line1 ?? '', address_line2: r.address_line2 ?? '', city: r.city ?? '', province: r.province ?? '', postal_code: r.postal_code ?? '', country: r.country ?? 'Canada' } : null,
    asks: (rd?.drivers ?? []).filter((d) => d.ask).map((d) => ({ title: d.driver_id === me?.driver_id ? 'Please send this' : `Please send this for ${d.name}`, text: d.ask! })),
    confirm: licencesToConfirm(rd?.drivers ?? [], me && !me.licence.expiry_ok ? me.driver_id : null).map((d) => ({ driver_id: d.driver_id, mine: d.driver_id === me?.driver_id,
      title: d.role === 'renter' ? 'Your licence details' : `${d.name}'s licence details`,
      rows: [['Number', d.licence_number ?? 'Not read'], ['Class', d.licence_class ?? 'Not read'], ['Issued by', d.licence_issuer ?? 'Not read'], ['Expiry', d.licence_expiry ?? 'Not read']] })),
    licence: me ? { number: mine?.licence_number ?? '', class: mine?.licence_class ?? 'G', issuer: mine?.licence_issuer ?? 'ON', expiry: me.licence.expiry ?? '', ask: !me.licence.expiry_ok, complete: early ? !acceptMissing(me.licence.missing).length : me.licence.complete,
      hint: me.licence.expiry ? 'Your licence must be valid after your return date. Check the expiry date.' : 'The number and the expiry date of your licence.' } : null,
    ready: steps ? { done: steps.filter((x) => x.done).length, total: steps.length, steps } : null,
    coverage: cov, cards: cards.filter((c) => c.country === 'CA'), return_text: cov ? fmtDay(cov.return_date) : '',
    switched: sw ? `On ${fmtDay(sw.at.slice(0, 10))} our team changed your coverage from ${sw.from_label} to ${sw.to_label}. Your total went from ${c$(sw.total_before_cents)} to ${c$(sw.total_after_cents)}.${sw.note ? ` ${sw.note}` : ''}` : null
  };
}

/** The self check-in (the site's pickup/page.tsx): the guided steps and whether the licence and selfie are asked for. */
export async function pickupView(user: SessionUser, b: MyBooking): Promise<PickupPageView> {
  const [steps, lic, seen] = await Promise.all([rpc('server_guided_steps' as never, {} as never, { role: 'service_role', skipViewAs: true }).catch(() => null), licenceState(b.id, user.id).catch(() => null),
    rpc('server_pickup_identity_view', { p_by: user.id, p_booking: b.id }, { role: 'service_role', skipViewAs: true }).catch(() => null) as unknown as Promise<PickupView | null>]);
  const me = lic?.drivers.find((d) => d.role === 'renter');
  const given = (x: string | null | undefined) => x === 'approved' || x === 'submitted';
  return { steps: [...stepsOf(steps)], identity_known: !!me && given(me.licence.licence_front) && given(me.licence.selfie), identity: seen?.last ?? null };
}

export async function accidentView(user: SessionUser, b: MyBooking): Promise<AccidentView> {
  const d = (await rpc('server_accident_card' as never, { p_booking: b.id, p_by: user.id } as never, SR)) as unknown as AccidentCardData;
  const c = coverageBlock(d.coverage);
  return { number: b.booking_number, company: d.company.trade_name, car: [d.car.year, d.car.make, d.car.model].filter(Boolean).join(' ') || 'Car', plate: d.car.plate ?? 'n/a',
    steps: accidentSteps(d), coverage: { ...c, waiting: d.coverage.kind !== 'none' && !d.coverage.confirmed }, renter: d.renter, vin: d.car.vin };
}

type Helper = { ok: boolean; first_name?: string; vehicle?: string | null; days?: number | null; delivered?: boolean; staff?: string[]; google_url?: string | null; reviewed?: boolean };
export async function reviewView(user: SessionUser, b: MyBooking): Promise<ReviewView> {
  const [s, st] = await Promise.all([getSettings(), reviewState(user, b.id)]);
  const token = await rpc('renter_review_token', { p_booking: b.id, p_by: user.id }, SR).catch(() => null) as string | null;
  const h = token ? ((await rpc('server_review_helper', { p_token: token }, { role: 'service_role', skipViewAs: true }).catch(() => null)) as unknown as Helper | null) : null;
  const google = h?.google_url ?? (s.google_place_id ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(s.google_place_id)}` : null);
  return { number: b.booking_number, can_review: st.can_review, google, phone: s.phone_display ?? null,
    review: st.review ? { rating: st.review.rating, title: st.review.title, body: st.review.body, status: st.review.status, staff_reply: st.review.staff_reply } : null,
    helper: token && h?.ok && !st.review ? { first_name: h.first_name ?? '', vehicle: h.vehicle ?? null, days: h.days ?? null, delivered: !!h.delivered, staff: h.staff ?? [], reviewed: !!h.reviewed } : null };
}

const day = (iso: string | null | undefined) => (iso ? when(iso.length === 10 ? `${iso}T12:00:00Z` : iso, false) : '');
export async function rideshareView(user: SessionUser, b: MyBooking): Promise<RideshareView> {
  const f = (await rpc('server_rideshare_docs', { p_by: user.id, p_booking: b.id }, SR).catch(() => null)) as unknown as RideshareFacts | null;
  if (!f || (!f.open && f.requests.length === 0)) return { number: b.booking_number, open: false, shown: false, agreement_doc: null, requests: [], waitNote: RIDESHARE_WAIT_NOTE, letters: [] };
  const platforms = f.requests[0] ? f.requests[0].labels.join(', ') : '';
  const co = f.company.legal_name ?? '';
  const car = carWords(f.car);
  const period = `${when(f.pickup_at)} to ${when(f.return_at)}`;
  const drivers = f.drivers.length ? f.drivers.join(', ') : f.renter ?? '';
  const head = [`${co}${f.company.trade_name ? ` (operating as ${f.company.trade_name})` : ''}`, [f.company.address, f.company.phone, f.company.email].filter(Boolean).join(' · '), `${day(f.issued_at)} · Rental ${f.booking_number}`];
  const signoff = [co, `Rental operations${f.company.phone ? `, ${f.company.phone}` : ''}`];
  const letter = (kind: LetterKind): RideshareView['letters'][number] => kind === 'vehicle' ? {
    kind, head, greeting: `To whom it may concern${platforms ? ` at ${platforms}` : ''},`, title: 'Vehicle registration and ownership', signoff,
    paragraphs: [`The vehicle below is in the care, custody and control of ${co}, which rents it to ${f.renter} under rental agreement ${f.booking_number} for ${period}.`,
      `${co} authorizes the drivers named above to use this vehicle on ${platforms || 'the platform'} for the rental period. Questions about the vehicle go to ${co}${f.company.phone ? ` at ${f.company.phone}` : ''}${f.company.email ? ` or ${f.company.email}` : ''}.`],
    rows: [['Vehicle', car], ['Plate', `${f.car.plate ?? ''} (Ontario)`], ['VIN', f.car.vin ?? ''], ['Authorized drivers', drivers]] } : {
    kind, head, greeting: `To whom it may concern${platforms ? ` at ${platforms}` : ''},`, title: 'Proof of insurance and coverage', signoff,
    paragraphs: [`The vehicle ${car}, plate ${f.car.plate ?? ''}, VIN ${f.car.vin ?? ''}, is rented by ${co} to ${f.renter} under rental agreement ${f.booking_number} for ${period}.`,
      ...(f.fleet_policy ? [] : [`The vehicle is insured under ${co}'s fleet automobile policy (third-party liability as Ontario law requires).`]),
      `Coverage for damage to the vehicle during this rental: ${f.coverage_card?.short ?? 'as set out in the rental agreement'}${f.coverage?.kind === 'own_policy' && f.coverage.insurer_name ? ` (${f.coverage.insurer_name}${f.coverage.policy_expiry ? `, valid to ${day(f.coverage.policy_expiry)}` : ''})` : ''}${f.coverage?.kind === 'plan' && f.coverage.plan_provider ? ` (${f.coverage.plan_provider})` : ''}. ${f.coverage_card?.proof_words ?? ''}.`,
      `This letter confirms the rental and its coverage for the platform's records. The rental agreement ${f.booking_number} sets out the terms.`],
    rows: f.fleet_policy ? [['Fleet automobile policy', `${f.fleet_policy.insurer_name}, policy ${f.fleet_policy.policy_number}`], ['Named insured', co], ['In force', `${day(f.fleet_policy.effective_on)} to ${day(f.fleet_policy.expires_on)}`]] : [] };
  return { number: b.booking_number, open: f.open, shown: true, agreement_doc: f.agreement_document_id, waitNote: RIDESHARE_WAIT_NOTE,
    requests: f.requests.map((r) => ({ id: r.id, labels: r.labels.join(', '), ready: r.status === 'ready', files: r.files.map((x) => ({ id: x.id, label: x.label, document_id: x.document_id })) })), letters: f.requests.length ? [letter('coverage'), letter('vehicle')] : [] };
}

export async function walkView(user: SessionUser, b: MyBooking): Promise<WalkView | null> {
  const [w, s, addons, deposit] = await Promise.all([
    rpc('server_my_walkthrough', { p_booking: b.id, p_by: user.id }, SR).then((x) => x as unknown as Walk | null).catch(() => null), getSettings(),
    rpc('server_my_booking_addons', { p_booking: b.id, p_by: user.id }, SR).then((x) => x as unknown as { items?: Array<{ prepaid_fuel?: boolean }> } | null).catch(() => null),
    rpc('server_deposit_amount', { p_booking: b.id, p_hold: true }, SR).catch(() => null)]);
  if (!w?.enabled) return null;
  const card = b.payments.find((p) => p.card_last4)?.card_last4 ?? null;
  const facts: Facts = {
    number: b.booking_number, status: b.status, pickupWhen: when(b.pickup_at), returnWhen: when(b.return_at),
    pickupPlace: b.pickup_place, returnPlace: b.return_place && b.return_place !== b.pickup_place ? b.return_place : null, delivery: b.pickup_method === 'delivery',
    depositText: b.deposit_cents > 0 ? money(deposit ?? b.deposit_cents) : null, cardLast4: card, kmTotal: b.km_allowance_total,
    overageText: b.overage_cents_per_km ? c$(b.overage_cents_per_km) : null,
    prepaidFuel: (addons?.items ?? []).some((a) => a.prepaid_fuel), phone: s.phone_display ?? s.phone ?? null, roadside: s.roadside_phone_display ?? s.roadside_phone ?? null,
    mapsPickup: mapLink(b.pickup_place), mapsReturn: mapLink(b.return_place), handedOver: !!b.handed_over_at, checkedIn: !!b.checked_in_at,
    licenceInReview: licenceInReview(stillNeededOf(b)), licenceCleared: licenceCleared(stillNeededOf(b))
  };
  return { number: b.booking_number, walk: w, facts, car: carName(b), dates: `${when(b.pickup_at)} to ${when(b.return_at)}` };
}

const SIDE: Record<string, string> = { pickup: 'Check-in (pickup)', return: 'Check-out (return)', swap_out: 'Car swapped out', swap_in: 'Car swapped in' };
const shotName = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const pct = (v: number | null, electric: boolean | null) => (v === null || v === undefined ? '' : electric ? `${v}%` : `${Math.round(v / 12.5)}/8 (${v}%)`);
export async function reportView(user: SessionUser, b: MyBooking): Promise<ReportView | null> {
  const r = (await rpc('server_renter_handover_report', { p_booking: b.id, p_by: user.id }, SR).catch(() => null)) as unknown as HandoverReportData | null;
  if (!r?.booking_id) return null;
  const st = await storage();
  const signed = await Promise.all(r.reports.map(async (side) => ({ side, photos: await Promise.all(side.photos.map(async (p) => ({ ...p, src: await st.signedDownloadUrl(p.bucket as Bucket, p.path, 900).catch(() => null) }))) })));
  const late = r.minutes_late > 0;
  const facts: Array<[string, string]> = ([
    ['Due back', when(r.return_at)],
    ['Checked in', r.handed_over_at ? when(r.handed_over_at) : 'Not yet'],
    ['Checked out', r.checked_in_at ? when(r.checked_in_at) : r.status === 'on_rent' ? 'Still out' : 'Not yet'],
    ['Late', late ? `${r.checked_in_at ? 'Late by' : 'Overdue by'} ${fmtDuration(r.minutes_late)}${r.grace_minutes ? ` (grace period ${fmtDuration(r.grace_minutes)})` : ''}` : 'On time'],
    ['Odometer', r.km_out !== null ? `${r.km_out.toLocaleString('en-CA')} km out${r.km_in !== null ? `, ${r.km_in.toLocaleString('en-CA')} km in` : ''}` : ''],
    ['Kilometres', r.km_driven !== null ? `${r.km_driven.toLocaleString('en-CA')} driven of ${(r.km_allowance ?? 0).toLocaleString('en-CA')} included${r.km_over > 0 ? `: ${r.km_over} km over` : ''}` : ''],
    [r.electric ? 'Charge' : 'Fuel', r.fuel_out_pct !== null ? `${pct(r.fuel_out_pct, r.electric)} out${r.fuel_in_pct !== null ? `, ${pct(r.fuel_in_pct, r.electric)} in` : ''}${r.fuel_short_pct > 0 ? `: ${r.fuel_short_pct}% lower` : ''}` : '']
  ] as Array<[string, string]>).filter(([, v]) => v);
  const out = signed.find((x) => x.side.kind === 'pickup'); const back = signed.find((x) => x.side.kind === 'return');
  const cell = (label: string, x: typeof out) => { const d = x ? pickDash(x.photos) : null;
    return { label, url: d?.src ?? null, caption: `${label}: ${x?.side.odometer_km != null ? `${x.side.odometer_km.toLocaleString('en-CA')} km` : 'no odometer'}, ${r.electric ? 'charge' : 'fuel'} ${pct(x?.side.fuel_pct ?? null, r.electric) || 'not given'}` }; };
  const extra = r.charges.filter((c) => READING_CHARGE_KEYS.has(c.key) && c.amount_cents !== 0);
  const side = ({ side: x, photos }: { side: ConditionSide; photos: Array<ConditionSide['photos'][number] & { src: string | null }> }) => ({
    id: x.id, title: SIDE[x.kind] ?? x.kind,
    rows: ([['When', x.performed_at ? when(x.performed_at) : ''], ['By', x.performed_by_name ?? ''], ['Odometer', x.odometer_km !== null ? `${x.odometer_km.toLocaleString('en-CA')} km` : ''],
      [r.electric ? 'Charge' : 'Fuel', pct(x.fuel_pct, r.electric)], ['Keys', x.keys_count != null ? String(x.keys_count) : ''], ['Cleanliness', x.cleanliness ? x.cleanliness.replace(/_/g, ' ') : ''],
      ['Signed', x.renter_signed_at ? 'Renter and staff' : x.renter_declined_to_sign ? 'Staff (the renter declined to sign)' : x.unattended ? 'Staff (unattended)' : 'Staff'], ['Notes', x.notes ?? '']] as Array<[string, string]>).filter(([k, v]) => v || k === 'When' || k === 'By'),
    damages: x.damages.map((d) => `${d.label} ${d.location}${d.kind ? `, ${d.kind}` : ''}${d.size_cm ? `, ${d.size_cm} cm` : ''}: ${d.description}${d.is_new ? ' (new)' : ' (recorded before)'}${d.status_vs_pickup === 'worse' ? ' (worse than at pickup)' : ''}`),
    photos: photos.map((p) => ({ url: p.src, caption: `${p.angle ? angleLabel(p.angle) : shotName(p.shot)}${p.damage_label ? ` ${p.damage_label}` : ''}${p.added_later_by ? '' : p.taken_by_name ? ` · by ${p.taken_by_name}` : ''}${p.taken_at ? ` · ${p.added_later_by ? 'taken ' : ''}${when(p.taken_at)}` : ''}${p.added_later_by ? ` · added later by ${p.added_later_by}` : ''}`,
      where: p.latitude !== null && p.longitude !== null ? `https://www.google.com/maps/search/?api=1&query=${p.latitude},${p.longitude}` : null }))
  });
  return { number: b.booking_number, car: carName(b), dates: `${when(b.pickup_at)} to ${when(b.return_at)}`, title: `${r.vehicle}${r.plate ? ` · ${r.plate}` : ''}`, facts, late,
    readings: out || back ? { cells: [cell('Check-in', out), cell('Check-out', back)],
      line: r.km_driven !== null ? `${r.km_driven.toLocaleString('en-CA')} km driven, ${(r.km_allowance ?? 0).toLocaleString('en-CA')} km included${r.km_over > 0 ? `: ${r.km_over.toLocaleString('en-CA')} km over${r.overage_cents_per_km ? ` at ${c$(r.overage_cents_per_km)} a km` : ''}` : ', none over'}.${r.fuel_out_pct !== null && r.fuel_in_pct !== null ? ` ${r.electric ? 'Charge' : 'Fuel'} ${r.fuel_short_pct > 0 ? `${Math.max(1, Math.round(r.fuel_short_pct / 12.5))}/8 lower than at check-in` : 'as at check-in or more'}.` : ''}` : null,
      charges: extra.map((c) => ({ label: c.label, amount_cents: c.amount_cents + c.hst_cents })) } : null,
    charges: r.charges.map((c) => ({ label: c.label, amount_cents: c.amount_cents + c.hst_cents })), sides: signed.map(side) };
}

export async function checkinVisitView(user: SessionUser, b: MyBooking): Promise<CheckinVisitView> {
  const s = await renterCheckin(user.id, b.booking_number);
  const v = s.visit;
  const booked = v?.status === 'booked';
  return { number: b.booking_number, on: s.on, line: nextLine(s), open: !!v && ['due', 'booked'].includes(v.status), place: v?.place === 'request' ? 'request' : 'office', note: v?.request_note ?? '',
    booked: booked && v ? { text: v.place === 'request' ? `By request: ${v.request_note ?? ''}. We will confirm the time with you.`
      : `${dayWords(v.slot_at ? new Date(v.slot_at).toLocaleDateString('sv-SE', { timeZone: 'America/Toronto' }) : v.due_on)}, ${v.slot_at ? timeWords(v.slot_at) : ''}. ${v.place_words}.` } : null,
    days: slotsByDay(s.slots ?? []).map(([d, list]) => ({ day: d, title: dayWords(d), slots: list.map((x) => ({ at: x.at, label: timeWords(x.at) })) })) };
}

export async function addonPayView(user: SessionUser, b: MyBooking): Promise<AddonPayView> {
  const [u, card] = await Promise.all([unpaidAddons(b.id, user.id), cardPayments()]);
  return { number: b.booking_number, car: carName(b), dates: `${when(b.pickup_at)} to ${when(b.return_at)}`, total_cents: u.total_cents,
    items: u.items.map((i) => ({ id: i.booking_addon_id, name: i.name, total_cents: i.total_cents })), card_on: cardOn(card),
    offline: cardOn(card) ? null : { email: card?.e_transfer_email ?? null, direct_deposit: card?.direct_deposit ?? null } };
}
