'use client';
import { ReferrerPicker } from './ReferrerPicker';
import { InfoTip } from '@/components/InfoTip';
import { scrollOption } from '@/lib/nav/same-page';
import { AffiliateNote } from '@/features/coverage/AffiliateNote';
import Link from '@/components/Link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar } from '@/features/calendar/Calendar';
import { TimeSelect } from '@/features/calendar/TimeSelect';
import { timeProblem } from '@/features/calendar/availability';
import { useBlocks } from '@/features/car/CarBooking';
import { AddressInput } from '@/features/forms/AddressInput';
import { FAKE_TOKEN, Turnstile, freshTurnstileToken } from '@/features/forms/Turnstile';
import { publicEnv } from '@/lib/public-env';
import { browserRpc } from '@/lib/browser-rpc';
import { toWizardCar, type BookingCarRow, type WizardCarShape } from './wizard-car';
import { SampleMatch } from './SampleMatch';
import { clock, longDate, MONTHS, torontoMinutesNow, torontoToday, validIso, validTime } from '@/lib/dates';
import { money } from '@/lib/format';
import { photoUrl } from '@/lib/photo';
import { BookChoice, setInstantHint, type BookHow } from '@/features/booking/BookChoice';
import { coverageCardCheck, coverageCards, loadRequestDraft, requestAccount, saveRequestDraft, submitBookingRequest, type CoverageCardCheck } from '@/server/actions/booking';
import { CARD_ACK, OPCF_ACK } from '@/features/protection/model';
import { checkoutCoverQuote } from '@/server/actions/cover-quote';
import { formatPhone } from '@/features/auth/phone';
import { ChannelChoice } from '@/features/portal/NotifyChannel';
import { CHANNEL_LABEL, type Channel } from '@/features/phone/alerts';
import { AddonPicker, useAddonOptions } from '@/features/addons/AddonPicker';
import { addonsPayload } from '@/features/addons/model';
import { useBookingGame } from '@/features/games/BookingGame';
import { RequestNotice } from './RequestNotice';
import { Estimate, useQuote, type LabelTokens } from './Estimate';
import { StuckHelp } from './StuckHelp';
import { CaptureNote, SavedAsYouType, useCapture } from '@/features/capture/useCapture';
import { gateOn, type GateRules } from '@/features/phone-gate/rules';
import { gatePhone, usePhoneGate } from '@/features/phone-gate/usePhoneGate';
import { addDriver, removeLastDriver, stepperHint } from './drivers-stepper';
import { addressWords, driverRow, driversToOffer, fillFromProfile, licenceWords, profileFlags, type RenterProfile } from './profile-fill';
import { HEARD_ABOUT, ageOn, checkRequest, dobIso, emptyRequest, migrateExtras, nonRefAllowed, stepOfKey, type RequestData, type RequestRules } from './schema';

// Request to book: five steps (0066: add-ons have their own), autosaved to form_drafts (and this device) and resumable, one schema
// checked here and again on the server, Turnstile, and one call to submit_booking_request with an
// idempotency key. No card and no payment at this step.
/** The car of the form (0102: public.booking_car, see wizard-car.ts). */
export type WizardCar = WizardCarShape;
/** One line of the car list (0102: public.booking_cars): "2021 Volkswagen Jetta SEL, black, from $60 a day". */
export interface CarOption { slug: string; vehicleId: string; label: string; from: number; yearConfirmed: boolean; isSample: boolean }
export interface WizardProps {
  options: CarOption[]; initialCar: WizardCar | null; initialSlug: string | null; rules: RequestRules; airports: { code: string; name: string; surcharge_cents: number | null }[];
  tokens: LabelTokens & Record<'notice' | 'turnaround' | 'offerHours' | 'hst' | 'minAge' | 'licence' | 'addDrvPct' | 'cEarly' | 'c2' | 'nonRef' | 'winter' | 'winterCap' | 'baby' | 'babyCap' | 'maxDays' | 'brand', string>;
  agreeLine: string; ourAddress: string | null;
  /** REQ-711: the business phone for the call-us note on the pricing steps (null when none is set) */
  phone?: { tel: string; display: string } | null;
  /** the RentalCoverage suggestion's name when an Admin has turned it on, else null */
  affiliate?: string | null;
  /** 0280: the phone number box (site_facts().phone_gate) */
  gate?: GateRules | null;
}

const KEY = 'cc.request.v2';
const STEPS = [['Dates', ' and delivery'], ['Driver', ' details'], ['Licence', ' and coverage'], ['Add-ons', ' for your trip'], ['Review', ' and send']] as const;
const LAST = STEPS.length;
/** add-ons carried from the car page: ?addons=baby_seat:2,chauffeur:1:4 */
const addonsFromQuery = (q: string | null) => (q ?? '').split(',').map((x) => x.split(':')).filter(([c]) => /^[a-z0-9_]{2,40}$/.test(c ?? ''))
  .map(([c, n, h]) => ({ code: c!, quantity: Math.min(Math.max(Number(n) || 1, 1), 20), hours: h ? Number(h) || null : null })).slice(0, 30);
type Store = { data: RequestData; step: number; token: string | null; draftId: string | null; key: string; at: number };
const readStore = (): Store | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Store | null; } catch { return null; } };
const writeStore = (s: Store) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } };
const newKey = () => `web-${crypto.randomUUID()}`;
/** a car without an owner's location: a choice of "at the car owner's location" moves to ours */
const noOwnerPlace = (x: RequestData): RequestData => ({ ...x, pickupAt: x.pickupAt === 'owner' ? 'ours' : x.pickupAt, returnAt: x.returnAt === 'owner' ? 'ours' : x.returnAt });
const band = (age: number | null) => (age === null ? '26_plus' : age < 21 ? '18_to_20' : age < 26 ? '21_to_25' : '26_plus');

