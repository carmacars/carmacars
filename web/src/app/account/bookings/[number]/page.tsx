import { stop } from '@/lib/clock';
import { newestFirst } from '@/lib/sort';
import { WIZ } from '@/features/booking/wizard-copy';
import { BookingFilesCard } from '@/features/booking-files/BookingFilesCard';
import { DEPOSIT_TITLE, depositOnly, signPayOf, signPayOpen } from '@/features/portal/sign-pay';
import { TripDoneOnce } from '@/features/loyalty/TripDoneOnce';
import { DepositReleasedOnce } from '@/features/loyalty/DepositReleasedOnce';
import { Moment } from '@/features/motion/Moment';
import { ConfirmedOnce } from '@/features/motion/Progress';
import Link from '@/components/Link';
import { More } from '@/features/portal/Chrome';
import { InfoTip } from '@/components/InfoTip';
import { seoMeta } from '@/features/seo/meta';
import { money } from '@/lib/format';
import { getFleet, getSettings } from '@/lib/site';
import { when } from '@/features/agreement/model';
import { renterStep } from '@/server/portal/next-step';
import { AWAITING_SIGNATURE, STATUS, awaitingSignature, bookingPath, progress } from '@/features/portal/status';
import { returnReportable, selfPickupOffered } from '@/features/returns/claim';
import { Back, PriceBreakdown } from '@/features/portal/Blocks';
import { AddToCalendar } from '@/features/portal/AddToCalendar';
import { PickupCountdown } from '@/features/portal/PickupCountdown';
import { PickupSteps } from '@/features/portal/PickupSteps';
import type { AgreementExtra } from '@/features/agreement/extra';
import { ourPlace } from '@/features/portal/our-place';
import { requestNow } from '@/features/va/lanes';
import { googleWalletReady, walletReady } from '@/server/wallet';
import { InfoReply } from '@/features/portal/InfoReply';
import { Messages, type Msg } from '@/features/portal/Messages';
import { rpc } from '@/lib/db/repo';
import { PortalWithdraw } from '@/features/portal/Withdraw';
import { RequestNotes } from '@/features/portal/RequestNotes';
import type { RequestNote } from '@/server/actions/portal';
import { ChangeRequestActions } from '@/features/portal/SelfService';
import { afterTrip, myBooking, myTripPhotos, reviewState } from '@/server/portal/data';
import { LicenceNotice, licenceState, renterMissing } from '@/features/portal/LicenceNotice';
import { door } from '@/server/door';
import { bookingDriverLinks } from '@/server/portal/driver-links';
import { DriverLink } from '@/features/portal/DriverLink';
import { PushInvite } from '@/features/push/PushAlerts';
import { PortalAddons, type MyAddons } from '@/features/addons/PortalAddons';
import { renterPayBalance } from '@/server/actions/balance';
import { OwedList } from '@/features/portal/OwedList';
import { creditWords, OWED_STATUSES, oweRows, type RenterBalance } from '@/features/portal/owed';
import { EtransferPay } from '@/features/money/EtransferPay';
import { cardOn, type RenterEtransfer } from '@/features/money/card-pay';
import { cardPayments } from '@/server/card-provider';
import type { HandoverReportData } from '@/features/handover/types';
import { partyLines, ruleLines, type BookingParties } from '@/features/partner-portal/rules';
import { AnimatedNumber, Disclosure, DocumentList, DocumentRow, MoneyCard, PortalCard, ProgressRing, QuickAction, QuickActions, type MoneyPart } from '@/components/portal-ui';
import { samePage } from '@/features/portal/stage-hints';
import { TripHero, ourAddress, tripPhoto } from '@/features/portal/trip';
import { CheckinCard } from '@/features/checkins/CheckinCard';
import { renterCheckin } from '@/server/checkins';
import { placeText } from '@/features/portal/Blocks';
import { nextAction, stageSummary, stages, todos } from '@/features/portal/next-action';
import { quickLinks } from '@/features/portal/quick-links';
import { NextActionPanel } from '@/features/portal/NextActionPanel';
import { StepTracker } from '@/features/portal/StepTracker';
import { extendable, moneyParts } from '@/features/portal/trip-model';
import { CompleteDetails } from '@/features/portal/CompleteDetails';
import { StillNeeded } from '@/features/portal/StillNeeded';
import { showNeeds, stillNeededOf } from '@/features/portal/still-needed';
import { renterDetails } from '@/server/portal/renter-details';
import { STAGES, type Walk } from '@/features/walkthrough/model';
import { AccidentSummary } from '@/features/accident-card/AccidentCard';
import { AccidentReport } from '@/features/accident-card/AccidentReport';
import { incidentHref } from '@/features/incident-cards/digital';
import type { AccidentCardData } from '@/features/accident-card/model';
import { READING_CHARGE_KEYS } from '@/features/handover/reading';
import { SecondaryContactForm, type ContactValue } from '@/features/portal/SecondaryContactForm';
import { MyProtection } from '@/features/protection/MyProtection';
import type { ProtectionOptions } from '@/features/protection/model';
import { cardName, type CardList } from '@/features/coverage/cards';
import { RequestNotice } from '@/features/booking/RequestNotice';
import { BookNowPopup } from '@/features/booking/BookNow';
import { instantPath } from '@/server/portal/book-now';
import { docTitle, newestCopies } from '@/features/portal/document-copies';
import { TipPicker } from '@/features/portal/TipPicker';
import type { TipOptions } from '@/features/money/tips';
import { ASK } from '@/features/portal/ask-prefill';
import { askNow, depositPriceNote, depositView, hereNow, onPlan } from '@/features/portal/after-trip';
import { ChargesCard, DepositCard, PlanCard, RefundCard } from '@/features/portal/AfterTripCards';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ number: string }> }) {
  const n = decodeURIComponent((await params).number);
  return seoMeta({ title: `Booking ${n}`, path: `/account/bookings/${n}`, noindex: true, description: 'Your booking: status, next step, price, drivers and documents.' });
}

