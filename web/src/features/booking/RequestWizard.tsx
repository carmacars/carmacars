'use client';
import { KIOSK } from '@/features/kiosk/kiosk-copy';
import { WorkSteps } from '@/portable/motion/react';
import { ReferrerPicker } from './ReferrerPicker';
import { AppleRelayNote } from '@/features/forms/AppleRelayNote';
import { InfoTip } from '@/components/InfoTip';
import { scrollOption } from '@/lib/nav/same-page';
import { AffiliateNote } from '@/features/coverage/AffiliateNote';
import { coverAmountLines } from '@/features/coverage/cards';
import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar } from '@/features/calendar/Calendar';
import { TimeSelect } from '@/features/calendar/TimeSelect';
import { clash, timeProblem } from '@/features/calendar/availability';
import { useBlocks } from '@/features/car/CarBooking';
import { AddressInput } from '@/features/forms/AddressInput';
import { FAKE_TOKEN, Turnstile, freshTurnstileToken } from '@/features/forms/Turnstile';
import { publicEnv } from '@/lib/public-env';
import { browserRpc } from '@/lib/browser-rpc';
import { toWizardCar, type BookingCarRow, type WizardCarShape } from './wizard-car';
import { SampleMatch } from './SampleMatch';
import { FreeInstead } from './FreeInstead';
import { useNow } from '@/lib/use-toronto-now';
import { fromCentsOf, TYPE, TYPE_CODE, typeLine, typeProblem, type TypePrice } from './category';
import { useTypePick } from './useTypePick';
import { addDays, clock, longDate, MONTHS, torontoMinutesNow, torontoToday, validIso, validTime } from '@/lib/dates';
import { money } from '@/lib/format';
import { photoSrc } from '@/lib/photo';
import { BookChoice, setInstantHint, type BookHow } from '@/features/booking/BookChoice';
import { coverageCardCheck, coverageCards, loadRequestDraft, requestAccount, saveRequestDraft, submitBookingRequest, type CoverageCardCheck } from '@/server/actions/booking';
import { CARD_ACK, OPCF_ACK } from '@/features/protection/model';
import { checkoutCoverQuote } from '@/server/actions/cover-quote';
import { formatPhone } from '@/features/auth/phone';
import { ChannelChoice } from '@/features/portal/NotifyChannel';
import { CHANNEL_LABEL, type Channel } from '@/features/phone/alerts';
import { AddonPicker, useAddonOptions } from '@/features/addons/AddonPicker';
import { addonsFromQuery, cleanName, fullName, noOwnerPlace, PLAN_AGE, planAges, quoteOptions, unpricedLabel } from './request-options';
import { useBookingGame } from '@/features/games/BookingGame';
import { RequestNotice } from './RequestNotice';
import { Estimate, useQuote, type LabelTokens } from './Estimate';
import { StuckHelp } from './StuckHelp';
import { CaptureNote, SavedAsYouType, useCapture } from '@/features/capture/useCapture';
import { gateOn, type GateRules } from '@/features/phone-gate/rules';
import { gatePhone, usePhoneGate } from '@/features/phone-gate/usePhoneGate';
import { addDriver, removeLastDriver, stepperHint } from './drivers-stepper';
import { addressWords, driverRow, driversToOffer, fillFromProfile, licenceWords, profileFlags, type RenterProfile } from './profile-fill';
import { bookingTypeFor } from './nonref';
import { HEARD_ABOUT, ageOn, checkRequest, dobIso, emptyRequest, migrateExtras, nonRefAllowed, stepOfKey, type RequestData, type RequestRules } from './schema';

// Request to book: five steps (0066: add-ons have their own), autosaved to form_drafts (and this device) and resumable, one schema
// checked here and again on the server, Turnstile, and one call to submit_booking_request with an
// idempotency key. No card and no payment at this step.
/** The car of the form (0102: public.booking_car, see wizard-car.ts). */
export type WizardCar = WizardCarShape;
/** One line of the car list (0102: public.booking_cars): "2021 Volkswagen Jetta SEL, black, from $60 a day". */
export interface CarOption { slug: string; vehicleId: string; label: string; from: number; yearConfirmed: boolean; isSample: boolean; instantOk?: boolean }
export interface WizardProps {
  /** the time the page was made (ms): the clock of the first render, the same on the server and in the browser */
  now: number;
  options: CarOption[]; /** REQ-1515 */ types?: TypePrice[]; initialCar: WizardCar | null; initialSlug: string | null; rules: RequestRules; airports: { code: string; name: string; surcharge_cents: number | null }[];
  tokens: LabelTokens & Record<'notice' | 'turnaround' | 'offerHours' | 'hst' | 'minAge' | 'licence' | 'addDrvPct' | 'cEarly' | 'c2' | 'nonRef' | 'winter' | 'winterCap' | 'baby' | 'babyCap' | 'maxDays' | 'brand', string>;
  agreeLine: string; ourAddress: string | null;
  /** REQ-711: the business phone for the call-us note on the pricing steps (null when none is set) */
  phone?: { tel: string; display: string } | null;
  /** the RentalCoverage suggestion's name when an Admin has turned it on, else null */
  affiliate?: string | null;
  /** 0280: the phone number box (site_facts().phone_gate) */
  gate?: GateRules | null;
  /** REQ-1306: the form on the customer tablet (features/kiosk/KioskFlow.tsx) */
  kiosk?: KioskForm;
}
/** What the customer tablet changes: one customer's own visitor id, the dates chosen with the car (as a query), and what
 *  happens instead of leaving the page. What they typed stays in this tab only (sessionStorage), never in localStorage. */
export interface KioskForm { vid: string; query: string; onSent: (r: { number: string; first: string }) => void; onWaiting: (on: boolean) => void; onAgain: () => void }

const KEY = 'cc.request.v2';
import { STEPS, WIZ } from './wizard-copy';
import { PlanCovers } from '@/features/protection/PlanCovers';
import { INSURANCE_COMPANIES } from '@/features/insurers/companies';
const LAST = STEPS.length;
type Store = { data: RequestData; step: number; token: string | null; draftId: string | null; key: string; at: number; how?: BookHow; /** REQ-1306: pressed Send with no connection: goes again by itself */ wait?: boolean };
// REQ-1306: on the customer tablet in this tab only (sessionStorage)
const readStore = (inTab: boolean): Store | null => { try { return JSON.parse((inTab ? sessionStorage : localStorage).getItem(KEY) ?? 'null') as Store | null; } catch { return null; } };
const writeStore = (inTab: boolean, s: Omit<Store, 'at'>) => { try { (inTab ? sessionStorage : localStorage).setItem(KEY, JSON.stringify({ ...s, at: Date.now() })); } catch { /* private mode */ } };
const NO_BLOCKS: ReturnType<typeof useBlocks>['blocks'] = [];
const newKey = () => `web-${crypto.randomUUID()}`;