export function RequestWizard(p: WizardProps) {
  const router = useRouter();
  const kiosk = (usePathname() ?? '').startsWith('/kiosk');
  const today = torontoToday();
  const [d, setD] = useState<RequestData>(() => ({ ...emptyRequest(), car: p.initialSlug ?? '' }));
  const [step, setStep] = useState(1);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [restored, setRestored] = useState(false);
  const [saved, setSaved] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState('');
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
  const cap = useCapture('booking_request', () => ({ ref: meta.current.draftId, draftToken: meta.current.token }));
  const { relink } = cap;
  // 0280: the number given in the phone number box fills the form; with the box on before a request (off by default) it
  // is asked before the first step's Continue, and the form shows that number instead of asking it again
  const { ask: askGate, dialog: gateDialog } = usePhoneGate(p.gate);
  const gateRequest = gateOn(p.gate, 'request');
  const [gatePh, setGatePh] = useState<string | null>(null);
  const [editPhone, setEditPhone] = useState(false);
  const [focusDriver, setFocusDriver] = useState(-1);
  useEffect(() => {
    const g = gatePhone();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (g) setGatePh(g);
  }, []);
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
    requestAccount().then((r) => { if (r.ok) { setAccount(r.data); if (r.data.signedIn) setInstantHint(r.data.canBookNow); } }).catch(() => undefined);
  }, []);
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
    const sp = new URLSearchParams(window.location.search);
    const s = readStore();
    const linkCar = p.initialSlug; const linkFrom = sp.get('from');
    const fresh = (linkCar && s && s.data.car !== linkCar) || (validIso(linkFrom) && s && linkFrom !== s.data.from);
    meta.current = { token: s?.token ?? null, draftId: s?.draftId ?? null, key: s?.key || newKey() };
    const fromLink: Partial<RequestData> = {};
    if (linkCar) fromLink.car = linkCar;
    if (validIso(linkFrom) && linkFrom >= today && validIso(sp.get('to'))) { fromLink.from = linkFrom; fromLink.to = sp.get('to')!; }
    if (validTime(sp.get('tf'))) fromLink.tf = sp.get('tf')!;
    if (validTime(sp.get('tt'))) fromLink.tt = sp.get('tt')!;
    if (sp.get('deliver')) fromLink.pickupAt = sp.get('deliver') === 'airport' ? 'airport' : 'delivery';
    if (sp.get('collect')) fromLink.returnAt = sp.get('collect') === 'airport' ? 'airport' : 'delivery';
    if (sp.get('addons')) fromLink.addons = addonsFromQuery(sp.get('addons'));
    // a promo code from the link (?promo=), or the code a discount game gave on this device (0066)
    const linkPromo = sp.get('promo');
    if (linkPromo && /^[A-Za-z0-9-]{3,40}$/.test(linkPromo)) fromLink.promo = linkPromo.toUpperCase();
    else { try { const g = JSON.parse(localStorage.getItem('cc_game') ?? 'null') as { code?: string } | null; if (g?.code && /^[A-Z0-9-]{3,40}$/.test(g.code)) fromLink.promo = g.code; } catch { /* private mode */ } }
    const apply = (base: RequestData, st: number, was: boolean) => {
      const next = migrateExtras({ ...base, ...fromLink });
      if (next.from && next.from < today) { next.from = ''; next.to = ''; }
      setD(next); setStep(fresh ? 1 : Math.min(Math.max(st, 1), LAST)); setRestored(was && !fresh); ready.current = true; setReadyTick((n) => n + 1);
    };
    if (s && !fresh) apply({ ...emptyRequest(), ...s.data }, s.step, true);
    else {
      // 0102: the link's car and dates show at once (the price starts loading) while a draft from another device is looked up
      setD((x) => { const next = migrateExtras({ ...x, ...fromLink }); if (next.from && next.from < today) { next.from = ''; next.to = ''; } return next; });
      // another device: a signed-in person's draft, or the token kept here
      loadRequestDraft(meta.current.token).then((r) => {
        if (touched.current) { if (r.ok && r.data && !fresh) meta.current.draftId = r.data.draftId; ready.current = true; setReadyTick((n) => n + 1); return; }
        if (r.ok && r.data && !fresh) { meta.current.draftId = r.data.draftId; apply({ ...emptyRequest(), ...r.data.data }, r.data.step, true); }
        else apply({ ...emptyRequest(), car: p.initialSlug ?? '' }, 1, false);
      }).catch(() => { if (touched.current) { ready.current = true; setReadyTick((n) => n + 1); } else apply(emptyRequest(), 1, false); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // autosave: this device at once, the server after a pause
  useEffect(() => {
    if (!ready.current) return;
    writeStore({ data: d, step, ...meta.current, at: Date.now() });
    const t = setTimeout(() => {
      saveRequestDraft({ data: d, step, token: meta.current.token }).then((r) => {
        if (r.ok) { meta.current.token = r.data.token; meta.current.draftId = r.data.draftId; writeStore({ data: d, step, ...meta.current, at: Date.now() }); setSaved(true); relink(); }
      }).catch(() => setSaved(true));
    }, 800);
    return () => clearTimeout(t);
  }, [d, step, relink, readyTick]);

  // 0102: the car's details come with the page for the car it opens on, and are read when another car is chosen
  const [cars, setCars] = useState<Record<string, WizardCar>>(() => (p.initialCar ? { [p.initialCar.slug]: p.initialCar } : {}));
  const car = cars[d.car] ?? null;
  const option = p.options.find((c) => c.slug === d.car) ?? null;
  useEffect(() => {
    if (!d.car || cars[d.car] || !p.options.some((c) => c.slug === d.car)) return;
    let live = true; const slug = d.car;
    browserRpc<BookingCarRow | null>('booking_car', { p_slug: slug }).then((r) => {
      if (!live || !r) return;
      const c = toWizardCar(r);
      setCars((m) => ({ ...m, [slug]: c }));
      if (!c.ownerLocation) setD((x) => (x.car === slug ? noOwnerPlace(x) : x));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [d.car, cars, p.options]);
  const { blocks } = useBlocks(car?.vehicleId ?? null);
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

  const age = ageOn(d.dobY, d.dobM, d.dobD, d.from || today);
  // the non-refundable discount needs the pickup far enough ahead (0241): an earlier choice counts as standard until it is
  const nonRefOk = nonRefAllowed(d.from, today, p.rules.nonRefMinDays);
  const bookingType = nonRefOk ? d.bookingType : 'standard';
  const far = (k: string) => k === 'delivery' || k === 'airport';
  // 1202: the Protection Plan's price from a RentalCover quote for this renter and these dates, once their details are in
  const [coverAsked, setCoverAsked] = useState<{ key: string; id: string | null }>({ key: '', id: null });
  const coverKey = car && d.coverage === '3' && car.planOffered !== false && d.from && d.to && d.first.trim() && d.last.trim() && d.email.includes('@') && d.dobY.length === 4 && d.dobM && d.dobD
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
  const options = useMemo(() => ({
    booking_type: bookingType, coverage_option: d.coverage ? Number(d.coverage) : undefined,
    pickup_method: far(d.pickupAt) ? 'delivered' : 'collected', return_method: far(d.returnAt) ? 'picked_up' : 'returned',
    pickup_location: d.pickupAt === 'airport' ? { kind: 'airport', airport_code: d.pickupAirport } : d.pickupAt === 'delivery' ? { kind: 'delivery' } : undefined,
    return_location: d.returnAt === 'airport' ? { kind: 'airport', airport_code: d.returnAirport } : d.returnAt === 'delivery' ? { kind: 'delivery' } : undefined,
    drivers: [{ role: 'renter', age_band: band(age) }, ...d.drivers.map((x) => ({ role: 'additional', age_band: band(ageOn(x.dobY, x.dobM, x.dobD, d.from || today)) }))],
    addons: addonsPayload(d.addons),
    promo_code: /^[A-Za-z0-9-]{3,40}$/.test(d.promo) ? d.promo.toUpperCase() : undefined,
    rentalcover_quote_id: d.coverage === '3' && coverQuote ? coverQuote : undefined
  }), [bookingType, d.coverage, d.pickupAt, d.returnAt, d.pickupAirport, d.returnAirport, age, d.drivers, d.from, d.addons, today, d.promo, coverQuote]);
  const haveDates = !!(car && d.from && d.to);
  const { options: addonOptions } = useAddonOptions(car?.vehicleId ?? null, haveDates ? d.from : undefined, haveDates ? d.to : undefined, d.tf, d.tt);
  const { q, error: qErr, loading } = useQuote(haveDates ? { vehicleId: car!.vehicleId, from: d.from, to: d.to, tf: d.tf, tt: d.tt, options } : null);
  // discount games (0081): the offer on the add-ons and review steps; a won code goes in the promo code box
  const promoText = !d.promo ? '' : !q ? 'The price beside the form is being updated.' : q.promo?.applied
    ? `Code ${q.promo.code} applied: ${money(-(q.lines.find((l) => l.charge_type === 'promo_discount')?.amount_cents ?? 0), { cents: true })} off the rental charge.`
    : q.promo?.problem ? (/expired|no longer active|used up|already been used/.test(q.promo.problem) ? `${q.promo.problem}. You can still send your request without it.` : `${q.promo.problem}. The code stays yours until it expires.`) : '';
  const game = useBookingGame({ step, steps: [4, 5], first: d.first, email: d.email, phone: d.phone, promoApplied: !!(d.promo && q?.promo?.applied), applied: promoText,
    onCode: (code) => set('promo', code) });
  const problem = haveDates ? timeProblem({ name: car!.name, from: d.from, tf: d.tf, to: d.to, tt: d.tt, blocks, todayIso: today, nowMinutes: torontoMinutesNow(), noticeMinutes: p.rules.noticeMinutes, noticeText: p.tokens.notice, turnaroundText: p.tokens.turnaround }) : '';

  function validate(n: number): boolean {
    const all = checkRequest(d, p.rules, { todayIso: today, nowMinutes: torontoMinutesNow(), knownCar: !!car || !!option, emailOptional, insuranceIncluded: !!car?.insuranceIncluded });
    if (n === 1 && problem && !all.dates) all.dates = problem;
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
  const instant = how === 'instant' && !!account?.canBookNow;
  async function send(e: React.FormEvent) {
    e.preventDefault(); setFailure('');
    const now = instant;
    for (let n = 1; n <= LAST; n++) if (!validate(n)) { if (n !== step) show(n); setTimeout(() => validate(n), 0); return; }
    setSending(true);
    // a fresh security-check token just before sending (single use, 5 minutes: a long form or a second try outlives one)
    const token = form.current ? await freshTurnstileToken(form.current) : (publicEnv.turnstileMode !== 'cloudflare' ? FAKE_TOKEN : null);
    if (!token) { setSending(false); setFailure('Our security check did not load in this browser (a content blocker or a privacy setting such as iCloud Private Relay can block it). Turn it off for carmacars.ca or try another browser; your request is kept.'); return; }
    // a request sent before the autosave's pause still closes its draft: the draft is saved first when it has no id yet
    if (!meta.current.draftId) {
      const sv = await saveRequestDraft({ data: d, step, token: meta.current.token }).catch(() => null);
      if (sv?.ok) { meta.current.token = sv.data.token; meta.current.draftId = sv.data.draftId; }
    }
    let r = await submitBookingRequest({ data: { ...d, bookingType }, requestKey: meta.current.key, token, draftId: meta.current.draftId, bookNow: now }).catch(() => null);
    if (r && !r.ok && r.code === 'turnstile' && form.current) {
      const again = await freshTurnstileToken(form.current);
      if (again) r = await submitBookingRequest({ data: { ...d, bookingType }, requestKey: meta.current.key, token: again, draftId: meta.current.draftId, bookNow: now }).catch(() => null);
    }
    setSending(false);
    if (!r || !r.ok) {
      // 2670: nothing typed is lost: the draft is saved at once (this device already has it), whatever the reason
      writeStore({ data: d, step, ...meta.current, at: Date.now() });
      void saveRequestDraft({ data: d, step, token: meta.current.token }).then((sv) => { if (sv.ok) { meta.current.token = sv.data.token; meta.current.draftId = sv.data.draftId; writeStore({ data: d, step, ...meta.current, at: Date.now() }); } }).catch(() => undefined);
    }
    if (!r) { setFailure('We could not reach our server. Check your connection and press Send request again. Your answers are saved on this device.'); return; }
    if (!r.ok) {
      // the reason beside its field, on the step that has it
      if (r.fieldErrors && Object.keys(r.fieldErrors).length) {
        const first = Math.min(...Object.keys(r.fieldErrors).map(stepOfKey)); setErrors(Object.fromEntries(Object.entries(r.fieldErrors).filter(([k]) => stepOfKey(k) === first))); show(first);
        requestAnimationFrame(() => { const el = form.current?.querySelector<HTMLElement>('.has-error input, .has-error select, .has-error textarea, .has-error button'); el?.focus({ preventScroll: true }); });
      }
      setFailure(r.message); return;
    }
    try {
      sessionStorage.setItem('cc.lastRequest', JSON.stringify({ number: r.data.bookingNumber, car: car ? [car.year, car.name].filter(Boolean).join(' ') : '', from: d.from, to: d.to, tf: d.tf, tt: d.tt, deliver: far(d.pickupAt), total: q?.total_cents ?? r.data.totalCents, deposit: q?.deposit_cents ?? r.data.depositCents, days: q?.billable_days ?? null, email: d.email, first: d.first, coverage: d.coverage }));
      localStorage.removeItem(KEY);
    } catch { /* ignore */ }
    // r35a (1304): booked at once (a verified repeat renter): straight to Sign and pay
    const next = r.data.instant ? `/account/bookings/${encodeURIComponent(r.data.bookingNumber)}/checkout?instant=1` : `/book/sent/${encodeURIComponent(r.data.bookingNumber)}${now ? '?instant=no' : ''}${kiosk ? `${now ? '&' : '?'}kiosk=1` : ''}`;
    router.push(next, scrollOption(next));
  }

  const err = (k: string) => errors[k];
  const fieldCls = (k: string, extra = '') => `field${err(k) ? ' has-error' : ''}${extra ? ' ' + extra : ''}`;
  const aria = (k: string, id: string, hint = false) => ({ 'aria-invalid': err(k) ? true : undefined, 'aria-describedby': [hint ? `${id}-hint` : '', err(k) ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined });
  const errEl = (k: string, id: string) => <p className="error" role="alert" id={`${id}-err`}>{err(k) ?? ''}</p>;
  const fee = car ? money(car.delivery) : '';
  const airportName = (code: string) => p.airports.find((a) => a.code === code)?.name ?? '';
  const placeText = (k: string, addr: string, ap: string, verb: string) => (k === 'delivery' ? `${verb} ${addr || 'your address'}` : k === 'airport' ? `at ${airportName(ap)}` : k === 'owner' ? 'at the car owner’s location' : 'at our location');
  const covText: Record<string, string> = { '1': 'Option 1: OPCF 27 on my own auto policy', '2': 'Option 2: my credit card rental coverage', '3': `Option 3: buy the ${p.tokens.brand} Protection Plan, priced in your offer` };

  const renderPlace = (kind: 'pickup' | 'return') => {
    const k = kind === 'pickup' ? 'pickupAt' : 'returnAt';
    const val = d[k];
    const opt = (v: typeof val, title: React.ReactNode, body: React.ReactNode, hidden = false) => hidden ? null : (
      <label className="option"><input type="radio" name={k} value={v} checked={val === v} onChange={() => set(k, v)} /><span className="option__title">{title}</span><span className="option__body">{body}</span></label>
    );
    const addrKey = kind === 'pickup' ? 'pickupAddress' : 'returnAddress'; const apKey = kind === 'pickup' ? 'pickupAirport' : 'returnAirport';
    const id = kind === 'pickup' ? 'rq-addr1' : 'rq-addr2'; const apId = kind === 'pickup' ? 'rq-airport1' : 'rq-airport2';
    return (
      <fieldset className={`stack${err(k) ? ' has-error' : ''}`}><legend className="label">{kind === 'pickup' ? 'Where do you want to get the car?' : 'Where will you return it?'}</legend>
        {opt('ours', <>At our location <span className="muted">No charge</span></>, p.ourAddress ?? 'We send the address with your offer.')}
        {opt('owner', <>At the car owner’s location <span className="muted">No charge</span></>, 'Offered for this car. We send the address with your offer.', !car?.ownerLocation)}
        {opt('delivery', <>{kind === 'pickup' ? 'Deliver it to an address' : 'Pick it up from an address'} <span className="muted num">+{fee || 'the car’s fee'} plus distance</span></>, kind === 'pickup' ? 'Home, office or hotel, anywhere. We hand it over in person.' : 'Leave it with our driver instead of bringing it back.')}
        {val === 'delivery' && (
          <div className={fieldCls(addrKey)}>
            <label className="label" htmlFor={id}>{kind === 'pickup' ? 'Delivery address' : 'Pickup address'}{kind === 'return' && d.pickupAt === 'delivery' && <> <span className="opt">optional</span></>}</label>
            <AddressInput id={id} name={addrKey} value={d[addrKey]} onChange={(v) => set(addrKey, v)} invalid={!!err(addrKey)} describedBy={aria(addrKey, id, true)['aria-describedby']} />
            <p className="hint" id={`${id}-hint`}>{kind === 'return' && d.pickupAt === 'delivery' ? 'Leave empty if it is the same as the delivery address.' : 'Start typing and choose your address.'}</p>
            {errEl(addrKey, id)}
          </div>
        )}
        {opt('airport', <>At the airport <span className="muted num">+{fee || 'the car’s fee'} plus distance</span></>, `${p.airports.map((a) => a.name).join(' and ')}. An airport surcharge may apply.`)}
        <p className="error" role="alert" data-testid={`rq-${k}-err`}>{err(k) ?? ''}</p>
        {val === 'airport' && (
          <div className={fieldCls(apKey)}>
            <label className="label" htmlFor={apId}>Airport</label>
            <select className="select" id={apId} value={d[apKey]} onChange={(e) => set(apKey, e.target.value)} {...aria(apKey, apId)}>
              <option value="">Choose an airport</option>{p.airports.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
            </select>
            <p className="hint">Add your flight number in the notes on step 3.</p>{errEl(apKey, apId)}
          </div>
        )}
      </fieldset>
    );
  };

  const renderDob = ({ prefix, y, m, dd, k, onChange, label = 'Date of birth' }: { prefix: string; y: string; m: string; dd: string; k: string; onChange: (part: 'dobY' | 'dobM' | 'dobD', v: string) => void; label?: string }) => (
    <fieldset className={fieldCls(k)}><legend className="label">{label}</legend>
      <div className="dob">
        <div><label className="xs muted" htmlFor={`${prefix}m`}>Month</label><select className="select" id={`${prefix}m`} value={m} autoComplete={prefix === 'rq-dob' ? 'bday-month' : 'off'} onChange={(e) => onChange('dobM', e.target.value)} {...aria(k, prefix)}><option value="">Month</option>{MONTHS.map((x, i) => <option key={x} value={String(i + 1)}>{x}</option>)}</select></div>
        <div><label className="xs muted" htmlFor={`${prefix}d`}>Day</label><input className="input" id={`${prefix}d`} inputMode="numeric" maxLength={2} placeholder="DD" value={dd} autoComplete={prefix === 'rq-dob' ? 'bday-day' : 'off'} onChange={(e) => onChange('dobD', e.target.value.replace(/\D/g, ''))} {...aria(k, prefix)} /></div>
        <div><label className="xs muted" htmlFor={`${prefix}y`}>Year</label><input className="input" id={`${prefix}y`} inputMode="numeric" maxLength={4} placeholder="YYYY" value={y} autoComplete={prefix === 'rq-dob' ? 'bday-year' : 'off'} onChange={(e) => onChange('dobY', e.target.value.replace(/\D/g, ''))} {...aria(k, prefix)} /></div>
      </div>
      {errEl(k, prefix)}
    </fieldset>
  );

  const reviewRows: [string, string, number][] = [
    ['Car', car ? [car.year, car.name].filter(Boolean).join(' ') : '', 1],
    ['Pickup', d.from ? `${longDate(d.from)}, ${clock(d.tf)}, ${placeText(d.pickupAt, d.pickupAddress.label, d.pickupAirport, 'delivered to')}` : '', 1],
    ['Return', d.to ? `${longDate(d.to)}, ${clock(d.tt)}, ${placeText(d.returnAt, d.returnAddress.label || d.pickupAddress.label, d.returnAirport, 'we pick it up from')}` : '', 1],
    ['Driver', `${d.first} ${d.last}${age !== null ? `, ${age} at pickup` : ''}`, 2], ['Contact', `${d.email}, ${d.phone}`, 2], ['Messages', CHANNEL_LABEL[channel], 2],
    ['Additional drivers', d.drivers.length ? d.drivers.map((x) => `${x.first} ${x.last}`).join(', ') : 'None', 2],
    ['Licence', d.licClass === 'other' ? `Other (${d.licIssuer}), for review` : d.licClass ? `Ontario class ${d.licClass}` : '', 3], ['Coverage', car?.insuranceIncluded ? 'Insurance included with the car' : covText[d.coverage] ?? '', 3],
    ...(car?.noCreditCard ? [['Card', 'No credit card needed: a credit or debit card in your name', 3] as [string, string, number]] : []),
    ['Booking type', bookingType === 'non_refundable' ? `Non-refundable, ${p.tokens.nonRef} off the rental charge` : 'Standard, refund by cancellation tier', 3],
    ['Add-ons', d.addons.filter((c) => c.quantity > 0).map((c) => { const o = addonOptions.find((x) => x.code === c.code); const n = o?.name ?? c.code.replace(/_/g, ' ');
      return `${c.quantity > 1 ? `${c.quantity} x ` : ''}${n}${c.hours ? `, ${c.hours} hours` : ''}`; }).join(', ') || 'None', 4]
  ];
  const [sumOpen, setSumOpen] = useState(false);
  useEffect(() => { const mq = window.matchMedia('(min-width: 64rem)'); const f = () => { if (mq.matches) setSumOpen(true); }; f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, []);

  return (
    <div data-page="request" className="req">
      <div className="wrap req__head">
        <p className="small muted"><Link className="link" href="/cars">Fleet</Link> / Request to book</p>
        <h1 className="d2">Request to book</h1>
        {!instant && <RequestNotice testId="rq-request-notice" />}
        <p className="req__assure"><b>No payment and no card at this stage.</b> The car is booked only when you accept our offer, sign and pay.</p>
        <ol className="steps" aria-label="Progress">
          {STEPS.map(([b, rest], i) => {
            const n = i + 1;
            return (
              <li key={b} className={n === step ? 'is-current' : n < step ? 'is-done' : undefined} aria-current={n === step ? 'step' : undefined}>
                <b>{n < step ? <button type="button" onClick={() => show(n)}>{b}<span className="vh">, done. Edit</span></button> : b}</b><span>{rest}</span>
              </li>
            );
          })}
        </ol>
        <p className="req__meta small"><span className="strong">Step {step} of {LAST}</span>{saved && <span className="muted">Saved</span>}
          <button type="button" className="link" onClick={() => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } meta.current = { token: null, draftId: null, key: newKey() }; setD({ ...emptyRequest(), car: d.car }); setErrors({}); setRestored(false); show(1); }}>Start over</button></p>
        {restored && <p className="alert alert--ok"><span className="alert__title">We kept your place</span><span>Your earlier answers are filled in. Change anything you like.</span></p>}
      </div>

      <div className="wrap req__layout">
        <form className="req__form" noValidate aria-label="Request to book" ref={form} onSubmit={send}>
          {failure && <p className="alert alert--error" role="alert" data-testid="rq-failure"><span className="alert__title">Not sent yet</span><span>{failure}</span></p>}
          <section data-step="1" data-guide="book-step-1" className="req__step stack-lg" aria-labelledby="rs1" hidden={step !== 1}>
            <h2 className="d3" id="rs1" tabIndex={-1}>Your dates</h2>
            <div className={fieldCls('car')}><label className="label" htmlFor="rq-car">Car</label>
              <select className="select" id="rq-car" data-testid="request-car" value={d.car} onChange={(e) => { const v = e.target.value; const c = cars[v]; setD((x) => (c && !c.ownerLocation ? noOwnerPlace({ ...x, car: v }) : { ...x, car: v })); setErrors((er) => { const n = { ...er }; delete n.car; return n; }); }} {...aria('car', 'rq-car', !!option && !option.yearConfirmed)}>
                <option value="">Choose a car</option>{p.options.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
              </select>{option && !option.yearConfirmed && <p className="hint" id="rq-car-hint">Year confirmed when you book.</p>}{errEl('car', 'rq-car')}</div>
            {car?.isSample && <SampleMatch vehicleId={car.vehicleId} name={[car.year, car.name].filter(Boolean).join(' ')} from={d.from} to={d.to} tf={d.tf} tt={d.tt}
              onSwitch={(slug) => { setD((x) => (cars[slug] && !cars[slug]!.ownerLocation ? noOwnerPlace({ ...x, car: slug }) : { ...x, car: slug })); setErrors((er) => { const n = { ...er }; delete n.car; return n; }); }} />}
            <div className={fieldCls('dates')}>
              <span className="label">Pickup and return dates</span>
              <p className="hint">Tap the pickup date, then the return date. Hatched days are already booked. One booking covers up to {p.tokens.maxDays} days.</p>
              <div className="req__cal"><Calendar months={2} min={today} today={today} maxDays={p.rules.maxDays} blocks={blocks} from={d.from} to={d.to} onChange={(v) => { set('from', v.from); set('to', v.to); }} /></div>
              <p className="error" role="alert">{err('dates') ?? ''}</p>
            </div>
            <div className="field-row"><TimeSelect id="rq-tf" label="Pickup time" value={d.tf} onChange={(v) => set('tf', v)} /><TimeSelect id="rq-tt" label="Return time" value={d.tt} onChange={(v) => set('tt', v)} /></div>
            <p className="hint">Any time, day or night, with at least {p.tokens.notice}’ notice. Each car needs {p.tokens.turnaround} between bookings, so a day next to another booking may only be free for part of it.</p>
            {renderPlace('pickup')}
            {renderPlace('return')}
            <div className="req__nav"><span></span><button type="button" className="btn btn--primary btn--lg" onClick={() => { if (validate(1)) void askGate('request', () => { fromGate(); show(2); }); }}>Continue to driver details</button></div>
          </section>

          <section data-step="2" data-guide="book-step-2" className="req__step stack-lg" aria-labelledby="rs2" hidden={step !== 2} onBlur={() => cap.capture({ name: `${d.first} ${d.last}`.trim(), email: d.email, phone: d.phone })}>
            <h2 className="d3" id="rs2" tabIndex={-1}>The driver</h2>
            {profile && (fromProfile.length > 0 || profileNotes.length > 0) && <div className="alert alert--info" role="note" data-testid="rq-from-profile">
              <span className="alert__title">Filled in from your profile</span>
              <span>Check each detail and change anything that is out of date. <Link prefetch={false} className="link" href="/account/profile">Your profile</Link></span>
              {profileNotes.map((n) => <span key={n.key} className="small" data-testid={`rq-stale-${n.key}`}><b>To update:</b> {n.message}</span>)}
            </div>}
            <div className="field-row">
              <div className={fieldCls('first')}><label className="label" htmlFor="rq-first">First name</label><input className="input" id="rq-first" autoComplete="given-name" value={d.first} onChange={(e) => set('first', e.target.value)} {...aria('first', 'rq-first')} />{errEl('first', 'rq-first')}</div>
              <div className={fieldCls('last')}><label className="label" htmlFor="rq-last">Last name</label><input className="input" id="rq-last" autoComplete="family-name" value={d.last} onChange={(e) => set('last', e.target.value)} {...aria('last', 'rq-last')} />{errEl('last', 'rq-last')}</div>
            </div>
            <div className="field-row">
              <div className={fieldCls('email')}><label className="label" htmlFor="rq-email">Email{emailOptional && <> <span className="opt">optional</span></>}</label><input className="input" id="rq-email" type="email" autoComplete="email" value={d.email} onChange={(e) => set('email', e.target.value)} {...aria('email', 'rq-email', true)} /><p className="hint" id="rq-email-hint">{emailOptional ? 'We send the confirmed price here. You can also add it before you pay.' : 'We send the confirmed price here.'}</p>{errEl('email', 'rq-email')}</div>
              {gateRequest && gatePh && !editPhone && d.phone === formatPhone(gatePh)
                ? <div className="field" data-testid="rq-phone-given"><span className="label">Mobile number</span><p><span className="num">{d.phone}</span> <button type="button" className="link small" onClick={() => setEditPhone(true)}>Change</button></p></div>
                : <div className={fieldCls('phone')}><label className="label" htmlFor="rq-phone">Mobile number</label><input className="input" id="rq-phone" type="tel" autoComplete="tel" value={d.phone} onChange={(e) => set('phone', e.target.value)} {...aria('phone', 'rq-phone', true)} /><p className="hint" id="rq-phone-hint">For questions about this request only.</p>{errEl('phone', 'rq-phone')}</div>}
            </div>
            <CaptureNote reply={cap.reply} />
            <SavedAsYouType />
            <ChannelChoice name="rq-channel" value={channel} onChange={(c) => set('notifyChannel', c)} hint={channelHint} testId="rq-channel" />
            {renderDob({ prefix: 'rq-dob', y: d.dobY, m: d.dobM, dd: d.dobD, k: 'dob', onChange: (part, v) => set(part, v) })}
            <p className="hint">Drivers must be {p.tokens.minAge} or older at pickup. Age sets the young driver fee.</p>
            <div className={fieldCls('drivers')}>
              <span className="label" id="rq-add-l">Additional drivers</span>
              <p className="hint">{p.tokens.addDrvPct} of the car’s daily rate, a day, for each one. Each one needs a {p.tokens.licence} licence and signs the agreement.</p>
              <div className="qty">
                <button type="button" aria-label="Fewer additional drivers" aria-describedby="rq-drivers-hint" disabled={!d.drivers.length} onClick={() => set('drivers', removeLastDriver(d.drivers))}>−</button>
                <output aria-labelledby="rq-add-l">{d.drivers.length}</output>
                <button type="button" aria-label="More additional drivers" aria-describedby="rq-drivers-hint" data-testid="rq-add-driver" disabled={d.drivers.length >= p.rules.maxAdditional} onClick={() => { set('drivers', addDriver(d.drivers, p.rules.maxAdditional)); setFocusDriver(d.drivers.length); }}>+</button>
              </div>
              <p className="hint" id="rq-drivers-hint" data-testid="rq-drivers-hint">{stepperHint(d.drivers.length, p.rules.maxAdditional)}</p>
              <p className="error" role="alert">{err('drivers') ?? ''}</p>
            </div>
            {onFile.length > 0 && d.drivers.length < p.rules.maxAdditional && <p className="small" data-testid="rq-drivers-on-file">Drivers on your profile:{' '}
              {onFile.map((x) => <button key={x.full_name} type="button" className="btn btn--quiet btn--sm" onClick={() => set('drivers', [...d.drivers, driverRow(x)])}>Add {x.full_name}</button>)}</p>}
            {d.drivers.map((x, i) => {
              const upd = (k: keyof typeof x, v: string) => { const n = d.drivers.slice(); n[i] = { ...x, [k]: v }; set('drivers', n); setErrors((e) => { const c = { ...e }; for (const kk of Object.keys(c)) if (kk.startsWith(`drivers.${i}.`)) delete c[kk]; return c; }); };
              return (
                <fieldset className="ui-group stack" key={i}><legend className="label">Additional driver {i + 1}</legend>
                  <div className="field-row">
                    <div className={fieldCls(`drivers.${i}.name`)}><label className="label" htmlFor={`rq-ad${i}-first`}>First name</label><input className="input" id={`rq-ad${i}-first`} autoFocus={focusDriver === i} value={x.first} onChange={(e) => upd('first', e.target.value)} {...aria(`drivers.${i}.name`, `rq-ad${i}-first`)} />{errEl(`drivers.${i}.name`, `rq-ad${i}-first`)}</div>
                    <div className="field"><label className="label" htmlFor={`rq-ad${i}-last`}>Last name</label><input className="input" id={`rq-ad${i}-last`} value={x.last} onChange={(e) => upd('last', e.target.value)} /></div>
                  </div>
                  <div className={fieldCls(`drivers.${i}.email`)}><label className="label" htmlFor={`rq-ad${i}-email`}>Email</label><input className="input" id={`rq-ad${i}-email`} type="email" value={x.email} onChange={(e) => upd('email', e.target.value)} {...aria(`drivers.${i}.email`, `rq-ad${i}-email`)} />{errEl(`drivers.${i}.email`, `rq-ad${i}-email`)}</div>
                  {renderDob({ prefix: `rq-ad${i}-dob`, y: x.dobY, m: x.dobM, dd: x.dobD, k: `drivers.${i}.dob`, onChange: (part, v) => upd(part, v) })}
                </fieldset>
              );
            })}
            <div className="field"><label className="label" htmlFor="rq-heard">How did you hear about us? <span className="opt">optional</span></label>
              <select className="select" id="rq-heard" value={d.heardAbout} onChange={(e) => set('heardAbout', e.target.value as RequestData['heardAbout'])} data-testid="rq-heard">
                <option value="">Choose one</option>{HEARD_ABOUT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></div>
            <ReferrerPicker value={d.referrer} chosen={d.referrerKey} onChange={(text, key) => { set('referrer', text); set('referrerKey', key); }} />
            <div className="req__nav"><button type="button" className="btn btn--ghost" onClick={() => show(1)}>Back</button><button type="button" className="btn btn--primary btn--lg" onClick={() => { if (validate(2)) show(3); }}>Continue to licence</button></div>
          </section>

          <section data-step="3" data-guide="book-step-3" className="req__step stack-lg" aria-labelledby="rs3" hidden={step !== 3}>
            <h2 className="d3" id="rs3" tabIndex={-1}>Licence and coverage</h2>
            {profile && (profile.licence || profile.address) && <p className="small" data-testid="rq-licence-on-file">
              {profile.licence && <>Licence on your profile: {licenceWords(profile.licence)}.{profileNotes.some((n) => n.key === 'licence') ? <b> Update it before pickup.</b> : null} </>}
              {profile.address && <>Home address: {addressWords(profile.address)}.</>}</p>}
            <fieldset className={fieldCls('licClass')}><legend className="label">Licence class</legend>
              <div className="seg">
                {[...p.rules.licenceClasses].sort().map((c) => <label key={c}><input type="radio" name="licClass" value={c} checked={d.licClass === c} onChange={() => set('licClass', c)} />Ontario {c}</label>)}
                {p.rules.otherLicence && <label><input type="radio" name="licClass" value="other" checked={d.licClass === 'other'} onChange={() => set('licClass', 'other')} />Something else</label>}
              </div>
              <p className="hint">Licences from outside Ontario are reviewed by a person before we confirm. No photos yet: we ask for your licence after you approve the price.</p><p className="error" role="alert">{err('licClass') ?? ''}</p>
            </fieldset>
            {d.licClass === 'other' && (
              <div className={fieldCls('licIssuer')}><label className="label" htmlFor="rq-issuer">Where was it issued?</label><input className="input" id="rq-issuer" value={d.licIssuer} onChange={(e) => set('licIssuer', e.target.value)} placeholder="Quebec, New York, United Kingdom" {...aria('licIssuer', 'rq-issuer')} />{errEl('licIssuer', 'rq-issuer')}</div>
            )}
            {car?.insuranceIncluded ? (
              <div className="alert alert--ok" data-testid="coverage-included-step"><span className="alert__title">Insurance included</span>
                <span>This car comes with its insurance: no personal auto policy, OPCF 27 or credit card coverage needed.{car.noCreditCard ? ' No credit card needed either: a debit card in your name is accepted.' : ''}</span></div>
            ) : (
            <fieldset className={fieldCls('coverage')}><legend className="label">How will the car be covered?</legend><InfoTip k="coverage" topic="the coverage options" testId="info-coverage" />
              <p className="hint">Liability coverage is included. This is about damage to the car. You can change your choice any time before pickup.</p>
              <div className="stack">
                {(car?.planOffered === false ? (['1', '2'] as const) : (['1', '2', '3'] as const)).map((v) => (
                  <label className="option" key={v}><input type="radio" name="coverage" value={v} checked={d.coverage === v} onChange={() => set('coverage', v)} />
                    <span className="option__title">{covText[v]!.replace(', priced in your offer', '')}</span>
                    <span className="option__body">{v === '1' ? 'You will send the policy page or an insurer letter showing OPCF 27.' : v === '2' ? <>You will pay with that card and send its benefits certificate. Most cards stop at a car priced $65,000 or $85,000. <a className="link" href="/credit-card-rental-coverage" target="_blank" rel="noopener" data-testid="coverage-cards-link">Which cards include it<span className="vh"> (opens in a new tab)</span></a></> : 'Priced in your offer, for your car and the driver’s age. We send the Protection Plan’s terms before you buy.'}</span></label>
                ))}
              </div>{car?.planOffered === false && <p className="hint" data-testid="coverage-plan-not-offered">The Protection Plan covers up to $50,000, so it is not offered for this car: choose your own policy with OPCF 27, or credit card coverage.</p>}<p className="error" role="alert">{err('coverage') ?? ''}</p>
              {d.coverage === '2' && (
                <div className="stack" data-testid="coverage-card-check">
                  <div className={fieldCls('coverageCard')}><label className="label" htmlFor="rq-card">Which credit card will you pay with?</label>
                    <select className="input" id="rq-card" value={d.coverageCard} onChange={(e) => set('coverageCard', e.target.value)} data-testid="coverage-card-select" {...aria('coverageCard', 'rq-card')}>
                      <option value="">{cardList === null ? 'Loading the cards' : 'Choose your card'}</option>{(cardList ?? []).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
                    <p className="hint">Not on the list? Then credit card coverage cannot be used: choose OPCF 27 or the Protection Plan.</p>{errEl('coverageCard', 'rq-card')}</div>
                  {cardCheck && <p className={`alert ${cardCheck.result === 'covered' ? 'alert--ok' : 'alert--error'}`} role="status" data-testid="coverage-card-result"><span>{cardCheck.result === 'covered' ? cardCheck.message : `${cardCheck.message} Credit card coverage needs a card on our list that covers this car: choose OPCF 27 on your own auto policy, or the Protection Plan.`}</span></p>}
                  <label className={`check ${fieldCls('coverageCardAck')}`}><input type="checkbox" checked={d.coverageCardAck} onChange={(e) => set('coverageCardAck', e.target.checked)} data-testid="coverage-card-ack" /> <span>{CARD_ACK}</span></label>{errEl('coverageCardAck', 'rq-card-ack')}
                </div>)}
              {d.coverage === '1' && <><label className={`check ${fieldCls('opcfAck')}`}><input type="checkbox" checked={d.opcfAck} onChange={(e) => set('opcfAck', e.target.checked)} data-testid="coverage-opcf-ack" /> <span>{OPCF_ACK}</span></label>{errEl('opcfAck', 'rq-opcf-ack')}</>}
              {p.affiliate && <AffiliateNote name={p.affiliate} placement="booking_step" />}
            </fieldset>
            )}
            <fieldset className={fieldCls('bookingType')}><legend className="label">Booking type</legend><InfoTip k="cancellation" topic="the cancellation rules" />
              <div className="stack">
                <label className="option"><input type="radio" name="bookingType" value="standard" checked={bookingType === 'standard'} onChange={() => set('bookingType', 'standard')} /><span className="option__title">Standard</span><span className="option__body">Cancel {p.tokens.cEarly} hours or more before pickup for {p.tokens.c2} back. <Link className="link" href="/cancellation-policy">All tiers</Link>.</span></label>
                <label className="option"><input type="radio" name="bookingType" value="non_refundable" disabled={!nonRefOk} checked={bookingType === 'non_refundable'} onChange={() => set('bookingType', 'non_refundable')} /><span className="option__title">Non-refundable, {p.tokens.nonRef} off the rental charge</span><span className="option__body">{nonRefOk ? 'Cheaper, but no refund if you cancel, miss pickup or return early.' : `Only when you book at least ${p.rules.nonRefMinDays} days before pickup.`}</span></label>
              </div>
              <p className="error" role="alert">{err('bookingType') ?? ''}</p>
            </fieldset>
            <div className={fieldCls('notes')}><label className="label" htmlFor="rq-notes">Anything we should know? <span className="opt">optional</span></label><textarea className="textarea" id="rq-notes" maxLength={p.rules.noteMax} value={d.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Flight number, a trip outside Ontario, a pet coming along" aria-describedby="rq-notes-hint" /><p className="hint" id="rq-notes-hint">Trips outside Ontario and pets need our approval first, so mention them here.</p>{errEl('notes', 'rq-notes')}</div>
            <div className="req__nav"><button type="button" className="btn btn--ghost" onClick={() => show(2)}>Back</button><button type="button" className="btn btn--primary btn--lg" onClick={() => { if (validate(3)) show(4); }}>Continue to add-ons</button></div>
          </section>

          <section data-step="4" data-guide="book-step-4" className="req__step stack-lg" aria-labelledby="rs4" hidden={step !== 4}>
            <h2 className="d3" id="rs4" tabIndex={-1}>Add-ons</h2>
            <p className="hint">Optional extras for your trip. The estimate shows the price as you choose. Anything that needs our confirmation is confirmed in your offer.</p>
            <div className={fieldCls('addons')}>{!car ? <p className="muted">Choose a car first.</p> : <AddonPicker idPrefix="rq" options={addonOptions} value={d.addons} onChange={(v) => set('addons', v)} />}
              <p className="error" role="alert">{err('addons') ?? ''}</p></div>
            {game.card(4)}
            <div className="req__nav"><button type="button" className="btn btn--ghost" onClick={() => show(3)}>Back</button><button type="button" className="btn btn--primary btn--lg" onClick={() => { if (validate(4)) show(5); }}>Review request</button></div>
          </section>

          <section data-step="5" data-guide="book-step-5" className="req__step stack-lg" aria-labelledby="rs5" hidden={step !== 5}>
            <h2 className="d3" id="rs5" tabIndex={-1}>Check it and send</h2>
            <table className="spec req__review"><tbody>
              {reviewRows.map(([k, v, n]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td><td><button type="button" className="link small" onClick={() => show(n)}>Edit<span className="vh"> {k}</span></button></td></tr>)}
            </tbody></table>
            {game.card(5)}
            <div className={fieldCls('promo')}>
              <label className="label" htmlFor="rq-promo">Promo code <span className="opt">optional</span></label>
              <input className="input" id="rq-promo" name="promo" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} value={d.promo}
                onChange={(e) => set('promo', e.target.value.toUpperCase().replace(/\s+/g, ''))} aria-describedby="rq-promo-hint" data-testid="promo-code" />
              <p className="hint" id="rq-promo-hint" role="status" data-testid="promo-status">{!d.promo ? 'One code per booking. It comes off the rental charge.' : !q ? '' : q.promo?.applied
                ? `Code ${q.promo.code} applied: ${money(-(q.lines.find((l) => l.charge_type === 'promo_discount')?.amount_cents ?? 0), { cents: true })} off the rental charge.`
                : q.promo?.problem ?? ''}</p>
              {errEl('promo', 'rq-promo')}
              {/* r40 (2423): the renter's saved discounts, one tap fills the box (the quote checks it as for a typed code) */}
              {(account?.discounts?.length ?? 0) > 0 && (
                <fieldset className="stack" style={{ gap: 'var(--s-1)', border: 0, padding: 0, margin: 'var(--s-2) 0 0' }} data-testid="saved-discounts">
                  <legend className="small"><b>Use a saved discount</b></legend>
                  <div className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
                    {account!.discounts!.map((c) => (
                      <button key={c.code} type="button" className={`btn btn--sm ${d.promo === c.code ? 'btn--primary' : 'btn--ghost'}`} aria-pressed={d.promo === c.code}
                        onClick={() => set('promo', d.promo === c.code ? '' : c.code)} data-testid={`saved-discount-${c.code}`}>
                        {c.code}: {c.what}{c.days_left !== null && c.days_left < 30 ? ` (${c.days_left === 0 ? 'ends today' : `${c.days_left} ${c.days_left === 1 ? 'day' : 'days'} left`})` : ''}
                      </button>))}
                  </div>
                </fieldset>
              )}
            </div>
            {instant ? <div className="alert" data-testid="rq-instant-what"><span className="alert__title">What Book instantly does</span><span>The car is yours at the website price as soon as you sign and pay{account?.cardsOn === false ? ' by Interac e-Transfer (card payments are paused; we confirm when we see it)' : ''}. If it cannot be booked at once (taken a moment ago, or your licence is not on file), it comes to us as a request with no charge, and we reply with a pay link or an offer.</span></div> : <div className="alert"><span className="alert__title">What sending this does</span><span>It asks us to check the car and price. It does not book or hold the car, and it takes no payment. The price you see is an estimate and may go up or down. A salesperson contacts you and sends the final price as an offer that stays open for {p.tokens.offerHours} hours. The car is booked only when you approve, sign and pay. If someone else pays for the same car and dates first, we tell you and offer another car or other dates.</span></div>}
            <div className={fieldCls('agree')}>
              <label className="check"><input type="checkbox" name="agree" checked={d.agree} onChange={(e) => set('agree', e.target.checked)} aria-invalid={err('agree') ? true : undefined} aria-describedby={err('agree') ? 'rq-agree-err' : undefined} /><span>{p.agreeLine.replace(/Terms of use and Privacy policy\.$/, '')}<Link className="link" href="/terms">Terms of use</Link> and <Link className="link" href="/privacy">Privacy policy</Link>.</span></label>
              <p className="error" role="alert" id="rq-agree-err">{err('agree') ?? ''}</p>
            </div>
            <Turnstile action="booking_request" />
            <BookChoice idPrefix="rq" value={instant ? 'instant' : 'request'} onChange={setHow} canBookNow={!!account?.canBookNow} cardsOn={account?.cardsOn !== false} carOk={!car?.isSample} />
            <div className="req__nav"><button type="button" className="btn btn--ghost" onClick={() => show(4)}>Back</button><button type="submit" data-guide="book-submit" className="btn btn--primary btn--lg" disabled={sending} data-testid={instant ? 'rq-book-now' : 'rq-send'}>{sending ? 'Sending' : instant ? 'Book instantly' : 'Send request (not a booking)'}</button></div>
            <p className="small muted">{instant ? `Next you sign and pay${account?.cardsOn === false ? ' by Interac e-Transfer' : ''}; the car is confirmed at the website price. If it cannot be booked at once, it goes to us as a request with no charge.` : 'No payment now. No card needed. This sends a request, not a booking.'}</p>
          </section>
        </form>
        {gateDialog}

        <aside className="req__side" aria-label="Your request">
          <details className="req__sum" open={sumOpen} onToggle={(e) => setSumOpen((e.target as HTMLDetailsElement).open)}>
            <summary><span className="d4">Your request <small className="muted">(estimate)</small></span><b className="num">{q && haveDates ? money(q.total_cents, { cents: true }) : car ? `From ${money(car.from)} a day` : option ? `From ${money(option.from)} a day` : ''}</b></summary>
            <div className="req__car">
              {car ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {car.cover && <img src={photoUrl(car.cover.path)} alt="" width={1800} height={1200} loading="lazy" />}
                  <div><b>{[car.year, car.name].filter(Boolean).join(' ')}</b><span className="small muted">{car.trim}</span></div>
                </>
              ) : option ? <div><b>{option.label.replace(/, from \$[\d,.]+ a day$/, '')}</b></div> : <p className="muted">Choose a car to see the estimate.</p>}
            </div>
            {!instant && <RequestNotice variant="line" testId="rq-side-notice" />}
            {car && <Estimate q={q} error={qErr} loading={loading} from={haveDates ? d.from : ''} to={haveDates ? d.to : ''} tf={d.tf} tt={d.tt} hst={p.tokens.hst} maxDays={p.rules.maxDays}
              rates={{ daily: car.daily, weekend: car.weekend, weekly: car.weekly, monthly: car.monthly, multi: car.multi ?? null }} labels={p.tokens} problem={problem} coverageChosen={d.coverage === '3' && !car.insuranceIncluded} />}
          </details>
        </aside>
      </div>
      {game.popup}
      <StuckHelp active={step === 4 || step === 5} stepKey={step} phone={p.phone ?? null} />
    </div>
  );
}

export { dobIso };