const CHANGE: Record<string, string> = { requested: 'asked for, waiting for our answer', proposed: 'suggested by us, waiting for your answer', approved: 'approved, waiting for your signature',
  applied: 'done', declined: 'declined', cancelled: 'withdrawn', expired: 'not accepted in time' };

const BADGE: Record<string, string> = { id_front: 'ID', id_back: 'ID', face: 'IMG', face_photo: 'IMG', condition_report: 'PDF' };
const KIND: Record<string, string> = { rental_amendment: 'Booking amendment', rental_agreement: 'Rental agreement', receipt: 'Receipt', renter_statement: 'Statement', condition_report: 'Condition Report', coverage_proof: 'Proof of coverage', id_front: 'Licence, front', id_back: 'Licence, back', face: 'Selfie' };
// what the renter asks for in a message, from an action tile (?ask=): the message box starts with it

export default async function BookingPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { b, user } = await myBooking((await params).number);
  // receipts and statements, rendered on request and kept once final (migration 0032)
  const [files, thread, photos, fleet] = await Promise.all([
    door<Array<{ kind: string; key: string; title: string; at: string }>>(user.id, 'ops_read', 'files', { for: 'booking', id: b.id }).catch(() => []),
    // the booking's messages, read as the signed-in renter (migration 0033)
    rpc('my_booking_messages', { p_number: b.booking_number }, { role: 'authenticated', userId: user.id }).then((x) => (x ?? []) as unknown as Msg[]).catch(() => [] as Msg[]),
    myTripPhotos(user), getFleet().catch(() => [])]);
  // REQ-989 (6433): a partner's car: who owns it, who you contract with, whose policy applies and the owner's rules (null for our cars)
  const parties = (await rpc('server_booking_parties', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).catch(() => null)) as unknown as BookingParties | null;
  const [sp, s, addons, report, walk] = await Promise.all([searchParams, getSettings(),
    // the add-ons on the booking and what may still be added (0066)
    b.booking_type === 'owner' ? Promise.resolve(null) : rpc('server_my_booking_addons', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).then((x) => x as unknown as MyAddons).catch(() => null),
    // the kilometres driven, once the car is back (the photo report's reading, 0130)
    b.checked_in_at ? rpc('server_renter_handover_report', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).then((x) => x as unknown as HandoverReportData | null).catch(() => null) : Promise.resolve(null),
    // the rental walkthrough (0291): how far the renter is, for the card that opens it
    rpc('server_my_walkthrough', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).then((x) => x as unknown as Walk | null).catch(() => null)]);
  // REQ-1475 (CC-11018): the late-return terms of this booking, for How pickup works
  const lateTerms = b.status === 'confirmed'
    ? await rpc('server_agreement_extra', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).then((x) => (x as unknown as AgreementExtra | null)?.late ?? null).catch(() => null) : null;
  // 5132: the renter's notes on their open request
  const reqNotes = ['requested', 'offered', 'pending_payment'].includes(b.status)
    ? await rpc('renter_request_notes', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).then((x) => (x ?? []) as unknown as RequestNote[]).catch(() => [] as RequestNote[]) : null;
  // 0910: the accident card of this booking (its own coverage), from confirmation to the return
  const accident = ['pending_payment', 'confirmed', 'on_rent'].includes(b.status) && b.booking_type !== 'owner'
    ? await rpc('server_accident_card' as never, { p_booking: b.id, p_by: user.id } as never, { role: 'service_role' }).then((x) => x as unknown as AccidentCardData).catch(() => null) : null;
  // r35a (1302): the secondary contact of this booking (else the profile's)
  const second = b.booking_type !== 'owner' && !['closed', 'cancelled', 'declined', 'expired', 'no_show'].includes(b.status)
    ? await rpc('server_secondary_contact', { p_by: user.id, p_booking: b.id }, { role: 'service_role' }).then((x) => x as unknown as { profile: ContactValue | null; booking: ContactValue | null }).catch(() => null) : null;
  // r41 (2540, 2541): Change my protection, once the offer is approved and until the return
  const protection = b.booking_type !== 'owner' && ['pending_payment', 'confirmed', 'on_rent'].includes(b.status)
    ? await rpc('renter_protection_options' as never, { p_booking: b.id, p_by: user.id } as never, { role: 'service_role' }).then((x) => x as unknown as ProtectionOptions).catch(() => null) : null;
  const protectionCards = protection && protection.option !== 4 ? (((await rpc('card_coverage_public', {}).catch(() => null)) as unknown as CardList | null)?.cards ?? [])
    .filter((c) => c.is_active && c.coverage !== 'none').map((c) => ({ id: c.id, label: cardName(c) })) : [];
  const rideshareOpen = b.booking_type !== 'owner' && ['pending_payment', 'confirmed', 'on_rent'].includes(b.status);
  const readingCharges = (report?.charges ?? []).filter((c) => READING_CHARGE_KEYS.has(c.key) && c.amount_cents !== 0);
  const laterLines = new Set((addons?.items ?? []).filter((a) => a.after_booking).map((a) => a.line_item_id).filter(Boolean));
  // REQ-1314: the deposit, the charges after the trip, the refund and the payment plan, as they stand
  const after = b.booking_type !== 'owner' && !['requested', 'declined', 'expired'].includes(b.status) ? await afterTrip(user, b.id) : null;
  const dep = after ? depositView(after.deposit, b.status) : undefined;
  const tripOver = ['returned', 'closed', 'cancelled'].includes(b.status);
  const here = b.booking_type === 'owner' ? null : hereNow(b);
  // REQ-1314: on a payment plan only what is due by now is asked for, once: asked is the booking without its whole-rental ask
  const plan = after?.plan ?? null;
  const asked = onPlan(b, plan);
  const nx = await renterStep(asked, user.id);
  // REQ-1420: the pop-up on an open request that can become an offer by itself
  const bookNow = b.status === 'requested' && !b.info_requests.some((q) => q.status === 'open') ? await instantPath(b.booking_number, user.id) : null;
  const step = b.status === 'returned' && dep ? { ...nx, note: '' } : nx; // the deposit card right below says where the money is
  // what is still owing after a change by our team (0132): the balance, with Pay
  const balance = OWED_STATUSES.includes(b.status)
    ? ((await rpc('renter_balance', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).catch(() => null)) as unknown as RenterBalance | null) : null;
  const balanceAll = balance && balance.balance_cents > 0 ? balance.balance_cents : 0;
  const balanceDue = askNow(balanceAll, plan);
  // 7526 (REQ-1346): charges after the return and invoices of their own, each with its Pay; 7525: the credit that waits
  const owed = oweRows(balance);
  const owedCents = owed.reduce((n, r) => n + r.cents, 0);
  const credit = creditWords(balance?.credit_cents ?? 0);
  // r48 (2970): the car went out with the deposit still owed: say what is owed and how it is asked for
  const depOwed = b.status === 'on_rent' && b.booking_type !== 'owner'
    ? ((await rpc('server_my_deposit_pending', { p_booking: b.id, p_by: user.id }, { role: 'service_role' }).catch(() => null)) as unknown as { pending: boolean; amount_cents?: number } | null) : null;
  // hotfix 3650: card payments paused: a deposit still owed is sent by e-Transfer from here (the payment box always shows)
  const depositAlone = b.status === 'pending_payment' && depositOnly(signPayOf(b));   // REQ-1313: signed, nothing due for the rental
  const cardState = (depositAlone || owed.length > 0 || ['confirmed', 'on_rent', 'returned'].includes(b.status)) && b.booking_type !== 'owner' ? await cardPayments() : null;
  const cardOff = !!cardState && !cardOn(cardState);
  const etDep = cardOff && (depositAlone || ['confirmed', 'on_rent'].includes(b.status)) && (b.deposit_cents ?? 0) > 0 ? ((await rpc('server_renter_etransfer_state', { p_booking: b.id, p_user: user.id }, { role: 'service_role' }).catch(() => null)) as unknown as RenterEtransfer | null) : null;
  const showEtDep = !!etDep && ((etDep.deposit_method === 'e_transfer' && etDep.deposit_cents > 0) || !!etDep.open);
  // the licence first (0130): from the request until it is on file
  const licMissing = ['requested', 'offered', 'pending_payment'].includes(b.status) ? renterMissing(await licenceState(b.id, user.id)) : null;
  // the agreement's blanks the renter fills in (0195): a blocking step at the top, before signing and paying
  const rd = await renterDetails(b, user.id);
  const detailsMissing = rd.missing;
  const openQ = b.info_requests.filter((q) => q.status === 'open');
  // each additional driver's own signing link (migration 0040: versioned, expiring, renewed here)
  const links = b.agreement && b.drivers.some((d) => d.role === 'additional') ? await bookingDriverLinks(b.id, user.id) : [];
  const waiting = b.change_requests.find((c) => ['proposed', 'approved'].includes(c.status));
  const live = ['confirmed', 'on_rent'].includes(b.status);
  const wallet = live && walletReady();
  const gwallet = live && googleWalletReady();
  // one approved but not paid means nothing once the car is back
  const exts = b.extensions.filter((e) => e.status !== 'approved' || extendable(b.status));
  const ext = exts[exts.length - 1];
  const phone = s.phone_display ?? s.phone;
  const tel = s.phone ?? phone;
  const roadside = s.roadside_phone ?? null;
  const card = b.payments.find((p) => p.purpose === 'booking_total' && p.card_last4);
  const photo = tripPhoto(photos, b, fleet.find((c) => c.slug === b.slug)?.cover ?? null);
  // 0750: the one rule (the Sign and pay page and the payment read the same)
  const rule = signPayOf(asked);
  const signed = rule.signed || (!signPayOpen(rule) && !!b.agreement?.renter_signed_at);
  // the hero's next step names the action the tests and the guide know (live-sign, live-pay)
  const stepId = b.status === 'on_rent' && b.added_live && !signed ? 'live-sign' : b.link_due && signed ? 'live-pay' : 'booking-next-step-cta';
  // r40: the booking's steps in six plain stages (done, now, later), from progress()
  const track = stages(progress(b), b.status);
  const reviewDue = b.status === 'closed' && b.booking_type !== 'owner' ? await reviewState(user, b.id).then((r) => !r.review && !!r.can_review).catch(() => false) : false;
  // r48 part 2 (3053): after the return, the receipt offers a tip for the team
  const tips = ['returned', 'closed'].includes(b.status) && b.booking_type !== 'owner'
    ? ((await rpc('server_tip_options', { p_booking: b.id }, { role: 'service_role' }).catch(() => null)) as unknown as TipOptions | null) : null;
  // r50 (4000): the monthly check-in visit of a long rental
  const checkin = ['confirmed', 'on_rent'].includes(b.status) && b.booking_type !== 'owner' ? await renterCheckin(user.id, b.booking_number) : null;
  const addr = ourAddress(s);
  // r50 hotfix 2: the countdown shows from the offer until the car is picked up
  const pickupLeft = new Date(b.pickup_at).getTime() - requestNow();
  const countdownOn = ['offered', 'pending_payment', 'confirmed'].includes(b.status) && pickupLeft > -6 * 3600e3 && !b.handed_over_at;
  const act = nextAction(asked, step, { pickupPlace: placeText(b.pickup_place ?? addr, b.pickup_method, true), returnPlace: placeText(b.return_place ?? addr, b.return_method, false),
    balanceCents: balanceDue, needs: stillNeededOf(asked), reviewDue });

  // REQ-1430: one button for one thing: the money card does not repeat the button "Do this next" already shows
  const heroHref = act.actions.find((a) => a.primary)?.href ?? null;
  const inHero = (sub?: string) => !!sub && bookingPath(b.booking_number, sub) === heroHref;
  // money: what is paid and what is open, by part, as the database stored it
  const m = moneyParts({ status: b.status, renter_due_at_booking_cents: b.renter_due_at_booking_cents, deposit_cents: b.deposit_cents, link_due: asked.link_due, signed,
    payments: b.payments, refunds: b.refunds, extensions: b.extensions, addons: addons?.items ?? [], changes: b.change_requests });
  const parts: MoneyPart[] = m.parts.map((p) => ({ key: p.key, label: p.key === 'deposit' ? <>{p.label}<InfoTip k="deposit" topic="the deposit" testId="info-deposit" /></> : p.label, amount: money(p.cents, { cents: true }), state: p.key === 'deposit' && dep && dep.state !== 'returned' ? 'info' : p.state, note: p.key === 'deposit' && dep ? dep.tile : p.note,
    href: p.sub ? bookingPath(b.booking_number, p.sub) : undefined, cta: (p.state === 'owing' || p.state === 'info') && !inHero(p.sub) ? p.cta : undefined, testId: `money-${p.key}` }));
  // a rental with a payment link already shows its whole amount as owing
  if (balanceDue && !asked.link_due) parts.push({ key: 'owe-balance', label: 'Balance due', amount: money(balanceDue, { cents: true }), state: 'owing', note: plan ? 'due now on your payment plan' : 'after a change or a charge added', testId: 'money-owe-balance' });
  for (const r of owed) parts.push({ key: `owe-${r.key}`, label: r.title, amount: money(r.cents, { cents: true }), state: 'owing', testId: `money-owe-${r.key}` });
  const owingCents = m.owingCents + (asked.link_due ? 0 : balanceDue) + owedCents;
  const firstOwing = m.parts.find((p) => p.state === 'owing');
  const receipts = [...b.documents.filter((d) => !d.purged && ['receipt', 'renter_statement'].includes(d.kind)).map((d) => ({ key: d.id, kind: d.kind, title: KIND[d.kind] ?? d.title ?? 'Receipt', at: d.created_at, href: `/account/documents/${d.id}` })),
    ...files.filter((f) => ['receipt', 'renter_statement', 'statement'].includes(f.kind)).map((f) => ({ key: `${f.kind}:${f.key}`, kind: f.kind, title: f.title, at: f.at, href: `/files/${f.kind}/${f.key}` }))];

  // REQ-1430: confirmed, the big countdown below is the one clock on the page
  const counting = countdownOn && b.status === 'confirmed';
  const next = <NextActionPanel a={counting ? { ...act, deadline: null } : act} testId="booking-next-step" titleId="booking-next-step-h" primaryTestId={stepId} onBookingPage
    extra={live && (wallet || gwallet) ? <>{wallet && <a className="btn now__btn" href={bookingPath(b.booking_number, 'wallet')} data-testid="add-to-wallet">Add to Apple Wallet</a>}{gwallet && <a className="btn now__btn" href={bookingPath(b.booking_number, 'google-wallet')} data-testid="add-to-google-wallet">Add to Google Wallet</a>}</> : null} />; // calling us has its tile below

  return (
    <>
      <Back href="/account">Your trips</Back>
      {bookNow && <BookNowPopup number={b.booking_number} path={bookNow} car={`${b.vehicle_year} ${b.vehicle_make} ${b.vehicle_model}`} />}
      {sp.changed && <div className="pt-ok" role="status" data-testid="changed-panel"><h2 className="d3">Booking updated</h2><p>Your booking has the new details. The signed amendment is under Documents, and we emailed you a copy.</p></div>}
      {sp.declined && <div className="pt-ok" role="status" data-testid="declined-panel"><h2 className="d3">Change declined</h2><p>Your booking stays as it was. We let our team know.</p></div>}
      {sp.paid && b.status === 'on_rent' && b.added_live && !b.link_due && <div className="pt-ok" role="status" data-testid="paid-live-panel"><h2 className="d3">Paid, thank you</h2><p>Your card was charged {money(b.renter_due_at_booking_cents, { cents: true })} for your rental. Your signed agreement and receipt are below.</p></div>}
      {b.status === 'confirmed' && <PushInvite portal="renter" home={`/account/bookings/${b.booking_number}`} moment={{ key: 'booked', title: 'Get your pickup reminders as alerts', text: 'Pickup details, return reminders and messages from us on this device, the moment they happen.' }} />}
      {/* r35 S2: paid: the confirmed moment (a check, confetti, the car keys) */}
      {sp.paid && (b.status === 'confirmed' || b.status === 'on_rent') && <Moment kind="receipt" />}
      {/* r36: confirmed without the pay page (staff confirmed it, paid another way): the moment once on this device */}
      {b.status === 'confirmed' && <ConfirmedOnce booking={b.booking_number} silent={!!sp.paid} />}
      {b.status === 'closed' && b.booking_type !== 'owner' && <TripDoneOnce number={b.booking_number} />}
      {b.payments.some((p) => p.purpose === 'deposit' && p.kind === 'release' && p.status === 'succeeded') && <DepositReleasedOnce number={b.booking_number} />}
      {sp.paid && b.status === 'confirmed' && <div className="pt-ok" role="status" data-testid="paid-panel"><h2 className="d3" data-mo-burst="">Booking confirmed</h2><p>Your card was charged {money(card?.amount_cents ?? b.renter_due_at_booking_cents, { cents: true })} and the car is reserved for you. Your signed agreement and receipt are below.</p></div>}

      {/* r40 "Do this next": the one action and its button, then the steps and the one to-do list (what is still needed,
          the quick links and the agreement's details form); nothing above it competes */}
      {next}
      {/* r50 hotfix 2: Add to calendar (Apple, Google, Outlook, .ics) from the offer on; the live countdown once the booking is confirmed */}
      {countdownOn && <section className="stack" aria-label="Your pickup" data-testid="pickup-block">
        {b.status === 'confirmed' && <PickupCountdown until={b.pickup_at} initialMs={pickupLeft} place={placeText(b.pickup_place ?? addr, b.pickup_method, true)} />}
        {b.status === 'confirmed' && <PickupSteps b={b} place={ourPlace(b.pickup_place, addr)} tel={tel} phone={phone} late={lateTerms} />}
        <div className="row"><AddToCalendar number={b.booking_number} car={`${b.vehicle_year} ${b.vehicle_make} ${b.vehicle_model}`} pickup={b.pickup_at} ret={b.return_at} place={placeText(b.pickup_place ?? addr, b.pickup_method, true)} /></div>
      </section>}
      {!['cancelled', 'declined', 'expired', 'closed', 'no_show'].includes(b.status) ? (
        <PortalCard id="pt-prog" title={stageSummary(track).text} testId="trip-progress">
          <StepTracker number={b.booking_number} stages={track} shown={heroHref} todos={todos(b.booking_number, stillNeededOf(asked), quickLinks({ ...b, missing: b.readiness?.missing ?? null }, (licMissing?.length ?? 0) > 0)).filter((t) => !t.href || !samePage(t.href, heroHref))}>
            {detailsMissing.length > 0 && <Disclosure summary={<>Your details for the agreement <span className="pu-pill pu-pill--ready">Needed</span></>} open testId="todo-details">
              <CompleteDetails bare number={b.booking_number} missing={detailsMissing} known={rd.known} /></Disclosure>}
          </StepTracker>
        </PortalCard>
      ) : (() => { const n = stillNeededOf(asked); return showNeeds(n) ? <StillNeeded quiet number={b.booking_number} needs={n} testId="still-needed" /> : null; })()}
      {/* REQ-1314: once the trip is over, the money comes before the car */}
      {tripOver && dep && <DepositCard v={dep} number={b.booking_number} />}
      {after && <RefundCard refunds={after.refunds} none={b.status === 'cancelled' && b.cancellation?.refund_cents === 0} />}
      {after && <ChargesCard charges={after.charges} number={b.booking_number} deposit={dep} />}
      <TripHero b={b} photo={photo} settings={s} kmDriven={report?.km_driven ?? null} prepaidFuel={(addons?.items ?? []).some((a) => a.prepaid_fuel)} deposit={dep} noClock={counting}>
        {b.status !== 'requested' && <p className="small muted" data-testid="status-blurb">{awaitingSignature(b) ? AWAITING_SIGNATURE.blurb : sp.paid && b.status === 'confirmed' || signed && b.status === 'pending_payment' ? '' : STATUS[b.status].blurb}
          {b.status === 'confirmed' && <> Bring your original licence{card ? ` and the card ending ${card.card_last4}` : ', and your card if you paid by card'}.</>}</p>}
      </TripHero>
      {b.status === 'requested' && <RequestNotice testId="portal-request-notice" />}
      {checkin?.on && <CheckinCard s={checkin} number={b.booking_number} />}

      {showEtDep && etDep && <EtransferPay s={etDep} title={DEPOSIT_TITLE} />}
      {depOwed?.pending && !showEtDep && (
        <section className="pu-panel pu-panel--next" aria-labelledby="pt-dep" data-testid="renter-deposit-owed" data-guide="renter-deposit-owed"><h2 className="pu-title" id="pt-dep">Deposit still owed: {money(Number(depOwed.amount_cents ?? b.deposit_cents ?? 0), { cents: true })}</h2>
          <p>The deposit hold is not placed yet. It is a hold on your card, not a charge. Tap the link we send by text or email to place it, or call us{phone ? ` at ${phone}` : ''}.</p></section>
      )}
      {balanceDue > 0 && (
        <section className="pu-panel pu-panel--next" aria-labelledby="pt-bal" data-testid="renter-balance"><h2 className="pu-title" id="pt-bal">{plan ? 'Payment due' : 'Balance due'}: {money(balanceDue, { cents: true })}</h2>
          {cardOff ? <p data-testid="renter-balance-etransfer">{plan ? 'This is the part of your payment plan due now.' : 'Your booking changed, or a charge was added: this is what is still owing.'} Card payments are paused for a short while: send it by Interac e-Transfer to <b>{cardState?.e_transfer_email ?? 'our e-Transfer email'}</b> with <b>{b.booking_number}</b> as the message, or pay our team in cash.</p> : <>
          <p>{plan ? 'This is the part of your payment plan due now.' : 'Your booking changed, or a charge was added: this is what is still owing.'} Pay it by card now, or pay our team by e-Transfer or cash.</p>
          <form action={renterPayBalance}><input type="hidden" name="booking" value={b.id} />{plan && <input type="hidden" name="part" value="due" />}<button className="btn btn--primary" type="submit" data-testid="renter-pay-balance">Pay {money(balanceDue, { cents: true })}</button></form></>}</section>
      )}
      <OwedList rows={owed} bookingId={b.id} number={b.booking_number} etransfer={cardOff ? cardState?.e_transfer_email ?? 'our e-Transfer email' : null} />
      {credit && <p className="alert alert--ok" role="status" data-testid="renter-credit"><span>{credit}</span></p>}
      {/* the licence is on the to-do list above while the steps show */}
      {['cancelled', 'declined', 'expired', 'closed', 'no_show'].includes(b.status) && <LicenceNotice number={b.booking_number} missing={licMissing} when={b.status === 'requested' ? 'request' : b.status === 'offered' ? 'offer' : 'pay'} />}
      {waiting && (
        <section className="pu-panel pu-panel--next" aria-labelledby="pt-chg" data-testid="change-waiting"><h2 className="pu-title" id="pt-chg">{waiting.status === 'proposed' ? 'We suggest a change to your booking' : 'Your change is approved'}</h2>
          <p>{waiting.note ?? 'Review the new details and answer.'}</p>
          <p><Link prefetch={false} className="btn btn--primary" href={bookingPath(b.booking_number, 'change')}>Review and answer</Link></p>
        </section>
      )}
      {openQ.length > 0 && (
        <section className="pu-panel pu-panel--next" id="questions" aria-labelledby="pt-q"><h2 className="pu-title" id="pt-q">A question from our team</h2>
          {/* order: the questions in the order asked */ openQ.map((q) => <div key={q.id} className="stack"><p className="pt-note">{q.question}</p>{q.reply_by && <p className="small muted">Please answer by {stop(when(q.reply_by))}</p>}<InfoReply number={b.booking_number} requestId={q.id} /></div>)}
        </section>
      )}

      <div className="pt-split">
        <div className="pu-stack">
          {walk?.enabled && b.status !== 'closed' && !b.checked_in_at && (
            <PortalCard id="pt-walk" title="Your rental, step by step" testId="walk-card"
              action={<Link prefetch={false} className="btn btn--primary btn--sm" href={bookingPath(b.booking_number, 'walkthrough')} data-testid="walk-open" data-guide="walk-open">{(walk.done ?? 0) > 0 ? 'Continue' : 'Start the walkthrough'}</Link>}>
              <div className="pu-ringrow"><ProgressRing value={walk.done ?? 0} max={walk.total ?? 13} size={64} stroke={7} accent title={`${walk.done} of ${walk.total} steps done`} label={`${walk.done}/${walk.total}`} />
                <span className="pu-ringrow__label"><b>{STAGES.find((x) => x.key === walk.stage)?.title ?? 'Before pickup'}</b>Pickup, the walk-around of the car, the road rules and the return, one step at a time.</span></div>
            </PortalCard>
          )}
          <PortalCard id="pt-act" title="Manage your trip" testId="trip-actions">
            <QuickActions label="Trip actions">
              {here && <QuickAction href={`${bookingPath(b.booking_number)}?ask=here_${here}#messages`} icon="pin" tone="brand" title="I am here" note={here === 'pickup' ? 'Tell us where to find you' : 'Tell us where the car and keys are'} testId="action-here" />}
              {(['requested', 'offered', 'confirmed', 'pending_payment'].includes(b.status) || (b.status === 'on_rent' && b.added_mode === 'in_progress')) && <QuickAction href={bookingPath(b.booking_number, 'verify')} icon="id" title={['requested', 'offered'].includes(b.status) ? 'Your licence' : 'Licence and coverage'} note="Photos, selfie and proof of coverage" />}
              {(b.status === 'on_rent' || b.status === 'confirmed') && <QuickAction href={bookingPath(b.booking_number, 'extend')} icon="extend" title={ext?.status === 'approved' ? 'Pay for the extension' : 'Extend'} note={ext?.status === 'requested' ? `Asked for ${when(ext.new_return_at)}` : 'Ask for more time with the car'} tone={ext?.status === 'approved' ? 'brand' : 'neutral'} testId="action-extend" />}
              {/* 0532: the car is back but the late notices keep coming: one tap stops them while staff check */}
              {/* 0545: the renter's own check-in at pickup, and own checkout (the same form as the late notices' link) */}
              {selfPickupOffered(b.status) && <QuickAction href={bookingPath(b.booking_number, 'pickup')} icon="camera" title={b.status === 'on_rent' ? 'Your pickup photos' : 'Check in yourself'} note={b.status === 'on_rent' ? 'Add your own photos, km and fuel from pickup' : 'Your photos, km and fuel at pickup'} testId="action-self-pickup" />}
              {returnReportable(b.status, b.return_at, new Date(), b.pickup_at, b.handed_over_at) && <QuickAction href={bookingPath(b.booking_number, 'returned')} icon="key" title="Return the car yourself" note="Photos, km and fuel: done in one step" testId="action-returned" />}
              {b.status === 'confirmed' && <QuickAction href={bookingPath(b.booking_number, 'change')} icon="calendar" title="Ask to change dates" note="See the difference first" />}
              <QuickAction href="#messages" icon="chat" title="Message us" note={thread.length ? `${thread.length} ${thread.length === 1 ? 'message' : 'messages'} on this booking` : 'About this booking'} testId="action-message" />
              {phone && <QuickAction href={`tel:${tel}`} icon="phone" title={`Call us ${phone}`} note={s.opening_hours_text ?? 'We answer day and night'} testId="action-call" />}
              {['offered', 'pending_payment', 'confirmed', 'on_rent'].includes(b.status) && <QuickAction href={`${bookingPath(b.booking_number)}?ask=driver#messages`} icon="userPlus" title="Add a driver" note="Tell us who; they sign with their own link" testId="action-add-driver" />}
              {b.status === 'on_rent' && <QuickAction href={roadside ? `tel:${roadside}` : `${bookingPath(b.booking_number)}?ask=problem#messages`} icon="alert" tone="warn" title="Report a problem" note={roadside ? `Roadside help ${s.roadside_phone_display ?? roadside}` : 'A breakdown, damage or anything wrong'} testId="action-problem" />}
              {['on_rent', 'returned', 'closed'].includes(b.status) && <QuickAction href={bookingPath(b.booking_number, 'condition-report')} icon="camera" title="Photo report" note="What was recorded at check-in and check-out" testId="renter-photo-report" />}
              <QuickAction href="#documents" icon="doc" title="Documents" note="Agreements, receipts, statements" testId="action-documents" />
              {['returned', 'closed'].includes(b.status) && b.booking_type !== 'owner' && <QuickAction href={bookingPath(b.booking_number, 'review')} icon="star" title="Review your rental" note="Stars and a few words" testId="review-link" />}
              {b.status === 'confirmed' && <QuickAction href={bookingPath(b.booking_number, 'cancel')} icon="x" title="Cancel booking" note="See what you get back first" />}
              {['closed', 'returned', 'cancelled', 'expired', 'declined', 'no_show'].includes(b.status) && <QuickAction href={b.slug ? `/cars/${b.slug}` : '/cars'} icon="repeat" title="Book again" note="Same car, new dates" testId="book-again" />}
            </QuickActions>
            {['requested', 'pending_payment'].includes(b.status) && <div><PortalWithdraw number={b.booking_number} /></div>}
          </PortalCard>

          {reqNotes && <PortalCard id="pt-request-notes" title="Notes to our team" testId="renter-request-notes">
            <RequestNotes number={b.booking_number} notes={reqNotes} />
          </PortalCard>}

          {tips?.on && <TipPicker number={b.booking_number} options={tips} source="receipt" />}
          {protection && protection.option !== 4 && (
            <PortalCard id="pt-protection" title="Protection" testId="renter-protection">
              <MyProtection number={b.booking_number} x={protection} cards={protectionCards} />
            </PortalCard>
          )}
          {accident && (
            <PortalCard id="pt-accident" title="Accident card" testId="renter-accident"
              action={<Link prefetch={false} className="btn btn--ghost btn--sm" href={bookingPath(b.booking_number, 'accident-card')} data-testid="accident-card-open">Print it</Link>}>
              {/* 1150: the digital incident card (also the printed card's QR code): coverage with proof, contract, drivers */}
              <p><Link prefetch={false} className="btn btn--primary btn--sm" href={incidentHref(b.booking_number)} data-testid="incident-card-open">Open the digital incident card</Link></p>
              {b.status === 'on_rent' && <AccidentReport booking={b.id} number={b.booking_number} phone={phone ?? null} />}
              {/* REQ-1430: folded until the car is out */}
              {b.status === 'on_rent' ? <AccidentSummary d={accident} /> : <Disclosure summary="What to do in an accident" testId="accident-fold"><AccidentSummary d={accident} /></Disclosure>}
            </PortalCard>
          )}
          {report && report.km_in !== null && (
            <PortalCard id="pt-return" title="Your return: km and fuel" testId="return-receipt">
              <p className="small" data-testid="return-receipt-km" data-guide="return-receipt-km">{report.km_driven !== null ? `${report.km_driven.toLocaleString('en-CA')} km driven, ${(report.km_allowance ?? 0).toLocaleString('en-CA')} km included${report.km_over > 0 ? `: ${report.km_over.toLocaleString('en-CA')} km over` : ''}.` : ''}
                {report.fuel_out_pct !== null && report.fuel_in_pct !== null ? ` ${report.electric ? 'Charge' : 'Fuel'}: ${report.fuel_short_pct > 0 ? `${Math.max(1, Math.round(report.fuel_short_pct / 12.5))}/8 lower than at pickup` : 'as at pickup'}.` : ''}</p>
              {readingCharges.length > 0
                ? <dl className="pt-dl pt-dl--money" data-testid="return-receipt-charges" data-guide="return-receipt-charges">{readingCharges.map((c) => <div key={c.key}><dt>{c.label}</dt><dd>{money(c.amount_cents + c.hst_cents, { cents: true })}</dd></div>)}</dl>
                : <p className="small muted">No extra km or fuel charge.</p>}
              <p><Link prefetch={false} className="link small" href={bookingPath(b.booking_number, 'condition-report')}>See what was recorded</Link></p>
            </PortalCard>
          )}
          {addons && (addons.items.length > 0 || addons.can_add) && <PortalAddons number={b.booking_number} data={addons} />}
          <More summary="Trip details: drivers, changes, files" open={b.drivers.some((x) => x.role === 'additional' && !x.accepted_at) || b.change_requests.some((c) => ['proposed', 'approved'].includes(c.status))} testId="trip-details-more">
          {parties?.supply_type === 'partner' && (
            <PortalCard id="pt-parties" title="Who owns this car" testId="renter-parties">
              <dl className="kv">{[...partyLines(parties), ...ruleLines(parties.rules)].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            </PortalCard>
          )}
          {b.drivers.length > 0 && <PortalCard id="pt-drivers" title="Drivers">
            <ul className="pt-list">{/* order: the renter first, then the other drivers */ b.drivers.map((d) => (
              <li key={d.id} className="stack" style={{ gap: 'var(--s-2)' }}>
                <div className="pt-card__head"><b>{d.full_name}</b><span className="small muted">{d.role === 'renter' ? 'Renter' : 'Additional driver'}</span></div>
                <p className="small">{d.identity_verified_on ? 'Verified' : 'Not verified yet'}{d.role === 'additional' ? `. ${d.accepted_at ? 'Accepted the agreement' : `Waiting for ${d.full_name} to accept`}` : ''}</p>
                {(() => { const l = links.find((x) => x.booking_driver_id === d.id && !x.signed_at); return l && !d.accepted_at ? (
                  <DriverLink number={b.booking_number} signerId={l.signer_id} name={d.full_name} url={l.url} expired={l.expired} expiresText={when(l.expires_at)}
                    sentText={l.sent_at ? `Last emailed ${stop(when(l.sent_at))}` : null} />) : null; })()}
              </li>
            ))}</ul>
          </PortalCard>}
          {(b.change_requests.length > 0 || exts.length > 0) && (
            <PortalCard id="pt-changes" title="Changes and extensions">
              {b.change_requests.map((c) => <div key={c.id} className="pt-msg"><p><b>Change:</b> {CHANGE[c.status] ?? c.status.replace(/_/g, ' ')}{c.decline_reason ? `. ${c.decline_reason}` : ''}</p><ChangeRequestActions number={b.booking_number} id={c.id} status={c.status} /></div>)}
              {newestFirst(exts, 'requested_at').map((e) => <div key={e.id} className="pt-msg"><p><b>Extension to {when(e.new_return_at)}:</b> {e.status}{e.total_cents ? `, ${money(e.total_cents, { cents: true })}` : ''}</p>{e.status === 'approved' && <Link prefetch={false} className="btn btn--primary btn--sm" href={bookingPath(b.booking_number, 'extend')}>Pay for the extension</Link>}</div>)}
            </PortalCard>
          )}
          {/* r35a: the less-used things, folded: a secondary contact (1302) and rideshare documents (1303) */}
          {/* REQ-987 (the co-owner edit 17): the emergency contact (the secondary contact of 1302, one form on the booking and the profile) and the files of this trip */}
          {second && <PortalCard id="pt-emergency" title="Emergency contact" testId="trip-secondary-contact">
            <p className="small muted">{second.booking ? `For this trip: ${second.booking.name} (${second.booking.relationship}).` : second.profile ? `From your profile: ${second.profile.name} (${second.profile.relationship}). Change it for this trip below.` : 'Someone we may call if we cannot reach you during the trip.'}</p>
            <SecondaryContactForm initial={second.booking ?? second.profile} booking={b.booking_number} testId="trip-secondary-form" />
          </PortalCard>}
          {b.booking_type !== 'owner' && !['cancelled', 'declined', 'expired'].includes(b.status) && <PortalCard id="pt-files" title="Photos and files" testId="trip-files">
            <p className="small muted">Add your insurance slip or policy, receipts, tickets or tolls, and photos of any damage. Our team sees them on your booking.</p>
            <BookingFilesCard bookingId={b.id} staff={false} />
          </PortalCard>}
          </More>
          {rideshareOpen && <PortalCard id="pt-more" title="More" testId="trip-more">
            <Disclosure summary="More options for this trip" open={false} testId="trip-more-menu">
              <ul className="pt-list">
                <li><Link prefetch={false} className="link" href={bookingPath(b.booking_number, 'rideshare')} data-testid="trip-rideshare-link">Rideshare or delivery documents</Link>
                  <p className="small muted">For Uber, Lyft, DoorDash, Uber Eats, Instacart and others.</p></li>
              </ul>
            </Disclosure>
          </PortalCard>}
          <Messages key={sp.ask ?? 'none'} number={b.booking_number} thread={thread} prefill={sp.ask ? ASK[sp.ask] : undefined} />
          <PortalCard id="documents" title="Documents" testId="booking-documents">
            {b.documents.length ? <DocumentList plain>{newestFirst(newestCopies(b.documents.filter((d) => !d.purged)), 'created_at').map((d) => (
              <DocumentRow key={d.id} badge={BADGE[d.kind] ?? 'PDF'} external title={docTitle(d, KIND)} meta={when(d.created_at, false)} href={`/account/documents/${d.id}`} linkTestId={`doc-${d.kind}`} />
            ))}</DocumentList> : files.length ? null : <p className="muted small">Your agreement, receipts and statements appear here.</p>}
            {files.length > 0 && <DocumentList plain testId="generated-files">{newestFirst(files, 'at').map((f) => (
              <DocumentRow key={`${f.kind}:${f.key}`} external title={f.title} meta={when(f.at, false)} href={`/files/${f.kind}/${f.key}`} linkTestId={`file-${f.kind}`} />
            ))}</DocumentList>}
          </PortalCard>
        </div>
        <aside className="pt-split__aside pu-stack pu-money-first">
          <MoneyCard testId="money-summary"
            paid={<AnimatedNumber value={m.paidCents} format="cents" />}
            none={['requested', 'offered'].includes(b.status) ? 'Not yet' : undefined}
            owing={owingCents > 0 ? <AnimatedNumber value={owingCents} format="cents" /> : null}
            parts={parts}
            pay={firstOwing?.sub && !inHero(firstOwing.sub) ? { href: bookingPath(b.booking_number, firstOwing.sub), label: `${firstOwing.key === 'owe-booking' && !signed ? 'Sign and pay' : 'Pay'} ${money(firstOwing.cents, { cents: true })}` } : null}>
            {b.status === 'requested' && b.insurance_replacement ? <p className="small" data-testid="price-insurer">{WIZ.insPrice}</p> :
            <Disclosure summary={b.status === 'requested' ? 'Estimated price (not final)' : 'Price details'} testId="price-details" open={['offered', 'pending_payment', 'requested'].includes(b.status)}>
              <PriceBreakdown lines={b.lines.filter((l) => l.stage === 'booking' && !laterLines.has(l.id))} hst={b.hst_at_booking_cents} total={b.renter_due_at_booking_cents} totalLabel={plan ? 'Rental total' : b.link_due ? 'Due now' : b.status === 'confirmed' || b.status === 'on_rent' || b.status === 'returned' || b.status === 'closed' ? 'Paid at booking' : 'Due at booking'} insurer={b.insurer_pays_cents || undefined} deposit={dep === undefined ? b.deposit_cents : undefined} depositNote={dep ? depositPriceNote(dep) ?? undefined : undefined} />
            </Disclosure>}
            {receipts.length > 0 && <div className="stack" data-testid="money-receipts"><p className="pu-eyebrow">Receipts</p><DocumentList plain>{newestFirst(receipts, 'at').map((r) => <DocumentRow key={r.key} external accent title={r.title} meta={when(r.at, false)} href={r.href} />)}</DocumentList></div>}
          </MoneyCard>
          {after && b.status !== 'cancelled' && <PlanCard plan={plan} payAll={!cardOff && balanceAll > balanceDue ? { booking: b.id, cents: balanceAll } : null} />}
          {/* REQ-1430: while the price details are open (before booking is paid) their deposit line says it all; after that they fold, so the card shows */}
          {!tripOver && dep && dep.state !== 'waived' && !(dep.state === 'to_come' && ['requested', 'offered', 'pending_payment'].includes(b.status) && !b.insurance_replacement) && <DepositCard v={dep} number={b.booking_number} />}
        </aside>
      </div>
    </>
  );
}