export function RequestWizard(p: WizardProps) {
  const router = useRouter();
  const kiosk = p.kiosk ?? null;
  const inTab = !!kiosk;
  /** the browser's own autofill never offers one customer's details to the next */
  const fillIn = (name: string) => (kiosk ? 'off' : name);
  // REQ-1514: the page is kept for an hour or more, so the first render uses the clock the page was made with (p.now), and the
  // browser's own takes over at once. Read here, the first visitor of a month got December from the page and January from the browser.
  const now = new Date(useNow(p.now, 60_000)), today = torontoToday(now);
  const [d, setD] = useState<RequestData>(() => ({ ...emptyRequest(), car: p.initialSlug ?? '' }));
  const [step, setStep] = useState(1);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [restored, setRestored] = useState(false);
  const [saved, setSaved] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState('');
  // REQ-1306: on the tablet a request pressed with no connection waits and goes by itself, with the same key (never twice)
  const [waiting, setWaiting] = useState(false);
  const busy = useRef(false);
  // a save that answers after the tablet moved on to the next customer writes nothing back
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  const keep = useCallback((s: Omit<Store, 'at'>) => { if (!inTab || !gone.current) writeStore(inTab, s); }, [inTab]);
  const meta = useRef<{ token: string | null; draftId: string | null; key: string }>({ token: null, draftId: null, key: '' });
  const ready = useRef(false);
  // r38: the person typed before the draft lookup answered: the autosave runs once the form is ready (it skipped those changes)
  const [readyTick, setReadyTick] = useState(0);
  // the person has typed or moved on: a draft that arrives later (another device, a slow lookup) never takes the form back
  const touched = useRef(false);
  const [moved, setMoved] = useState(false);
  useEffect(() => { if (moved) touched.current = true; }, [moved]);
  const form = useRef<HTMLFormElement>(null);
  // contact capture (0090): the name, email and phone are saved as each becomes valid, with this draft
  const cap = useCapture('booking_request', () => ({ ref: meta.current.draftId, draftToken: meta.current.token }), kiosk?.vid);
  const { relink } = cap;
  // 0280: the number given in the phone number box fills the form; with the box on before a request (off by default) it
  // is asked before the first step's Continue, and the form shows that number instead of asking it again
  const { ask: askGate, dialog: gateDialog } = usePhoneGate(kiosk ? null : p.gate);
  const gateRequest = !kiosk && gateOn(p.gate, 'request');
  const [gatePh, setGatePh] = useState<string | null>(null);
  const [editPhone, setEditPhone] = useState(false);
  const [focusDriver, setFocusDriver] = useState(-1);
  useEffect(() => {
    const g = kiosk ? null : gatePhone();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (g) setGatePh(g);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!gatePh || !ready.current) return;
    setD((x) => (x.phone ? x : { ...x, phone: formatPhone(gatePh) }));
  }, [gatePh, step]);
  const fromGate = () => { const g = gatePhone(); if (g) { setGatePh(g); setD((x) => ({ ...x, phone: formatPhone(g) })); } };
  // signed in (0091): the account's verified phone and email fill the form; an account made by phone may leave the email
  // r45 (2860): and everything the profile holds (name, date of birth, licence class, channel); only empty fields are filled,
  // so a draft or what the person typed wins; the drivers on file are offered with one tap; what is out of date is flagged
  const [account, setAccount] = useState<{ signedIn: boolean; email: string | null; phone: string | null; discounts?: Array<{ code: string; what: string; days_left: number | null }>; canBookNow?: boolean; cardsOn?: boolean; profile?: RenterProfile | null } | null>(null);
  // r50 (3900): Book instantly or Request to book (the default); the car page's choice comes as ?how=instant
  const [how, setHow] = useState<BookHow>(() => { try { return new URLSearchParams(window.location.search).get('how') === 'instant' ? 'instant' : 'request'; } catch { return 'request'; } });
  const [fromProfile, setFromProfile] = useState<string[]>([]);
  useEffect(() => {
    if (kiosk) return;
    requestAccount().then((r) => { if (r.ok) { setAccount(r.data); if (r.data.signedIn) setInstantHint(r.data.canBookNow); } }).catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!account?.signedIn || !ready.current) return;
    const prof = account.profile ?? null;
    setD((x) => {
      const base = { ...x, phone: x.phone || ((account.phone ?? prof?.mobile) ? formatPhone((account.phone ?? prof?.mobile) as string) : ''), email: x.email || (account.email ?? '') };
      if (!prof) return base;
      const f = fillFromProfile(base, prof, p.rules);
      if (f.filled.length) setFromProfile((was) => [...new Set([...was, ...f.filled])]);
      return f.data;
    });
  }, [account, step, p.rules, readyTick]);
  const profile = account?.signedIn ? account.profile ?? null : null;
  const profileNotes = profile ? profileFlags(profile, { todayIso: today, returnIso: d.to || null }) : [];
  const onFile = profile ? driversToOffer(d, profile) : [];
  const emailOptional = !!account?.signedIn && !account.email;
  // 0096: the channel shown chosen until the person picks one (a verified phone: Both, or Text with no email)
  const defChannel: Channel = account?.signedIn && account.phone ? (account.email ? 'both' : 'text') : 'email';
  const channel: Channel = d.notifyChannel || defChannel;
  const channelHint = channel === 'email' ? undefined : account?.signedIn && account.phone
    ? `We text ${formatPhone(account.phone)}. Signed documents and receipts are still emailed.`
    : 'Texts go to a mobile number you verify: sign in with your phone number after you send this. Until then we email you.';

  // start: the link's car and dates win over a saved draft for a different car or dates
  useEffect(() => {
    const sp = new URLSearchParams(kiosk ? kiosk.query : window.location.search), day = torontoToday();
    const s = readStore(inTab);
    const linkCar = p.initialSlug; const linkFrom = sp.get('from');
    // REQ-1515: /book?type=economy_sedan: the car is picked for the type
    const linkType = !linkCar && TYPE_CODE.test(sp.get('type') ?? '') && p.types?.some((t) => t.code === sp.get('type')) ? sp.get('type')! : '';
    const fresh = (linkCar && s && s.data.car !== linkCar) || (linkType && s && s.data.category !== linkType) || (validIso(linkFrom) && s && linkFrom !== s.data.from);
    meta.current = { token: s?.token ?? null, draftId: s?.draftId ?? null, key: s?.key || newKey() };
    // Book instantly or Request: the page's ?how= wins, else what was chosen before the refresh
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (s?.how && !sp.get('how')) setHow(s.how);
    const fromLink: Partial<RequestData> = {};
    if (linkCar) { fromLink.car = linkCar; fromLink.category = ''; }
    if (linkType) { fromLink.category = linkType; fromLink.car = ''; }
    if (validIso(linkFrom) && linkFrom >= day && validIso(sp.get('to')) && sp.get('to')! >= linkFrom) { fromLink.from = linkFrom; fromLink.to = sp.get('to')!; }
    if (validTime(sp.get('tf'))) fromLink.tf = sp.get('tf')!;
    if (validTime(sp.get('tt'))) fromLink.tt = sp.get('tt')!;
    if (sp.get('deliver')) fromLink.pickupAt = sp.get('deliver') === 'airport' ? 'airport' : 'delivery';
    if (sp.get('collect')) fromLink.returnAt = sp.get('collect') === 'airport' ? 'airport' : 'delivery';
    if (sp.get('addons')) fromLink.addons = addonsFromQuery(sp.get('addons'));
    // REQ-1171: ?cover=5 (the chat's "Ask for a replacement car") starts as an insurance replacement
    if (sp.get('cover') === '5') fromLink.coverage = '5';
    // a promo code from the link (?promo=), or the code a discount game gave on this device (0066)
    const linkPromo = sp.get('promo');
    if (linkPromo && /^[A-Za-z0-9-]{3,40}$/.test(linkPromo)) fromLink.promo = linkPromo.toUpperCase();
    else if (!kiosk) { try { const g = JSON.parse(localStorage.getItem('cc_game') ?? 'null') as { code?: string } | null; if (g?.code && /^[A-Z0-9-]{3,40}$/.test(g.code)) fromLink.promo = g.code; } catch { /* private mode */ } }
    const apply = (base: RequestData, st: number, was: boolean) => {
      const next = migrateExtras({ ...base, ...fromLink });
      if (next.from && next.from < day) { next.from = ''; next.to = ''; }
      setD(next); setStep(fresh ? 1 : Math.min(Math.max(st, 1), LAST)); setRestored(was && !fresh); ready.current = true; setReadyTick((n) => n + 1);
    };
    // a link to another car or other dates starts at step 1 with everything typed kept (the extras belong to the car)
    if (s) { apply({ ...emptyRequest(), ...s.data, ...(linkCar && s.data.car !== linkCar ? { addons: [] } : {}) }, s.step, !kiosk); if (kiosk && s.wait) setWaiting(true); }
    else if (kiosk) apply({ ...emptyRequest(), car: p.initialSlug ?? '' }, 1, false);
    else {
      // 0102: the link's car and dates show at once (the price starts loading) while a draft from another device is looked up
      setD((x) => { const next = migrateExtras({ ...x, ...fromLink }); if (next.from && next.from < day) { next.from = ''; next.to = ''; } return next; });
      // another device: a signed-in person's draft, or the token kept here
      loadRequestDraft(meta.current.token).then((r) => {
        if (touched.current) { if (r.ok && r.data) meta.current.draftId = r.data.draftId; ready.current = true; setReadyTick((n) => n + 1); return; }
        if (r.ok && r.data) { meta.current.draftId = r.data.draftId; apply({ ...emptyRequest(), ...r.data.data }, r.data.step, true); }
        else apply({ ...emptyRequest(), car: p.initialSlug ?? '' }, 1, false);
      }).catch(() => { if (touched.current) { ready.current = true; setReadyTick((n) => n + 1); } else apply(emptyRequest(), 1, false); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // autosave: this device at once, the server after a pause
  useEffect(() => {
    if (!ready.current) return;
    keep({ data: d, step, ...meta.current, how });
    const t = setTimeout(() => {
      // on the tablet a request on its way is not saved again: the late save would be a new, unfinished one on In person
      if (inTab && busy.current) return;
      saveRequestDraft({ data: d, step, token: meta.current.token }).then((r) => {
        if (r.ok) { meta.current.token = r.data.token; meta.current.draftId = r.data.draftId; keep({ data: d, step, ...meta.current, how }); setSaved(true); relink(); }
      }).catch(() => setSaved(true));
    }, 800);
    return () => clearTimeout(t);
  }, [d, step, relink, readyTick, how, keep, inTab]);

  // 0102: the car's details come with the page for the car it opens on, and are read when another car is chosen
  const [cars, setCars] = useState<Record<string, WizardCar>>(() => (p.initialCar ? { [p.initialCar.slug]: p.initialCar } : {}));
  const car = cars[d.car] ?? null;
  const option = p.options.find((c) => c.slug === d.car) ?? null;
  useEffect(() => {
    if (!d.car || cars[d.car] || !(d.category || p.options.some((c) => c.slug === d.car))) return;
    let live = true; const slug = d.car;
    browserRpc<BookingCarRow | null>('booking_car', { p_slug: slug }).then((r) => {
      if (!live || !r) return;
      const c = toWizardCar(r);
      setCars((m) => ({ ...m, [slug]: c }));
      if (!c.ownerLocation) setD((x) => (x.car === slug ? noOwnerPlace(x) : x));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [d.car, d.category, cars, p.options]);
  const { blocks: carBlocks } = useBlocks(car?.vehicleId ?? null);
  // REQ-1515: with a type every day is open: the car is picked for the dates
  const type = (d.category && p.types?.find((t) => t.code === d.category)) || null;
  const blocks = type ? NO_BLOCKS : carBlocks;
  const fromCents = fromCentsOf(type, car ?? option);
  // 2541: the card checker (our list and its rules) for credit card coverage
  const [cardList, setCardList] = useState<Array<{ id: string; label: string }> | null>(null);
  const [checked, setChecked] = useState<{ key: string; r: CoverageCardCheck | null } | null>(null);
  const cardKey = d.coverage === '2' && d.coverageCard && d.car && d.from && d.to ? `${d.coverageCard}|${d.car}|${d.from}|${d.to}` : '';
  const cardCheck = checked && checked.key === cardKey ? checked.r : null;
  useEffect(() => { if (d.coverage === '2' && cardList === null) void coverageCards().then(setCardList).catch(() => setCardList([])); }, [d.coverage, cardList]);
  useEffect(() => {
    if (!cardKey) return;
    let live = true;
    void coverageCardCheck({ car: d.car, from: d.from, to: d.to, card: d.coverageCard, ack: true }).then((r) => { if (live) setChecked({ key: cardKey, r }); });
    return () => { live = false; };
  }, [cardKey, d.car, d.from, d.to, d.coverageCard]);
  const set = <K extends keyof RequestData>(k: K, v: RequestData[K]) => { setMoved(true); setD((x) => ({ ...x, [k]: v })); setErrors((e) => { const n = { ...e }; delete n[k as string]; if (k === 'from' || k === 'to') delete n.dates; if (String(k).startsWith('dob')) delete n.dob; return n; }); };

  // every way to change the car: a car without its owner's location moves that choice to ours
  const pickCar = (slug: string) => { setMoved(true); setD((x) => (cars[slug] && !cars[slug]!.ownerLocation ? noOwnerPlace({ ...x, car: slug, category: '' }) : { ...x, car: slug, category: '' })); setErrors((er) => { const n = { ...er }; delete n.car; return n; }); };

  const age = ageOn(d.dobY, d.dobM, d.dobD, d.from || today);
  const planOk = planAges(d, d.from || today);
  // the non-refundable discount needs the pickup far enough ahead (0241): an earlier choice counts as standard until it is
  const nonRefOk = nonRefAllowed(d.from, today, p.rules.nonRefMinDays);
  // REQ-1442: an insurance replacement shows no price and takes no discount
  const noPrice = d.coverage === '5';
  const bookingType = bookingTypeFor(d.coverage, d.bookingType, d.from, today, p.rules.nonRefMinDays);
  const far = (k: string) => k === 'delivery' || k === 'airport';
  // 1202: the Protection Plan's price from a RentalCover quote for this renter and these dates, once their details are in
  const [coverAsked, setCoverAsked] = useState<{ key: string; id: string | null }>({ key: '', id: null });
  const coverKey = car && d.coverage === '3' && planOk && car.planOffered !== false && d.from && d.to && d.first.trim() && d.last.trim() && d.email.includes('@') && d.dobY.length === 4 && d.dobM && d.dobD
    ? JSON.stringify([car.vehicleId, d.from, d.to, d.tf, d.tt, d.first.trim(), d.last.trim(), d.email.trim(), d.dobY, d.dobM, d.dobD]) : '';
  useEffect(() => {
    if (!coverKey || !car) return;
    let live = true;
    const key = coverKey;
    const t = setTimeout(() => {
      checkoutCoverQuote({ vehicleId: car.vehicleId, from: d.from, to: d.to, tf: d.tf, tt: d.tt, first: d.first, last: d.last, email: d.email, dobY: d.dobY, dobM: d.dobM, dobD: d.dobD })
        .then((id) => { if (live) setCoverAsked({ key, id }); }).catch(() => { if (live) setCoverAsked({ key, id: null }); });
    }, 600);
    return () => { live = false; clearTimeout(t); };
  }, [coverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const coverQuote = coverKey && coverAsked.key === coverKey ? coverAsked.id : null;
  const options = quoteOptions(d, { todayIso: today, bookingType, coverQuote });
  const haveDates = !!(car && d.from && d.to);
  // REQ-1515: our pick for the type; a car at its owner's place is never promised, because the car can change
  const [pickTry, setPickTry] = useState(0);
  const { pick, finding, failed: noPick } = useTypePick({ category: type ? d.category : '', from: d.from, to: d.to, tf: d.tf, tt: d.tt, options }, pickTry);
  const typeIssue = !type ? '' : noPick ? TYPE.failed : typeProblem(pick);
  useEffect(() => {
    if (!pick) return;
    const slug = pick.state === 'free' ? pick.slug ?? '' : '';
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setD((x) => (x.category !== pick.code || (x.car === slug && x.pickupAt !== 'owner' && x.returnAt !== 'owner') ? x : noOwnerPlace({ ...x, car: slug })));
    setErrors((e) => { if (!e.car) return e; const n = { ...e }; delete n.car; return n; });
  }, [pick]);
  const pickType = (code: string) => { setMoved(true); setD((x) => noOwnerPlace({ ...x, category: code, car: '' })); setErrors((er) => { const n = { ...er }; delete n.car; return n; }); };
  const { options: addonOptions } = useAddonOptions(car?.vehicleId ?? null, haveDates ? d.from : undefined, haveDates ? d.to : undefined, d.tf, d.tt);
  const { q, error: qErr, loading } = useQuote(haveDates ? { vehicleId: car!.vehicleId, from: d.from, to: d.to, tf: d.tf, tt: d.tt, options } : null);
  // discount games (0081): the offer on the add-ons and review steps; a won code goes in the promo code box
  const promoText = !d.promo ? '' : !q ? 'The price beside the form is being updated.' : q.promo?.applied
    ? `Code ${q.promo.code} applied: ${money(-(q.lines.find((l) => l.charge_type === 'promo_discount')?.amount_cents ?? 0), { cents: true })} off the rental charge.`
    : q.promo?.problem ? (/expired|no longer active|used up|already been used/.test(q.promo.problem) ? `${q.promo.problem}. You can still send your request without it.` : `${q.promo.problem}. The code stays yours until it expires.`) : '';
  const game = useBookingGame({ off: !!kiosk || noPrice, step, steps: [4, 5], first: d.first, email: d.email, phone: d.phone, promoApplied: !!(d.promo && q?.promo?.applied), applied: promoText,
    onCode: (code) => set('promo', code) });
  const problem = haveDates ? timeProblem({ name: car!.name, from: d.from, tf: d.tf, to: d.to, tt: d.tt, blocks, todayIso: today, nowMinutes: torontoMinutesNow(now), noticeMinutes: p.rules.noticeMinutes, noticeText: p.tokens.notice, turnaroundText: p.tokens.turnaround }) : '';

  function validate(n: number): boolean {
    const all = checkRequest(d, p.rules, { todayIso: torontoToday(), nowMinutes: torontoMinutesNow(), knownCar: !!car || !!option, emailOptional, insuranceIncluded: !!car?.insuranceIncluded });
    if (n === 1 && problem && !all.dates) all.dates = problem;
    // a driver's age or the delivery can change the pick on a later step: the reason is said at the car
    if (type && n > 1 && typeIssue) { setErrors({ car: typeIssue }); show(1); return false; }
    if (type && (finding || typeIssue)) all.car = typeIssue || TYPE.finding;
    // 2670: a card that does not cover this car is said at its step, not after Send (the database refuses it)
    if (!car?.insuranceIncluded && d.coverage === '2' && cardCheck && cardCheck.result !== 'covered' && !all.coverageCard) all.coverageCard = 'This card does not cover this car. Pick another card from the list, or choose OPCF 27 or the Protection Plan.';
    const mine = Object.fromEntries(Object.entries(all).filter(([k]) => stepOfKey(k) === n));
    setErrors(mine);
    if (Object.keys(mine).length) {
      requestAnimationFrame(() => {
        const el = form.current?.querySelector<HTMLElement>('.has-error input, .has-error select, .has-error textarea, .has-error button');
        el?.focus(); el?.closest('.field')?.scrollIntoView({ block: 'center' });
      });
      return false;
    }
    return true;
  }
  function show(n: number) {
    // the step that appears comes in from the side it is on (src/styles/motion.css)
    form.current?.setAttribute('data-dir', n < step ? 'back' : 'next');
    setMoved(true);
    setStep(n);
    requestAnimationFrame(() => {
      const h = form.current?.querySelector<HTMLElement>(`[data-step="${n}"] h2`); h?.focus({ preventScroll: true });
      form.current?.closest('.req')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }
  // r40 (2430), r50 (3900): Request to book leaves a request for everyone; Book instantly (offered to a renter who may book
  // at once) pays the website price
  // REQ-1171: an insurance replacement is never booked at the website price
  // REQ-1420: never for a car booked by request (an example car, a partner's, or one we do not have yet)
  const carOk = !car?.isSample && option?.instantOk !== false;
  const instant = how === 'instant' && !!account?.canBookNow && carOk && d.coverage !== '5';
  async function send(e: React.FormEvent) {
    e.preventDefault();
    // two taps in the same moment are one send
    if (busy.current) return;
    busy.current = true;
    try { await sendNow(); } finally { busy.current = false; }
  }
  async function sendNow() {
    setFailure('');
    const now = instant;
    for (let n = 1; n <= LAST; n++) if (!validate(n)) { setWaiting(false); if (n !== step) show(n); setTimeout(() => validate(n), 0); return; }
    setSending(true);
    // a fresh security-check token just before sending (single use, 5 minutes: a long form or a second try outlives one)
    const token = form.current ? await freshTurnstileToken(form.current) : (publicEnv.turnstileMode !== 'cloudflare' ? FAKE_TOKEN : null);
    if (!token && kiosk && !navigator.onLine) { setSending(false); wait(); return; }
    if (!token && kiosk) setWaiting(false);
    if (!token) { setSending(false); setFailure('Our security check did not load in this browser (a content blocker or a privacy setting such as iCloud Private Relay can block it). Turn it off for carmacars.ca or try another browser; your request is kept.'); return; }
    // a request sent before the autosave's pause still closes its draft: the draft is saved first when it has no id yet
    if (!meta.current.draftId) {
      const sv = await saveRequestDraft({ data: d, step, token: meta.current.token }).catch(() => null);
      if (sv?.ok) { meta.current.token = sv.data.token; meta.current.draftId = sv.data.draftId; }
    }
    let r = await submitBookingRequest({ data: { ...d, bookingType }, requestKey: meta.current.key, token, draftId: meta.current.draftId, bookNow: now, vid: kiosk?.vid }).catch(() => null);
    if (r && !r.ok && r.code === 'turnstile' && form.current) {
      const again = await freshTurnstileToken(form.current);
      if (again) r = await submitBookingRequest({ data: { ...d, bookingType }, requestKey: meta.current.key, token: again, draftId: meta.current.draftId, bookNow: now, vid: kiosk?.vid }).catch(() => null);
    }
    setSending(false);
    if (!r || !r.ok) {
      if (type) setPickTry((n) => n + 1);   // REQ-1515: the car picked may be the one just taken
      // 2670: nothing typed is lost: the draft is saved at once (this device already has it), whatever the reason
      keep({ data: d, step, ...meta.current, how });
      void saveRequestDraft({ data: d, step, token: meta.current.token }).then((sv) => { if (sv.ok) { meta.current.token = sv.data.token; meta.current.draftId = sv.data.draftId; keep({ data: d, step, ...meta.current, how }); } }).catch(() => undefined);
    }
    if (!r && kiosk) { wait(); return; }
    setWaiting(false);
    if (!r) { setFailure(WIZ.offline); return; }
    if (!r.ok) {
      // the reason beside its field, on the step that has it
      if (r.fieldErrors && Object.keys(r.fieldErrors).length) {
        const first = Math.min(...Object.keys(r.fieldErrors).map(stepOfKey)); setErrors(Object.fromEntries(Object.entries(r.fieldErrors).filter(([k]) => stepOfKey(k) === first))); show(first);
        requestAnimationFrame(() => { const el = form.current?.querySelector<HTMLElement>('.has-error input, .has-error select, .has-error textarea, .has-error button'); el?.focus({ preventScroll: true }); });
      }
      setFailure(r.message); return;
    }
    if (kiosk) { kiosk.onSent({ number: r.data.bookingNumber, first: d.first.trim() }); return; }
    try {
      sessionStorage.setItem('cc.lastRequest', JSON.stringify({ number: r.data.bookingNumber, car: car ? [car.year, car.name].filter(Boolean).join(' ') : '', from: d.from, to: d.to, tf: d.tf, tt: d.tt, deliver: far(d.pickupAt), total: d.coverage === '5' ? null : q?.total_cents ?? r.data.totalCents, deposit: d.coverage === '5' ? null : q?.deposit_cents ?? r.data.depositCents, days: q?.billable_days ?? null, email: d.email, first: d.first, coverage: d.coverage }));
      localStorage.removeItem(KEY);
    } catch { /* ignore */ }
    // r35a (1304): booked at once (a verified repeat renter): straight to Sign and pay
    const next = r.data.instant ? `/account/bookings/${encodeURIComponent(r.data.bookingNumber)}/checkout?instant=1` : `/book/sent/${encodeURIComponent(r.data.bookingNumber)}${now ? '?instant=no' : ''}`;
    router.push(next, scrollOption(next));
  }

  function wait() {
    setWaiting(true);
    keep({ data: d, step, ...meta.current, how, wait: true });
  }
  // the connection is asked again every 8 seconds and as soon as the device says it is back
  const again = useRef<() => void>(() => undefined);
  useEffect(() => { again.current = () => form.current?.requestSubmit(); });
  const onWaiting = kiosk?.onWaiting;
  useEffect(() => { onWaiting?.(waiting || sending); }, [onWaiting, waiting, sending]);
  useEffect(() => {
    if (!kiosk) return;
    if (!waiting) return;
    const go = () => {
      // a release while the request waited: the old page can no longer send it, so load the new one (the answers are kept)
      void fetch('/api/build', { cache: 'no-store' }).then((r) => r.json()).then((j: { build?: string }) => {
        if (j.build && process.env.NEXT_PUBLIC_BUILD && j.build !== process.env.NEXT_PUBLIC_BUILD) window.location.reload();
        else again.current();
      }).catch(() => again.current());
    };
    const t = setInterval(go, 8000);
    window.addEventListener('online', go);
    return () => { clearInterval(t); window.removeEventListener('online', go); };
  }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  const err = (k: string) => errors[k];
  const carName = car ? [car.year, car.name].filter(Boolean).join(' ') : '';
  const fieldCls = (k: string, extra = '') => `field${err(k) ? ' has-error' : ''}${extra ? ' ' + extra : ''}`;
  const aria = (k: string, id: string, hint = false) => ({ 'aria-invalid': err(k) ? true : undefined, 'aria-describedby': [hint ? `${id}-hint` : '', err(k) ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined });
  const errEl = (k: string, id: string) => <p className="error" role="alert" id={`${id}-err`}>{err(k) ?? ''}</p>;
  const fee = car ? money(car.delivery) : '';
  const airportName = (code: string) => p.airports.find((a) => a.code === code)?.name ?? '';
  const placeText = (k: string, addr: string, ap: string, verb: string) => (k === 'delivery' ? `${verb} ${addr || WIZ.place.yourAddress}` : k === 'airport' ? WIZ.place.at(airportName(ap)) : k === 'owner' ? WIZ.place.owner : WIZ.place.ours);
  const covText = WIZ.cov(p.tokens.brand);

  const renderPlace = (kind: 'pickup' | 'return') => {
    const k = kind === 'pickup' ? 'pickupAt' : 'returnAt';
    const val = d[k];
    const opt = (v: typeof val, title: React.ReactNode, body: React.ReactNode, hidden = false) => hidden ? null : (
      <label className="option"><input type="radio" name={k} value={v} checked={val === v} onChange={() => set(k, v)} /><span className="option__title">{title}</span><span className="option__body">{body}</span></label>
    );
    const addrKey = kind === 'pickup' ? 'pickupAddress' : 'returnAddress'; const apKey = kind === 'pickup' ? 'pickupAirport' : 'returnAirport';
    const id = kind === 'pickup' ? 'rq-addr1' : 'rq-addr2'; const apId = kind === 'pickup' ? 'rq-airport1' : 'rq-airport2';
    return (
      <fieldset className={`stack${err(k) ? ' has-error' : ''}`}><legend className="label">{kind === 'pickup' ? WIZ.whereGet : WIZ.whereReturn}</legend>
        {opt('ours', <>{WIZ.ours}{!noPrice && <> <span className="muted">{WIZ.noCharge}</span></>}</>, p.ourAddress ?? WIZ.oursBody)}
        {opt('owner', <>{WIZ.owner}{!noPrice && <> <span className="muted">{WIZ.noCharge}</span></>}</>, WIZ.ownerBody, !!type || !car?.ownerLocation)}
        {opt('delivery', <>{kind === 'pickup' ? WIZ.deliverTo : WIZ.pickFrom}{!noPrice && <> <span className="muted num">{WIZ.plusDistance(fee || WIZ.carFee)}</span></>}</>, kind === 'pickup' ? WIZ.deliverBody : WIZ.pickFromBody)}
        {val === 'delivery' && (
          <div className={fieldCls(addrKey)}>
            <label className="label" htmlFor={id}>{kind === 'pickup' ? WIZ.deliveryAddress : WIZ.pickupAddress}{kind === 'return' && d.pickupAt === 'delivery' && <> <span className="opt">{WIZ.optional}</span></>}</label>
            <AddressInput id={id} name={addrKey} value={d[addrKey]} onChange={(v) => set(addrKey, v)} invalid={!!err(addrKey)} describedBy={aria(addrKey, id, true)['aria-describedby']} />
            <p className="hint" id={`${id}-hint`}>{kind === 'return' && d.pickupAt === 'delivery' ? WIZ.sameAddress : WIZ.typeAddress}</p>
            {errEl(addrKey, id)}
          </div>
        )}
        {opt('airport', <>{WIZ.airport}{!noPrice && <> <span className="muted num">{WIZ.plusDistance(fee || WIZ.carFee)}</span></>}</>, (noPrice ? WIZ.airportBodyNoPrice : WIZ.airportBody)(p.airports.map((a) => a.name).join(' and ')))}
        <p className="error" role="alert" data-testid={`rq-${k}-err`}>{err(k) ?? ''}</p>
        {val === 'airport' && (
          <div className={fieldCls(apKey)}>
            <label className="label" htmlFor={apId}>{WIZ.airportLabel}</label>
            <select className="select" id={apId} value={d[apKey]} onChange={(e) => set(apKey, e.target.value)} {...aria(apKey, apId)}>
              <option value="">{WIZ.chooseAirport}</option>{p.airports.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
            </select>
            <p className="hint">{WIZ.flight}</p>{errEl(apKey, apId)}
          </div>
        )}
      </fieldset>
    );
  };

  const renderDob = ({ prefix, y, m, dd, k, onChange, label = WIZ.dob }: { prefix: string; y: string; m: string; dd: string; k: string; onChange: (part: 'dobY' | 'dobM' | 'dobD', v: string) => void; label?: string }) => (
    <fieldset className={fieldCls(k)}><legend className="label">{label}</legend>
      <div className="dob">
        <div><label className="xs muted" htmlFor={`${prefix}m`}>{WIZ.month}</label><select className="select" id={`${prefix}m`} value={m} autoComplete={!kiosk && prefix === 'rq-dob' ? 'bday-month' : 'off'} onChange={(e) => onChange('dobM', e.target.value)} {...aria(k, prefix)}><option value="">{WIZ.month}</option>{MONTHS.map((x, i) => <option key={x} value={String(i + 1)}>{x}</option>)}</select></div>
        <div><label className="xs muted" htmlFor={`${prefix}d`}>{WIZ.day}</label><input className="input" id={`${prefix}d`} inputMode="numeric" maxLength={2} placeholder="DD" value={dd} autoComplete={!kiosk && prefix === 'rq-dob' ? 'bday-day' : 'off'} onChange={(e) => onChange('dobD', e.target.value.replace(/\D/g, ''))} {...aria(k, prefix)} /></div>
        <div><label className="xs muted" htmlFor={`${prefix}y`}>{WIZ.year}</label><input className="input" id={`${prefix}y`} inputMode="numeric" maxLength={4} placeholder="YYYY" value={y} autoComplete={!kiosk && prefix === 'rq-dob' ? 'bday-year' : 'off'} onChange={(e) => onChange('dobY', e.target.value.replace(/\D/g, ''))} {...aria(k, prefix)} /></div>
      </div>
      {errEl(k, prefix)}
    </fieldset>
  );

  const reviewRows: [string, string, number][] = [
    [WIZ.rows.car, car ? (type ? `${type.label}: ${TYPE.orSimilar(carName)}` : carName) : '', 1],
    [WIZ.rows.pickup, d.from ? `${longDate(d.from)}, ${clock(d.tf)}, ${placeText(d.pickupAt, d.pickupAddress.label, d.pickupAirport, WIZ.place.deliveredTo)}` : '', 1],
    [WIZ.rows.ret, d.to ? `${longDate(d.to)}, ${clock(d.tt)}, ${placeText(d.returnAt, d.returnAddress.label || d.pickupAddress.label, d.returnAirport, WIZ.place.pickFrom)}` : '', 1],
    [WIZ.rows.driver, `${d.first} ${d.last}${age !== null ? WIZ.atPickup(age) : ''}`, 2], [WIZ.rows.contact, `${d.email}, ${d.phone}`, 2], [WIZ.rows.messages, CHANNEL_LABEL[channel], 2],
    [WIZ.rows.drivers, d.drivers.length ? d.drivers.map((x) => `${x.first} ${x.last}`).join(', ') : WIZ.none, 2],
    [WIZ.rows.licence, d.licClass === 'other' ? WIZ.licOther(d.licIssuer) : d.licClass ? WIZ.licOntario(d.licClass) : '', 3], [WIZ.rows.coverage, d.coverage === '5' ? `${WIZ.insTitle}${d.insInsurer ? ` (${d.insInsurer})` : ''}` : car?.insuranceIncluded ? WIZ.covIncluded : (covText[d.coverage] ?? '').replace(', priced in your offer', q ? '' : ', priced in your offer'), 3],
    ...(car?.noCreditCard ? [[WIZ.rows.card, WIZ.cardRow, 3] as [string, string, number]] : []),
    ...(noPrice ? [] : [[WIZ.rows.type, bookingType === 'non_refundable' ? WIZ.typeNonRef(p.tokens.nonRef) : WIZ.typeStd, 3] as [string, string, number]]),
    [WIZ.rows.addons, d.addons.filter((c) => c.quantity > 0).map((c) => { const o = addonOptions.find((x) => x.code === c.code); const n = o?.name ?? c.code.replace(/_/g, ' ');
      return `${c.quantity > 1 ? `${c.quantity} x ` : ''}${n}${c.hours ? `, ${c.hours} hours` : ''}`; }).join(', ') || WIZ.none, 4]
  ];
  // REQ-1171: what the renter knows of the claim, when the coverage is an insurance replacement (both coverage layouts)
  const insurerFields = d.coverage === '5' ? (<div className="stack" data-testid="coverage-insurer">
                  <div className={fieldCls('insInsurer')}><label className="label" htmlFor="rq-ins">{WIZ.insInsurer}</label><input className="input" id="rq-ins" value={d.insInsurer} onChange={(e) => set('insInsurer', e.target.value)} maxLength={120} list="rq-ins-list" autoComplete="off" data-testid="coverage-ins-insurer" {...aria('insInsurer', 'rq-ins')} /><datalist id="rq-ins-list">{INSURANCE_COMPANIES.map((c) => <option key={c} value={c} />)}</datalist>{errEl('insInsurer', 'rq-ins')}</div>
                  <div className="field"><label className="label" htmlFor="rq-ins-claim">{WIZ.insClaim}</label><input className="input" id="rq-ins-claim" value={d.insClaim} onChange={(e) => set('insClaim', e.target.value)} maxLength={60} data-testid="coverage-ins-claim" /></div>
                  <div className="field"><label className="label" htmlFor="rq-ins-adj">{WIZ.insAdjuster}</label><input className="input" id="rq-ins-adj" value={d.insAdjuster} onChange={(e) => set('insAdjuster', e.target.value)} maxLength={120} /></div>
                  <div className="field"><label className="label" htmlFor="rq-ins-adjp">{WIZ.insAdjPhone}</label><input className="input" id="rq-ins-adjp" type="tel" value={d.insAdjPhone} onChange={(e) => set('insAdjPhone', e.target.value)} maxLength={40} /></div>
                  <div className={fieldCls('insAdjEmail')}><label className="label" htmlFor="rq-ins-adje">{WIZ.insAdjEmail}</label><input className="input" id="rq-ins-adje" type="email" value={d.insAdjEmail} onChange={(e) => set('insAdjEmail', e.target.value)} maxLength={200} {...aria('insAdjEmail', 'rq-ins-adje')} />{errEl('insAdjEmail', 'rq-ins-adje')}</div>
                  <fieldset className="field"><legend className="label">{WIZ.insAtFault}</legend><div className="seg">
                    {(['no', 'yes', 'unknown'] as const).map((v) => <label key={v}><input type="radio" name="insAtFault" value={v} checked={d.insAtFault === v} onChange={() => set('insAtFault', v)} />{v === 'yes' ? WIZ.yes : v === 'no' ? WIZ.no : WIZ.notSure}</label>)}</div></fieldset>
                  <fieldset className="field"><legend className="label">{WIZ.insDrivable}</legend><div className="seg">
                    {(['yes', 'no'] as const).map((v) => <label key={v}><input type="radio" name="insDrivable" value={v} checked={d.insDrivable === v} onChange={() => set('insDrivable', v)} />{v === 'yes' ? WIZ.yes : WIZ.no}</label>)}</div></fieldset>
                </div>) : null;
  const [sumOpen, setSumOpen] = useState(false);
  useEffect(() => { const mq = window.matchMedia('(min-width: 64rem)'); const f = () => { if (mq.matches) setSumOpen(true); }; f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, []);

  return (
    <div data-page="request" className="req">
      <div className="wrap req__head">
        {!kiosk && <p className="small muted"><Link className="link" href="/cars">{WIZ.crumb}</Link> / {WIZ.title}</p>}
        <h1 className="d2">{WIZ.title}</h1>
        {!instant && <RequestNotice testId="rq-request-notice" insurer={noPrice} />}
        <ol className="steps" aria-label="Progress">
          {STEPS.map(([b, rest], i) => {
            const n = i + 1;
            return (
              <li key={b} className={n === step ? 'is-current' : n < step ? 'is-done' : undefined} aria-current={n === step ? 'step' : undefined}>
                <b>{n < step ? <button type="button" onClick={() => show(n)}>{b}<span className="vh">{WIZ.done}</span></button> : b}</b><span>{rest}</span>
              </li>
            );
          })}
        </ol>
        <p className="req__meta small"><span className="strong">{WIZ.stepOf(step, LAST)}</span>{saved && <span className="muted">{WIZ.saved}</span>}
          {!kiosk && <button type="button" className="link" onClick={() => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } meta.current = { token: null, draftId: null, key: newKey() }; setD({ ...emptyRequest(), car: d.car, category: d.category }); setErrors({}); setRestored(false); show(1); }}>{WIZ.startOver}</button>}</p>
        {restored && <p className="alert alert--ok"><span className="alert__title">{WIZ.kept}</span><span>{WIZ.keptBody}</span></p>}
      </div>

      <div className="wrap req__layout">
        <form className="req__form" noValidate aria-label="Request to book" ref={form} onSubmit={send}>
          {failure && <p className="alert alert--error" role="alert" data-testid="rq-failure"><span className="alert__title">{WIZ.notSent}</span><span>{failure}</span></p>}
          <section data-step="1" data-guide="book-step-1" className="req__step stack-lg" aria-labelledby="rs1" hidden={step !== 1}>
            <h2 className="d3" id="rs1" tabIndex={-1}>{WIZ.s1}</h2>
            <div className={fieldCls('car')}><label className="label" htmlFor="rq-car">{WIZ.car}</label>
              <select className="select" id="rq-car" data-testid="request-car" value={type ? `type:${type.code}` : d.car} onChange={(e) => (e.target.value.startsWith('type:') ? pickType(e.target.value.slice(5)) : pickCar(e.target.value))} {...aria('car', 'rq-car', !type && !!option && !option.yearConfirmed)}>
                <option value="">{WIZ.chooseCar}</option>
                {!!p.types?.length && <optgroup label={TYPE.group}>{p.types.map((t) => <option key={t.code} value={`type:${t.code}`} disabled={t.state === 'none'}>{typeLine(t, noPrice)}</option>)}</optgroup>}
                <optgroup label={TYPE.cars}>{p.options.map((c) => <option key={c.slug} value={c.slug}>{noPrice ? unpricedLabel(c.label) : c.label}</option>)}</optgroup>
              </select>{type && !typeIssue && <p className="hint" data-testid="rq-type-note" role="status">{finding && !car ? TYPE.finding : TYPE.promise(carName)}</p>}{type && typeIssue && !err('car') && <p className="alert alert--warn" role="status" data-testid="rq-type-none"><span>{typeIssue}</span></p>}{type && noPick && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setPickTry((n) => n + 1)}>{TYPE.again}</button>}{!type && option && !option.yearConfirmed && <p className="hint" id="rq-car-hint">{WIZ.yearLater}</p>}{errEl('car', 'rq-car')}</div>
            {car?.isSample && <SampleMatch noPrice={noPrice} vehicleId={car.vehicleId} name={[car.year, car.name].filter(Boolean).join(' ')} from={d.from} to={d.to} tf={d.tf} tt={d.tt}
              onSwitch={pickCar} />}
            <div className={fieldCls('dates')}>
              <span className="label">{WIZ.dates}</span>
              <p className="hint">{(type ? TYPE : WIZ).datesHint(p.tokens.maxDays)}</p>
              <div className="req__cal"><Calendar months={2} min={today} today={today} maxDays={p.rules.maxDays} blocks={blocks} from={d.from} to={d.to} onChange={(v) => { set('from', v.from); set('to', v.to); }} /></div>
              <p className="error" role="alert">{err('dates') ?? ''}</p>
              {step === 1 && car && haveDates && clash(d.from, d.tf, d.to, d.tt, blocks) && <FreeInstead noPrice={noPrice} slug={car.slug} daily={car.daily} from={d.from} to={d.to} tf={d.tf} tt={d.tt} blocks={blocks} noticeMinutes={p.rules.noticeMinutes}
                examples={p.options.filter((c) => c.isSample).map((c) => c.slug)} options={options} onDates={(v) => { set('from', v.from); set('to', v.to); }} onCar={(slug) => { pickCar(slug); setErrors({}); }} />}
            </div>
            <div className="field-row"><TimeSelect id="rq-tf" label={WIZ.pickupTime} value={d.tf} onChange={(v) => set('tf', v)} /><TimeSelect id="rq-tt" label={WIZ.returnTime} value={d.tt} onChange={(v) => set('tt', v)} /></div>
            <p className="hint">{WIZ.timesHint(p.tokens.notice, p.tokens.turnaround)}</p>
            {renderPlace('pickup')}
            {renderPlace('return')}
            <div className="req__nav"><span></span><button type="button" className="btn btn--primary btn--lg" onClick={() => { if (validate(1)) void askGate('request', () => { fromGate(); show(2); }); }}>{WIZ.toDriver}</button></div>
          </section>

          <section data-step="2" data-guide="book-step-2" className="req__step stack-lg" aria-labelledby="rs2" hidden={step !== 2} onBlur={() => cap.capture({ name: fullName(d), email: d.email, phone: d.phone })}>
            <h2 className="d3" id="rs2" tabIndex={-1}>{WIZ.s2}</h2>
            {profile && (fromProfile.length > 0 || profileNotes.length > 0) && <div className="alert alert--info" role="note" data-testid="rq-from-profile">
              <span className="alert__title">{WIZ.fromProfile}</span>
              <span>{WIZ.fromProfileBody} <Link prefetch={false} className="link" href="/account/profile">{WIZ.yourProfile}</Link></span>
              {profileNotes.map((n) => <span key={n.key} className="small" data-testid={`rq-stale-${n.key}`}><b>{WIZ.toUpdate}</b> {n.message}</span>)}
            </div>}
            <div className="field-row">
              <div className={fieldCls('first')}><label className="label" htmlFor="rq-first">{WIZ.first}</label><input className="input" id="rq-first" autoComplete={fillIn('given-name')} value={d.first} onChange={(e) => set('first', e.target.value)} {...aria('first', 'rq-first')} />{errEl('first', 'rq-first')}</div>
              <div className={fieldCls('last')}><label className="label" htmlFor="rq-last">{WIZ.last}</label><input className="input" id="rq-last" autoComplete={fillIn('family-name')} value={d.last} onChange={(e) => set('last', e.target.value)} {...aria('last', 'rq-last')} />{errEl('last', 'rq-last')}</div>
            </div>
            <div className="field-row">
              <div className={fieldCls('email')}><label className="label" htmlFor="rq-email">{WIZ.email}{emailOptional && <> <span className="opt">{WIZ.optional}</span></>}</label><input className="input" id="rq-email" type="email" autoComplete={fillIn('email')} value={d.email} onChange={(e) => set('email', e.target.value)} {...aria('email', 'rq-email', true)} /><p className="hint" id="rq-email-hint">{WIZ.emailHint(emailOptional)}</p>{errEl('email', 'rq-email')}<AppleRelayNote inputId="rq-email" /></div>
              {gateRequest && gatePh && !editPhone && d.phone === formatPhone(gatePh)
                ? <div className="field" data-testid="rq-phone-given"><span className="label">{WIZ.mobile}</span><p><span className="num">{d.phone}</span> <button type="button" className="link small" onClick={() => setEditPhone(true)}>{WIZ.change}</button></p></div>
                : <div className={fieldCls('phone')}><label className="label" htmlFor="rq-phone">{WIZ.mobile}</label><input className="input" id="rq-phone" type="tel" autoComplete={fillIn('tel')} value={d.phone} onChange={(e) => set('phone', e.target.value)} {...aria('phone', 'rq-phone', true)} /><p className="hint" id="rq-phone-hint">{WIZ.mobileHint}</p>{errEl('phone', 'rq-phone')}</div>}
            </div>
            {!kiosk && <CaptureNote reply={cap.reply} />}
            <SavedAsYouType />
            <ChannelChoice name="rq-channel" legend={WIZ.reach} value={channel} onChange={(c) => set('notifyChannel', c)} hint={channelHint} testId="rq-channel" />
            {renderDob({ prefix: 'rq-dob', y: d.dobY, m: d.dobM, dd: d.dobD, k: 'dob', onChange: (part, v) => set(part, v) })}
            <p className="hint">{(noPrice ? WIZ.ageHintNoPrice : WIZ.ageHint)(p.tokens.minAge)}</p>
            <div className={fieldCls('drivers')}>
              <span className="label" id="rq-add-l">{WIZ.drivers}</span>
              <p className="hint">{noPrice ? WIZ.driversHintNoPrice(p.tokens.licence) : WIZ.driversHint(p.tokens.addDrvPct, p.tokens.licence)}</p>
              <div className="qty">
                <button type="button" aria-label={WIZ.fewer} aria-describedby="rq-drivers-hint" disabled={!d.drivers.length} onClick={() => set('drivers', removeLastDriver(d.drivers))}>−</button>
                <output aria-labelledby="rq-add-l">{d.drivers.length}</output>
                <button type="button" aria-label={WIZ.more} aria-describedby="rq-drivers-hint" data-testid="rq-add-driver" disabled={d.drivers.length >= p.rules.maxAdditional} onClick={() => { set('drivers', addDriver(d.drivers, p.rules.maxAdditional)); setFocusDriver(d.drivers.length); }}>+</button>
              </div>
              <p className="hint" id="rq-drivers-hint" data-testid="rq-drivers-hint">{stepperHint(d.drivers.length, p.rules.maxAdditional)}</p>
              <p className="error" role="alert">{err('drivers') ?? ''}</p>
            </div>
            {onFile.length > 0 && d.drivers.length < p.rules.maxAdditional && <p className="small" data-testid="rq-drivers-on-file">{WIZ.onFile}{' '}
              {onFile.map((x) => <button key={x.full_name} type="button" className="btn btn--quiet btn--sm" onClick={() => set('drivers', [...d.drivers, driverRow(x)])}>{WIZ.add(x.full_name)}</button>)}</p>}
            {d.drivers.map((x, i) => {
              const upd = (k: keyof typeof x, v: string) => { const n = d.drivers.slice(); n[i] = { ...x, [k]: v }; set('drivers', n); setErrors((e) => { const c = { ...e }; for (const kk of Object.keys(c)) if (kk.startsWith(`drivers.${i}.`)) delete c[kk]; return c; }); };
              return (
                <fieldset className="ui-group stack" key={i}><legend className="label">{WIZ.driverN(i + 1)}</legend>
                  <div className="field-row">
                    <div className={fieldCls(`drivers.${i}.name`)}><label className="label" htmlFor={`rq-ad${i}-first`}>{WIZ.first}</label><input className="input" id={`rq-ad${i}-first`} autoFocus={focusDriver === i} value={x.first} onChange={(e) => upd('first', e.target.value)} {...aria(`drivers.${i}.name`, `rq-ad${i}-first`)} />{errEl(`drivers.${i}.name`, `rq-ad${i}-first`)}</div>
                    <div className="field"><label className="label" htmlFor={`rq-ad${i}-last`}>{WIZ.last}</label><input className="input" id={`rq-ad${i}-last`} value={x.last} onChange={(e) => upd('last', e.target.value)} /></div>
                  </div>
                  <div className={fieldCls(`drivers.${i}.email`)}><label className="label" htmlFor={`rq-ad${i}-email`}>{WIZ.email}</label><input className="input" id={`rq-ad${i}-email`} type="email" value={x.email} onChange={(e) => upd('email', e.target.value)} {...aria(`drivers.${i}.email`, `rq-ad${i}-email`)} />{errEl(`drivers.${i}.email`, `rq-ad${i}-email`)}</div>
                  {renderDob({ prefix: `rq-ad${i}-dob`, y: x.dobY, m: x.dobM, dd: x.dobD, k: `drivers.${i}.dob`, onChange: (part, v) => upd(part, v) })}
                  <div><button type="button" className="btn btn--ghost btn--sm" data-testid={`rq-ad${i}-remove`} onClick={() => { set('drivers', d.drivers.filter((_, n) => n !== i)); setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('drivers')))); setFocusDriver(-1); document.querySelector<HTMLElement>('[data-testid="rq-add-driver"]')?.focus(); }}>{WIZ.removeDriver}<span className="vh"> {i + 1}</span></button></div>
                </fieldset>
              );
            })}
            <div className="field"><label className="label" htmlFor="rq-heard">{WIZ.heard} <span className="opt">{WIZ.optional}</span></label>
              <select className="select" id="rq-heard" value={d.heardAbout} onChange={(e) => set('heardAbout', e.target.value as RequestData['heardAbout'])} data-testid="rq-heard">
                <option value="">{WIZ.chooseOne}</option>{HEARD_ABOUT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></div>
            <ReferrerPicker value={d.referrer} chosen={d.referrerKey} onChange={(text, key) => { set('referrer', text); set('referrerKey', key); }} />
            <div className="req__nav"><button type="button" className="btn btn--ghost" onClick={() => show(1)}>{WIZ.back}</button><button type="button" className="btn btn--primary btn--lg" onClick={() => { if (validate(2)) { setD((x) => ({ ...cleanName(x), drivers: x.drivers.map(cleanName) })); show(3); } }}>{WIZ.toLicence}</button></div>
          </section>

          <section data-step="3" data-guide="book-step-3" className="req__step stack-lg" aria-labelledby="rs3" hidden={step !== 3}>
            <h2 className="d3" id="rs3" tabIndex={-1}>{WIZ.s3}</h2>
            {profile && (profile.licence || profile.address) && <p className="small" data-testid="rq-licence-on-file">
              {profile.licence && <>Licence on your profile: {licenceWords(profile.licence)}.{profileNotes.some((n) => n.key === 'licence') ? <b> Update it before pickup.</b> : null} </>}
              {profile.address && <>Home address: {addressWords(profile.address)}.</>}</p>}
            <fieldset className={fieldCls('licClass')}><legend className="label">{WIZ.licClass}</legend>
              <div className="seg">
                {[...p.rules.licenceClasses].sort().map((c) => <label key={c}><input type="radio" name="licClass" value={c} checked={d.licClass === c} onChange={() => set('licClass', c)} />{WIZ.ontario(c)}</label>)}
                {p.rules.otherLicence && <label><input type="radio" name="licClass" value="other" checked={d.licClass === 'other'} onChange={() => set('licClass', 'other')} />{WIZ.other}</label>}
              </div>
              <p className="hint">{WIZ.licHint}</p><p className="error" role="alert">{err('licClass') ?? ''}</p>
            </fieldset>
            {d.licClass === 'other' && (
              <div className={fieldCls('licIssuer')}><label className="label" htmlFor="rq-issuer">{WIZ.issuer}</label><input className="input" id="rq-issuer" value={d.licIssuer} onChange={(e) => set('licIssuer', e.target.value)} placeholder={WIZ.issuerPh} {...aria('licIssuer', 'rq-issuer')} />{errEl('licIssuer', 'rq-issuer')}</div>
            )}
            {car?.insuranceIncluded ? (
              <div className="alert alert--ok" data-testid="coverage-included-step"><span className="alert__title">{WIZ.included}</span>
                <span>{WIZ.includedBody(!!car.noCreditCard)}</span>
                <label className="check"><input type="checkbox" checked={d.coverage === '5'} onChange={(e) => set('coverage', e.target.checked ? '5' : '')} data-testid="coverage-ins-included" /> <span>{WIZ.insIncluded}</span></label>
                {insurerFields}</div>
            ) : (
            <fieldset className={fieldCls('coverage')}><legend className="label">{WIZ.covered}</legend><InfoTip k="coverage" topic="the coverage options" testId="info-coverage" />
              <p className="hint">{WIZ.coveredHint}</p>
              <div className="stack">
                {(car?.planOffered === false || !planOk ? (['1', '2', '5'] as const) : (['1', '2', '3', '5'] as const)).map((v) => (
                  <label className="option" key={v}><input type="radio" name="coverage" value={v} checked={d.coverage === v} onChange={() => set('coverage', v)} />
                    <span className="option__title">{v === '5' ? WIZ.insTitle : covText[v]!.replace(', priced in your offer', '')}</span>
                    <span className="option__body">{v === '2' ? <>{WIZ.covBody['2']} <a className="link" href="/credit-card-rental-coverage" target="_blank" rel="noopener" data-testid="coverage-cards-link">{WIZ.whichCards}<span className="vh"> (opens in a new tab)</span></a></> : v === '3' ? <>{WIZ.covBody['3']} <PlanCovers /></> : v === '5' ? WIZ.insBody : WIZ.covBody[v]}</span></label>
                ))}
              </div>{car?.planOffered === false && <p className="hint" data-testid="coverage-plan-not-offered">{WIZ.planNot}</p>}{car?.planOffered !== false && !planOk && !err('coverage') && <p className="hint" data-testid="coverage-plan-age">{PLAN_AGE}</p>}<p className="error" role="alert">{err('coverage') ?? ''}</p>
              {d.coverage === '2' && (
                <div className="stack" data-testid="coverage-card-check">
                  <div className={fieldCls('coverageCard')}><label className="label" htmlFor="rq-card">{WIZ.whichCard}</label>
                    <select className="input" id="rq-card" value={d.coverageCard} onChange={(e) => set('coverageCard', e.target.value)} data-testid="coverage-card-select" {...aria('coverageCard', 'rq-card')}>
                      <option value="">{cardList === null ? WIZ.loadingCards : WIZ.chooseCard}</option>{(cardList ?? []).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
                    <p className="hint">{WIZ.notOnList}</p>{errEl('coverageCard', 'rq-card')}</div>
                  {cardCheck && <p className={`alert ${cardCheck.result === 'covered' ? 'alert--ok' : 'alert--error'}`} role="status" data-testid="coverage-card-result"><span>{cardCheck.result === 'covered' ? cardCheck.message : WIZ.cardNo(cardCheck.message)}
                    {coverAmountLines(cardCheck).map((l) => <span key={l} className="small" style={{ display: 'block' }} data-testid="coverage-card-amount">{l}</span>)}</span></p>}
                  <label className={`check ${fieldCls('coverageCardAck')}`}><input type="checkbox" checked={d.coverageCardAck} onChange={(e) => set('coverageCardAck', e.target.checked)} data-testid="coverage-card-ack" /> <span>{CARD_ACK}</span></label>{errEl('coverageCardAck', 'rq-card-ack')}
                </div>)}
              {insurerFields}
              {d.coverage === '1' && <><label className={`check ${fieldCls('opcfAck')}`}><input type="checkbox" checked={d.opcfAck} onChange={(e) => set('opcfAck', e.target.checked)} data-testid="coverage-opcf-ack" /> <span>{OPCF_ACK}</span></label>{errEl('opcfAck', 'rq-opcf-ack')}</>}
              {p.affiliate && !noPrice && <AffiliateNote name={p.affiliate} placement="booking_step" />}
            </fieldset>
            )}
            {!noPrice && <fieldset className={fieldCls('bookingType')}><legend className="label">{WIZ.type}</legend><InfoTip k="cancellation" topic="the cancellation rules" />
              <div className="stack">
                <label className="option"><input type="radio" name="bookingType" value="standard" checked={bookingType === 'standard'} onChange={() => set('bookingType', 'standard')} /><span className="option__title">{WIZ.standard}</span><span className="option__body">{WIZ.standardBody(p.tokens.cEarly, p.tokens.c2)} <Link className="link" href="/cancellation-policy">{WIZ.tiers}</Link>.</span></label>
                <label className="option"><input type="radio" name="bookingType" value="non_refundable" disabled={!nonRefOk} checked={bookingType === 'non_refundable'} onChange={() => set('bookingType', 'non_refundable')} /><span className="option__title">{WIZ.nonRef(p.tokens.nonRef)}</span><span className="option__body">{nonRefOk ? WIZ.nonRefBody : WIZ.nonRefLater(p.rules.nonRefMinDays)}</span></label>
              </div>
              <p className="error" role="alert">{err('bookingType') ?? ''}</p>
            </fieldset>}
            <div className={fieldCls('notes')}><label className="label" htmlFor="rq-notes">{WIZ.notes} <span className="opt">{WIZ.optional}</span></label><textarea className="textarea" id="rq-notes" maxLength={p.rules.noteMax} value={d.notes} onChange={(e) => set('notes', e.target.value)} placeholder={WIZ.notesPh} aria-describedby="rq-notes-hint" /><p className="hint" id="rq-notes-hint">{WIZ.notesHint}</p>{errEl('notes', 'rq-notes')}</div>
            <div className="req__nav"><button type="button" className="btn btn--ghost" onClick={() => show(2)}>{WIZ.back}</button><button type="button" className="btn btn--primary btn--lg" onClick={() => { if (validate(3)) show(4); }}>{WIZ.toAddons}</button></div>
          </section>

          <section data-step="4" data-guide="book-step-4" className="req__step stack-lg" aria-labelledby="rs4" hidden={step !== 4}>
            <h2 className="d3" id="rs4" tabIndex={-1}>{WIZ.s4}</h2>
            <p className="hint">{noPrice ? WIZ.addonsHintNoPrice : WIZ.addonsHint}</p>
            <div className={fieldCls('addons')}>{!car ? <p className="muted">{WIZ.carFirst}</p> : <AddonPicker noPrice={noPrice} idPrefix="rq" options={addonOptions} value={d.addons} onChange={(v) => set('addons', v)} />}
              <p className="error" role="alert">{err('addons') ?? ''}</p></div>
            {game.card(4)}
            <div className="req__nav"><button type="button" className="btn btn--ghost" onClick={() => show(3)}>{WIZ.back}</button><button type="button" className="btn btn--primary btn--lg" onClick={() => { if (validate(4)) show(5); }}>{WIZ.review}</button></div>
          </section>

          <section data-step="5" data-guide="book-step-5" className="req__step stack-lg" aria-labelledby="rs5" hidden={step !== 5}>
            <h2 className="d3" id="rs5" tabIndex={-1}>{WIZ.s5}</h2>
            <table className="spec req__review"><tbody>
              {reviewRows.map(([k, v, n]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td><td><button type="button" className="link small" onClick={() => show(n)}>{WIZ.edit}<span className="vh"> {k}</span></button></td></tr>)}
            </tbody></table>
            {game.card(5)}
            {!noPrice && <div className={fieldCls('promo')}>
              <label className="label" htmlFor="rq-promo">{WIZ.promo} <span className="opt">{WIZ.optional}</span></label>
              <input className="input" id="rq-promo" name="promo" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} value={d.promo}
                onChange={(e) => set('promo', e.target.value.toUpperCase().replace(/\s+/g, ''))} aria-describedby="rq-promo-hint" data-testid="promo-code" />
              <p className="hint" id="rq-promo-hint" role="status" data-testid="promo-status">{!d.promo ? WIZ.promoHint : !q ? '' : q.promo?.applied
                ? WIZ.promoApplied(q.promo.code, money(-(q.lines.find((l) => l.charge_type === 'promo_discount')?.amount_cents ?? 0), { cents: true }))
                : q.promo?.problem ?? ''}</p>
              {errEl('promo', 'rq-promo')}
              {/* r40 (2423): the renter's saved discounts, one tap fills the box (the quote checks it as for a typed code) */}
              {(account?.discounts?.length ?? 0) > 0 && (
                <fieldset className="stack" style={{ gap: 'var(--s-1)', border: 0, padding: 0, margin: 'var(--s-2) 0 0' }} data-testid="saved-discounts">
                  <legend className="small"><b>{WIZ.savedDiscount}</b></legend>
                  <div className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
                    {account!.discounts!.map((c) => (
                      <button key={c.code} type="button" className={`btn btn--sm ${d.promo === c.code ? 'btn--primary' : 'btn--ghost'}`} aria-pressed={d.promo === c.code}
                        onClick={() => set('promo', d.promo === c.code ? '' : c.code)} data-testid={`saved-discount-${c.code}`}>
                        {c.code}: {c.what}{c.days_left !== null && c.days_left < 30 ? ` (${c.days_left === 0 ? WIZ.endsToday : WIZ.daysLeft(c.days_left)})` : ''}
                      </button>))}
                  </div>
                </fieldset>
              )}
            </div>}
            {instant && <div className="alert" data-testid="rq-instant-what"><span className="alert__title">{WIZ.instantWhat}</span><span>{WIZ.instantWhatBody(account?.cardsOn === false)}</span></div>}
            <div className={fieldCls('agree')}>
              <label className="check"><input type="checkbox" name="agree" checked={d.agree} onChange={(e) => set('agree', e.target.checked)} aria-invalid={err('agree') ? true : undefined} aria-describedby={err('agree') ? 'rq-agree-err' : undefined} /><span>{p.agreeLine.replace(/Terms of use and Privacy policy\.$/, '')}<Link className="link" href="/terms">{WIZ.terms}</Link>{WIZ.and}<Link className="link" href="/privacy">{WIZ.privacy}</Link>.</span></label>
              <p className="error" role="alert" id="rq-agree-err">{err('agree') ?? ''}</p>
            </div>
            <Turnstile action="booking_request" />
            {!kiosk && !account?.canBookNow && d.coverage !== '5' && carOk && (
              <div className="alert alert--info" data-testid="rq-instant-tip"><span className="alert__title">{WIZ.instantTipTitle}</span>
                <span>{WIZ.instantTipBody}</span></div>)}
            {!kiosk && !noPrice && <BookChoice idPrefix="rq" value={instant ? 'instant' : 'request'} onChange={setHow} canBookNow={!!account?.canBookNow && d.coverage !== '5'} cardsOn={account?.cardsOn !== false} carOk={carOk} />}
            <div className="req__nav"><button type="button" className="btn btn--ghost" onClick={() => show(4)}>{WIZ.back}</button><button type="submit" data-guide="book-submit" className="btn btn--primary btn--lg" disabled={sending} data-testid={instant ? 'rq-book-now' : 'rq-send'}>{sending ? WIZ.sending : instant ? WIZ.bookInstantly : WIZ.send}</button></div>
          <WorkSteps on={sending} steps={['Checking the dates', ...(noPrice ? [] : ['Pricing your trip']), 'Sending it to our team']} />
            {/* REQ-1000: a request is explained once, by the notice at the top */}
            {instant && <p className="small muted">{WIZ.afterInstant(account?.cardsOn === false)}</p>}
          </section>
        </form>
        {gateDialog}

        <aside className="req__side" aria-label="Your request">
          <details className="req__sum" open={sumOpen} onToggle={(e) => setSumOpen((e.target as HTMLDetailsElement).open)}>
            <summary><span className="d4">{WIZ.summary} {!noPrice && <small className="muted">{WIZ.estimate}</small>}</span><b className="num">{d.coverage === '5' ? '' : q && haveDates ? money(q.total_cents, { cents: true }) : fromCents ? WIZ.fromADay(money(fromCents)) : ''}</b></summary>
            <div className="req__car">
              {car ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {car.cover && <img src={photoSrc(car.cover)} alt="" width={1800} height={1200} loading="lazy" />}
                  <div><b>{type ? type.label : carName}</b><span className="small muted" data-testid="rq-sum-car">{type ? TYPE.orSimilar(carName) : car.trim}</span></div>
                </>
              ) : option ? <div><b>{option.label.replace(/, from \$[\d,.]+ a day$/, '')}</b></div> : <p className="muted">{WIZ.chooseToSee}</p>}
            </div>
            {car && d.coverage === '5' && <p className="alert alert--info" data-testid="estimate-insurer"><span>{WIZ.insPrice}</span></p>}
            {car && d.coverage !== '5' && <Estimate q={q} error={qErr} loading={loading} from={haveDates ? d.from : ''} to={haveDates ? d.to : ''} tf={d.tf} tt={d.tt} hst={p.tokens.hst} maxDays={p.rules.maxDays}
              rates={{ daily: car.daily, weekend: car.weekend, weekly: car.weekly, monthly: car.monthly, multi: car.multi ?? null }} labels={p.tokens} problem={problem} coverageChosen={d.coverage === '3' && !car.insuranceIncluded} onAddDays={(n) => set('to', addDays(d.to, n))} />}
          </details>
        </aside>
      </div>
      {game.popup}
      {!kiosk && <StuckHelp active={!noPrice && (step === 4 || step === 5)} stepKey={step} phone={p.phone ?? null} />}
      {waiting && <div className="kiosk-over" role="alertdialog" aria-modal="true" aria-labelledby="rq-wait-h" data-testid="kiosk-waiting"><div className="kiosk-over__box stack">
        <h2 className="d2" id="rq-wait-h">{WIZ.waitTitle}</h2><p className="lead">{WIZ.waitBody}</p>
        <button type="button" className="btn btn--primary btn--lg" disabled={sending} onClick={() => again.current()}>{sending ? WIZ.sending : WIZ.tryNow}</button>
        <button type="button" className="btn btn--ghost btn--lg" onClick={() => kiosk?.onAgain()} data-testid="kiosk-waiting-again">{KIOSK.again}</button></div></div>}
    </div>
  );
}

export { dobIso };
