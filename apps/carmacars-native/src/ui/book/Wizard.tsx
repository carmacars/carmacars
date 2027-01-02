import { useEffect, useMemo, useRef, useState } from 'react';
import { SearchList } from '@/ui/search-list';
import { KIOSK } from '@/logic/book/web';
import { Animated, Easing, Linking, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Stack, useRouter } from 'expo-router';
import { forgetLoaded, reloadAllLoaded, useApp, useLoad } from '@/app-state';
import { PullActions } from '@/ui/screen/pull-actions';
import { torontoDay } from '@/logic/format';
import { addDays, clock, longDate, MONTHS } from '@/logic/book/dates';
import { emptyRequest, fromLink, requestKey, type Driver, type RequestForm } from '@/logic/book/form';
import { addDriver, addonsFromQuery, ageOn, CHANNELS, CHANNEL_HINT, CHANNEL_LABEL, bookingTypeFor, nonRefAllowed, noOwnerPlace, pickAsk, PLAN_AGE, planAges, TYPE, TYPE_CODE, typeLine, typeProblem, type TypePrice, quoteOptions, removeLastDriver, stepOfKey, stepperHint, STEPS, unpricedLabel, WIZ, INSURANCE_COMPANIES,
  type BookHow, type BookResponses, type Channel, type Place } from '@/logic/book/web';
import { COLOR } from '@/shared';
import { color, font, lift, radius, space, textSize, type } from '@/theme';
import { Busy, Button, Check, Failed, Field, Notice, useReducedMotion, Wrap } from '@/ui/kit';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { AddonList, BookChoice, Calendar, Chevron, Choice, Estimate, RequestNotice, Sheet, TimeSelect, Tween } from './parts';
import { img } from './img';
import { EDGE, GAP, IconTile, RAISED } from '@/ui/look';
import { Icon, type IconName } from '@/ui/icons';
import { useKiosk } from '../kiosk/context';
import { Over } from '../kiosk/Over';
import { AddressField } from './AddressField';
import { clearDraft, readDraft, writeDraft } from './draft';
import { keepLast } from './last';
import { PlanCovers } from '@/ui/renter/plan-covers';
import { useBookingGame } from './games/BookingGame';
import { memory as gameMemory } from './games/memory';

// Request to book (/book, /book/[slug]): the website's RequestWizard, step by step in its words (wizard-copy.ts): five steps,
// kept on the phone as it is filled (and on the server for a signed-in renter, so another device carries on), each step
// checked by the server with the website's own rules (book.check), the estimate from public.quote_booking (book.quote),
// then one request.submit with an idempotency key. No card and no payment at this step; the licence is optional (REQ-697).
type Wiz = BookResponses['book.wizard'];
type Quote = BookResponses['book.quote'];
type Prefill = NonNullable<BookResponses['book.prefill']>;
type Errors = Record<string, string>;
const LAST = STEPS.length;
const REVIEW_ICON: Record<string, IconName> = { [WIZ.rows.car]: 'car', [WIZ.rows.pickup]: 'pin', [WIZ.rows.ret]: 'calendar', [WIZ.rows.driver]: 'user', [WIZ.rows.contact]: 'phone', [WIZ.rows.messages]: 'chat', [WIZ.rows.drivers]: 'user', [WIZ.rows.licence]: 'file', [WIZ.rows.coverage]: 'shield', [WIZ.rows.card]: 'wallet', [WIZ.rows.type]: 'tag', [WIZ.rows.addons]: 'plus' };
export type WizardParams = { slug?: string; from?: string; to?: string; tf?: string; tt?: string; how?: string; deliver?: string; collect?: string; addons?: string; promo?: string; cover?: string; /** REQ-1515: the type the car is picked for */ type?: string };

export function RequestWizard({ params }: { params: WizardParams }) {
  const low = useSafeAreaInsets().bottom;
  const { api, session, open: openLink } = useApp();
  // REQ-1306: the same form on the customer tablet: nobody's account, answers in memory, sent with the tablet's own token
  const kiosk = useKiosk();
  const open = kiosk ? kiosk.read : openLink;
  const router = useRouter();
  const bot = useBotCheck();
  const reduce = useReducedMotion();
  const today = torontoDay();
  const [d, setD] = useState<RequestForm>(() => emptyRequest(params.slug ?? ''));
  const [step, setStep] = useState(1);
  const [errors, setErrors] = useState<Errors>({});
  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const [saved, setSaved] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState('');
  const [how, setHow] = useState<BookHow>(params.how === 'instant' ? 'instant' : 'request');
  const [sheet, setSheet] = useState<'' | 'car' | 'dobM' | 'heard' | 'card' | 'pickupAirport' | 'returnAirport' | 'sum' | `d${number}`>('');
  const [stuck, setStuck] = useState<'' | 'shown' | 'closed'>('');
  const key = useRef(requestKey(Crypto.randomUUID()));
  const scroll = useRef<ScrollViewInstance>(null);
  const inFlight = useRef(false);
  const noAnswer = useRef(false);
  const [waiting, setWaiting] = useState(false);
  const waitingRef = useRef(false);
  const again = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => again.current(), 8000);
    return () => clearInterval(t);
  }, [waiting]);
  const slide = useRef(new Animated.Value(0)).current;

  // the form's car, its free days, the rules and the words (the same wizardProps as the website's page)
  const wiz = useLoad<Wiz>(`book.wizard:${d.car}`, () => api.call('book.wizard', { query: { car: d.car || undefined } }));
  const [w, setW] = useState<Wiz | null>(null);
  useEffect(() => { if (wiz.data) setW(wiz.data); }, [wiz.data]);
  const car = w?.car && w.car.slug === d.car ? w.car : null;
  const option = w?.options.find((o) => o.slug === d.car) ?? null;
  useEffect(() => { if (car && !car.ownerLocation) setD((x) => noOwnerPlace(x)); }, [car]);

  // start: the link's car and dates win over a draft for another car or other dates; else the phone's draft, else the server's
  useEffect(() => {
    let live = true;
    void (async () => {
      const link: Partial<RequestForm> = fromLink(params, today);
      if (params.slug) link.category = '';
      else if (params.type && TYPE_CODE.test(params.type)) { link.category = params.type; link.car = ''; }
      if (params.addons) link.addons = addonsFromQuery(params.addons);
      // the code a discount game gave on this phone, when the link has none (the website's cc_game code)
      if (!link.promo && !kiosk) { const g = (await gameMemory()).code; if (g && /^[A-Z0-9-]{3,40}$/.test(g)) link.promo = g; }
      const local = kiosk ? kiosk.answers.current : await readDraft();
      const fresh = !!local && ((!!params.slug && local.data.car !== params.slug) || (!!link.category && link.category !== local.data.category) || (!!link.from && link.from !== local.data.from));
      // a link to another car or other dates starts at step 1 with everything typed kept (the extras belong to the car)
      let base: RequestForm | null = local ? { ...emptyRequest(), ...local.data, ...(params.slug && local.data.car !== params.slug ? { addons: [] } : {}) } : null;
      let st = local && !fresh ? local.step : 1;
      if (local?.key && !fresh) key.current = local.key;
      if (!base && session && !fresh) {
        const r = await api.call('book.draft');
        if (r.ok && r.data) { base = { ...emptyRequest(), ...(r.data.data as Partial<RequestForm>) }; st = r.data.step; }
      }
      if (!live) return;
      const next = { ...(base ?? emptyRequest(params.slug ?? '')), ...(params.slug ? { car: params.slug } : {}), ...link };
      if (next.from && next.from < today) { next.from = ''; next.to = ''; }
      setD(next); setStep(fresh || !base ? 1 : Math.min(Math.max(st, 1), LAST)); setRestored(!!base && !kiosk); setReady(true);
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the tablet's draft on the server, so a request started and not sent reaches the In person page
  const saveShop = async () => {
    const a = kiosk?.answers.current;
    if (!kiosk || !a) return;
    const r = await api.call('kiosk.draft', { body: { kiosk: kiosk.token, data: a.data as never, step: a.step, token: a.token ?? undefined } });
    if (r.ok && kiosk.answers.current) { kiosk.answers.current = { ...kiosk.answers.current, token: r.data.token, draftId: r.data.draftId }; setSaved(true); }
  };

  // autosave: the phone at once, the server (signed in) after a pause
  useEffect(() => {
    if (!ready) return;
    if (kiosk) {
      kiosk.touch();
      kiosk.answers.current = { ...kiosk.answers.current, data: d, step, key: key.current, at: Date.now() };
      const t = setTimeout(() => { if (!inFlight.current) void saveShop(); }, 800);
      return () => clearTimeout(t);
    }
    void writeDraft({ data: d, step, key: key.current, at: Date.now() });
    if (!session) { setSaved(true); return; }
    const t = setTimeout(() => { void api.call('book.draftSave', { body: { data: d as never, step } }).then(() => setSaved(true)); }, 800);
    return () => clearTimeout(t);
  }, [d, step, ready, session, api]); // eslint-disable-line react-hooks/exhaustive-deps

  // a signed-in renter's account and profile fill the empty fields (only empty ones: what was typed wins)
  const [pre, setPre] = useState<Prefill | null>(null);
  useEffect(() => {
    if (!ready || !session) return;
    let live = true;
    void api.call('book.prefill', { body: { data: d as never } }).then((r) => {
      if (!live || !r.ok || !r.data) return;
      setPre(r.data);
      const filled = r.data.data as Partial<RequestForm>;
      setD((x) => {
        const n = { ...x };
        for (const [k, v] of Object.entries(filled)) { const cur = (x as unknown as Record<string, unknown>)[k]; if ((cur === '' || cur === undefined) && v !== '' && v !== undefined) (n as unknown as Record<string, unknown>)[k] = v; }
        return n;
      });
    });
    return () => { live = false; };
  }, [ready, session, step]); // eslint-disable-line react-hooks/exhaustive-deps

  const rules = w?.rules;
  const T = w?.tokens ?? {};
  const nonRefOk = nonRefAllowed(d.from, today, rules?.nonRefMinDays);
  // REQ-1442: an insurance replacement shows no price and takes no discount
  const noPrice = d.coverage === '5';
  const planOk = planAges(d, d.from || today);
  const bookingType = bookingTypeFor(d.coverage, d.bookingType, d.from, today, rules?.nonRefMinDays);
  const haveDates = !!(car && d.from && d.to);
  // 1202: the Protection Plan's price from a RentalCover quote for this renter and these dates, once their details are in
  // (the website's checkoutCoverQuote, on the server); its id goes with the price check, null keeps the table price
  const coverKey = car && d.coverage === '3' && planOk && car.planOffered !== false && d.from && d.to && d.first.trim() && d.last.trim() && d.email.includes('@') && d.dobY.length === 4 && d.dobM && d.dobD
    ? JSON.stringify([car.vehicleId, d.from, d.to, d.tf, d.tt, d.first.trim(), d.last.trim(), d.email.trim(), d.dobY, d.dobM, d.dobD]) : '';
  const [coverAsked, setCoverAsked] = useState<{ key: string; id: string | null }>({ key: '', id: null });
  useEffect(() => {
    if (!coverKey || !car) return;
    let live = true;
    const t = setTimeout(() => {
      void api.call('book.coverQuote', { body: { vehicleId: car.vehicleId, from: d.from, to: d.to, tf: d.tf, tt: d.tt, first: d.first, last: d.last, email: d.email, dobY: d.dobY, dobM: d.dobM, dobD: d.dobD } })
        .then((r) => { if (live) setCoverAsked({ key: coverKey, id: r.ok ? r.data.id : null }); });
    }, 600);
    return () => { live = false; clearTimeout(t); };
  }, [coverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const coverQuote = coverKey && coverAsked.key === coverKey ? coverAsked.id : null;
  const options = useMemo(() => quoteOptions(d, { todayIso: today, bookingType, coverQuote }), [d, today, bookingType, coverQuote]);
  // REQ-1515: our pick for the type, asked again when the dates, the drivers or the delivery change, and after a refusal
  const byType = (d.category && w?.types?.find((t) => t.code === d.category)) || null;
  const [pickTry, setPickTry] = useState(0);
  const ask = byType && ready ? pickAsk({ category: d.category, from: d.from, to: d.to, tf: d.tf, tt: d.tt, options }) : null;
  const picked = useLoad<TypePrice[]>(ask ? `book.types:${pickTry}:${JSON.stringify(ask)}` : null,
    () => api.call('book.types', { body: { type: d.category, options: ask!.options as never, ...(ask!.dates ? { from: d.from, to: d.to, tf: d.tf, tt: d.tt } : {}) } as never }));
  const pick = ask ? picked.data?.find((t) => t.code === d.category) ?? null : null;
  const noPick = !!ask && !pick && !picked.loading && !!picked.error;
  const finding = !!ask && !pick && !noPick;
  const typeIssue = noPick ? TYPE.failed : typeProblem(pick);
  useEffect(() => {
    if (!pick) return;
    const slug = pick.state === 'free' ? pick.slug ?? '' : '';
    setD((x) => (x.category !== pick.code || (x.car === slug && x.pickupAt !== 'owner' && x.returnAt !== 'owner') ? x : noOwnerPlace({ ...x, car: slug })));
    setErrors((e) => { if (!e.car) return e; const n = { ...e }; delete n.car; return n; });
  }, [pick]);
  const quote = useLoad<Quote>(haveDates ? `book.quote:${d.car}:${d.from}:${d.to}:${d.tf}:${d.tt}:${JSON.stringify(options)}` : null,
    () => api.call('book.quote', { body: { car: d.car, from: d.from, to: d.to, tf: d.tf, tt: d.tt, options } }));
  const [q, setQ] = useState<Quote | null>(null);
  useEffect(() => { if (quote.data) setQ(quote.data); if (!haveDates) setQ(null); }, [quote.data, haveDates]);
  // discount games (0081): the offer on the add-ons and review steps; a won code goes in the promo code box
  const qPromo = q?.quote?.promo;
  const promoText = !d.promo ? '' : !q ? 'The price beside the form is being updated.' : qPromo?.applied && q.promoOff ? WIZ.promoApplied(qPromo.code, q.promoOff)
    : qPromo?.problem ? (/expired|no longer active|used up|already been used/.test(qPromo.problem) ? `${qPromo.problem}. You can still send your request without it.` : `${qPromo.problem}. The code stays yours until it expires.`) : '';
  const game = useBookingGame({ off: !!kiosk || noPrice, step, steps: [4, 5], first: d.first, email: d.email, phone: d.phone, promoApplied: !!(d.promo && qPromo?.applied), applied: promoText,
    onCode: (code) => setD((x) => ({ ...x, promo: code })) });
  const addons = useLoad<BookResponses['book.addons']>(car ? `book.addons:${d.car}:${haveDates ? `${d.from}:${d.to}:${d.tf}:${d.tt}` : ''}` : null,
    () => api.call('book.addons', { body: haveDates ? { car: d.car, from: d.from, to: d.to, tf: d.tf, tt: d.tt } : { car: d.car, from: undefined, to: undefined, tf: undefined, tt: undefined } }));
  const cards = useLoad<BookResponses['book.cards']>(d.coverage === '2' ? 'book.cards' : null, () => api.call('book.cards'));
  const cardKey = d.coverage === '2' && d.coverageCard && d.car && d.from && d.to ? `book.cardCheck:${d.coverageCard}|${d.car}|${d.from}|${d.to}` : null;
  const cardCheck = useLoad<BookResponses['book.cardCheck']>(cardKey, () => api.call('book.cardCheck', { body: { car: d.car, from: d.from, to: d.to, card: d.coverageCard } }));
  // referrer search, after a short pause; a newer search wins
  const [refs, setRefs] = useState<BookResponses['book.referrers']>([]);
  const refSeq = useRef(0);
  const refTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // REQ-711: on the pricing steps a renter who stays 90 seconds gets one calm call-us note
  useEffect(() => {
    if (kiosk || (step !== 4 && step !== 5) || stuck === 'closed' || !w?.phone || noPrice) return;
    setStuck((s) => (s === 'shown' ? '' : s));
    const t = setTimeout(() => setStuck('shown'), 90_000);
    return () => clearTimeout(t);
  }, [step, stuck === 'closed', w?.phone, noPrice]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof RequestForm>(k: K, v: RequestForm[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setErrors((e) => { const n = { ...e }; delete n[k as string]; if (k === 'from' || k === 'to') delete n.dates; if (String(k).startsWith('dob')) delete n.dob; return n; });
  };

  if (!w) return wiz.error ? <Failed message={wiz.error} onRetry={wiz.reload} /> : <Busy label="Loading the request form" />;
  if (!ready || !rules) return <Busy label="Loading the request form" />;

  const show = (n: number) => {
    const dir = n < step ? -1 : 1;
    setStep(n);
    scroll.current?.scrollTo({ y: 0, animated: !reduce });
    if (!reduce) { slide.setValue(dir * 32); Animated.timing(slide, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }
  };
  // the website's own check of one step, on the server
  const check = async (n: number): Promise<boolean> => {
    if (byType && (typeIssue || (finding && n === 1))) { noAnswer.current = false; setErrors({ car: typeIssue || TYPE.finding }); if (step !== 1) show(1); return false; }
    setChecking(true);
    const r = await api.call('book.check', { body: { data: { ...d, bookingType } as never, step: n } });
    setChecking(false);
    noAnswer.current = !r.ok && ['offline', 'timeout', 'busy'].includes(r.code);
    if (!r.ok) { setFailure(r.message); return false; }
    const e = { ...r.data.errors };
    if (n === 3 && d.coverage === '2' && cardCheck.data && cardCheck.data.result !== 'covered' && !e.coverageCard && !car?.insuranceIncluded) e.coverageCard = 'This card does not cover this car. Pick another card from the list, or choose OPCF 27 or the Protection Plan.';
    setErrors(e);
    if (Object.keys(e).length) { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); return false; }
    return true;
  };
  const go = async (n: number) => { setFailure(''); if (await check(n)) show(n + 1); };
  // REQ-1171: an insurance replacement is never booked at the website price
  // REQ-1420: never for a car booked by request (an example car, a partner's, or one we do not have yet)
  const carOk = !car?.isSample && option?.instantOk !== false;
  const instant = !kiosk && how === 'instant' && !!pre?.canBookNow && carOk && d.coverage !== '5';
  // two taps in the same moment are one send; with no connection the tablet keeps the request and sends it by itself
  const send = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    kiosk?.hold(true);
    try { await sendNow(); } finally { inFlight.current = false; if (!waitingRef.current) kiosk?.hold(false); }
  };
  const wait = (on: boolean) => { waitingRef.current = on; setWaiting(on); };
  const sendNow = async () => {
    setFailure('');
    for (let n = 1; n <= LAST; n++) if (!(await check(n))) {
      if (kiosk && noAnswer.current) { setFailure(''); wait(true); return; }
      wait(false); if (n !== step) show(n); return;
    }
    // the request goes from a signed-in account in the app; the answers stay on the phone through the sign-in
    if (!session && !kiosk) { router.push('/sign-in' as never); return; }
    setSending(true);
    const token = await bot.ask();
    if (token === null) { setSending(false); wait(false); setFailure(BOT_CHECK_FAILED); return; }
    if (kiosk) {
      if (!kiosk.answers.current?.draftId) await saveShop();
      const k = await api.call('kiosk.submit', { body: { kiosk: kiosk.token, data: { ...d, bookingType } as never, requestKey: key.current, turnstile: token || undefined, draftId: kiosk.answers.current?.draftId ?? undefined } });
      setSending(false);
      if (k.ok) { wait(false); kiosk.sent({ number: k.data.bookingNumber, first: d.first.trim() }); return; }
      if (['offline', 'timeout', 'busy'].includes(k.code)) { wait(true); return; }
      wait(false); refused(k);
      return;
    }
    const r = await api.call('request.submit', { body: { data: { ...d, bookingType } as never, requestKey: key.current, turnstile: token || undefined, bookNow: instant || undefined } });
    setSending(false);
    if (!r.ok) { refused(r); return; }
    const res = r.data as { bookingNumber: string; instant?: boolean; totalCents: number | null };
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    forgetLoaded('trips'); clearDraft();
    keepLast({ number: res.bookingNumber, car: car ? [car.year, car.name].filter(Boolean).join(' ') : '', from: d.from, to: d.to, tf: d.tf, tt: d.tt, deliver: d.pickupAt === 'delivery' || d.pickupAt === 'airport',
      total: q?.quote && d.coverage !== '5' ? q.total : null, deposit: d.coverage === '5' ? null : q?.deposit ?? null, days: q?.quote?.billable_days ?? null, email: d.email, first: d.first, coverage: d.coverage, instantNo: instant && !res.instant });
    // booked at once (a verified repeat renter): straight to Sign and pay
    router.replace((res.instant ? `/trip/${encodeURIComponent(res.bookingNumber)}/sign` : `/book/sent/${encodeURIComponent(res.bookingNumber)}`) as never);
  };
  const refused = (r: { code: string; message: string; fieldErrors?: Errors }) => {
    if (byType) setPickTry((n) => n + 1);   // the car picked may be the one just taken
    const fe = r.fieldErrors ?? {};
    if (Object.keys(fe).length) { const first = Math.min(...Object.keys(fe).map(stepOfKey)); setErrors(Object.fromEntries(Object.entries(fe).filter(([k]) => stepOfKey(k) === first))); show(first); }
    setFailure(r.code === 'offline' || r.code === 'timeout' ? WIZ.offline : r.message);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  };
  again.current = () => { void send(); };
  const startOver = () => { clearDraft(); key.current = requestKey(Crypto.randomUUID()); setD({ ...emptyRequest(d.car), category: d.category }); setErrors({}); setRestored(false); show(1); };

  // REQ-1515: the types first (we pick the car), then every car
  const carRows = [...(w.types ?? []).filter((t) => t.state !== 'none').map((t) => ({ t, o: null, label: typeLine(t, noPrice) })), ...w.options.map((o) => ({ t: null, o, label: noPrice ? unpricedLabel(o.label) : o.label }))];
  const err = (k: string) => errors[k];
  const fee = car ? car.delivery : '';
  const airportName = (code: string) => w.airports.find((a) => a.code === code)?.name ?? '';
  const placeText = (k: Place, addr: string, ap: string, verb: string) => (k === 'delivery' ? `${verb} ${addr || WIZ.place.yourAddress}` : k === 'airport' ? WIZ.place.at(airportName(ap)) : k === 'owner' ? WIZ.place.owner : WIZ.place.ours);
  const covText = WIZ.cov(T.brand ?? '');
  const emailOptional = !!pre?.emailOptional;
  const channel: Channel = (d.notifyChannel || pre?.channel || 'email') as Channel;
  const age = ageOn(d.dobY, d.dobM, d.dobD, d.from || today);
  const carName = car ? [car.year, car.name].filter(Boolean).join(' ') : option ? option.label.replace(/, from \$[\d,.]+ a day$/, '') : '';
  const carWords = byType ? (carName ? TYPE.orSimilar(carName) : TYPE.promise('')) : car?.trim ?? '';
  const pickCar = (slug: string) => { set('car', slug); set('category', ''); };
  const fromDay = (cents: number) => WIZ.fromADay(`$${(cents / 100).toLocaleString('en-CA', { maximumFractionDigits: 2 })}`);
  const promoLine = q?.promoOff && q.quote?.promo?.applied ? WIZ.promoApplied(q.quote.promo.code, q.promoOff) : q?.quote?.promo?.problem ?? '';

  const place = (kind: 'pickup' | 'return') => {
    const k = kind === 'pickup' ? 'pickupAt' : 'returnAt';
    const addrKey = kind === 'pickup' ? 'pickupAddress' : 'returnAddress'; const apKey = kind === 'pickup' ? 'pickupAirport' : 'returnAirport';
    const val = d[k];
    return (
      <View style={s.box}>
        <Text style={s.legend}>{kind === 'pickup' ? WIZ.whereGet : WIZ.whereReturn}</Text>
        <Choice label={noPrice ? WIZ.ours : `${WIZ.ours}  ${WIZ.noCharge}`} body={w.ourAddress ?? WIZ.oursBody} on={val === 'ours'} onPress={() => set(k, 'ours')} />
        {car?.ownerLocation && !byType ? <Choice label={noPrice ? WIZ.owner : `${WIZ.owner}  ${WIZ.noCharge}`} body={WIZ.ownerBody} on={val === 'owner'} onPress={() => set(k, 'owner')} /> : null}
        <Choice label={`${kind === 'pickup' ? WIZ.deliverTo : WIZ.pickFrom}${noPrice ? '' : `  ${WIZ.plusDistance(fee || WIZ.carFee)}`}`} body={kind === 'pickup' ? WIZ.deliverBody : WIZ.pickFromBody} on={val === 'delivery'} onPress={() => set(k, 'delivery')} testID={`rq-${k}-delivery`} />
        {val === 'delivery' ? (
          <AddressField label={`${kind === 'pickup' ? WIZ.deliveryAddress : WIZ.pickupAddress}${kind === 'return' && d.pickupAt === 'delivery' ? ` (${WIZ.optional})` : ''}`} value={d[addrKey]} onChange={(v) => set(addrKey, v)}
            error={err(addrKey)} hint={kind === 'return' && d.pickupAt === 'delivery' ? WIZ.sameAddress : WIZ.typeAddress} testID={`rq-${addrKey}`} />) : null}
        <Choice label={noPrice ? WIZ.airport : `${WIZ.airport}  ${WIZ.plusDistance(fee || WIZ.carFee)}`} body={(noPrice ? WIZ.airportBodyNoPrice : WIZ.airportBody)(w.airports.map((a) => a.name).join(' and '))} on={val === 'airport'} onPress={() => set(k, 'airport')} />
        {err(k) ? <ErrorText text={err(k)!} /> : null}
        {val === 'airport' ? (<>
          <Select label={WIZ.airportLabel} value={airportName(d[apKey]) || WIZ.chooseAirport} onPress={() => setSheet(apKey)} error={err(apKey)} />
          <Text style={[type.small, { marginTop: -space.sm, marginBottom: space.sm }]}>{WIZ.flight}</Text>
          <Sheet open={sheet === apKey} onClose={() => setSheet('')} title={WIZ.airportLabel}>
            <SearchList items={w.airports} find={(a) => `${a.name} ${a.code}`}>{(a) => <Choice label={a.name} on={d[apKey] === a.code} onPress={() => { set(apKey, a.code); setSheet(''); }} />}</SearchList>
          </Sheet>
        </>) : null}
      </View>
    );
  };
  const dob = (id: string, v: { dobY: string; dobM: string; dobD: string }, k: string, onChange: (part: 'dobY' | 'dobM' | 'dobD', val: string) => void) => (
    <View style={s.group}>
      <Text style={s.legend}>{WIZ.dob}</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1.4 }}><Select label={WIZ.month} value={v.dobM ? MONTHS[Number(v.dobM) - 1] ?? WIZ.month : WIZ.month} onPress={() => setSheet(id as never)} /></View>
        <View style={{ flex: 1 }}><Field label={WIZ.day} value={v.dobD} placeholder="DD" keyboardType="number-pad" maxLength={2} onChangeText={(x) => onChange('dobD', x.replace(/\D/g, ''))} autoComplete={id === 'dobM' && !kiosk ? 'birthdate-day' : 'off'} /></View>
        <View style={{ flex: 1.2 }}><Field label={WIZ.year} value={v.dobY} placeholder="YYYY" keyboardType="number-pad" maxLength={4} onChangeText={(x) => onChange('dobY', x.replace(/\D/g, ''))} autoComplete={id === 'dobM' && !kiosk ? 'birthdate-year' : 'off'} /></View>
      </View>
      {err(k) ? <ErrorText text={err(k)!} /> : null}
      <Sheet open={sheet === id} onClose={() => setSheet('')} title={WIZ.month}>
        <SearchList items={MONTHS} find={(m) => `${m} ${MONTHS.indexOf(m) + 1}`}>{(m) => { const i = MONTHS.indexOf(m); return <Choice label={m} on={v.dobM === String(i + 1)} onPress={() => { onChange('dobM', String(i + 1)); setSheet(''); }} />; }}</SearchList>
      </Sheet>
    </View>
  );
  const nav = (back: number | null, label: string, onNext: () => void, testID?: string) => (
    <View>
      {/* why it did not go on, at the button: the field itself can be above the screen */}
      {failure ? <Notice tone="bad" title={WIZ.notSent}>{failure}</Notice>
        : Object.keys(errors).length ? <View testID="rq-missing" accessibilityRole="alert">{[...new Set(Object.values(errors).filter(Boolean))].slice(0, 4).map((x) => <ErrorText key={x} text={x!} />)}</View> : null}
      <View style={s.nav}>
        {back ? <Button label={WIZ.back} variant="ghost" onPress={() => show(back)} /> : null}
        <Button label={label} onPress={onNext} busy={checking || sending} testID={testID} style={{ flex: 1 }} />
      </View>
    </View>
  );
  // REQ-1171: what the renter knows of the claim, when the coverage is an insurance replacement (both coverage layouts)
  const insHits = d.insInsurer.trim().length >= 2 ? INSURANCE_COMPANIES.filter((c) => c.toLowerCase().includes(d.insInsurer.trim().toLowerCase()) && c !== d.insInsurer).slice(0, 4) : [];
  const insurerFields = d.coverage === '5' ? (
    <View testID="coverage-insurer">
      <Field label={WIZ.insInsurer} value={d.insInsurer} onChangeText={(v) => set('insInsurer', v)} maxLength={120} autoCorrect={false} error={err('insInsurer')} testID="coverage-ins-insurer" />
      {insHits.length ? <Wrap style={{ marginTop: -space.sm, marginBottom: space.md }}>{insHits.map((c) => <Pill key={c} label={c} on={false} onPress={() => set('insInsurer', c)} />)}</Wrap> : null}
      <Field label={WIZ.insClaim} value={d.insClaim} onChangeText={(v) => set('insClaim', v)} maxLength={60} autoCorrect={false} testID="coverage-ins-claim" />
      <Field label={WIZ.insAdjuster} value={d.insAdjuster} onChangeText={(v) => set('insAdjuster', v)} maxLength={120} />
      <Field label={WIZ.insAdjPhone} value={d.insAdjPhone} onChangeText={(v) => set('insAdjPhone', v)} maxLength={40} keyboardType="phone-pad" />
      <Field label={WIZ.insAdjEmail} value={d.insAdjEmail} onChangeText={(v) => set('insAdjEmail', v)} maxLength={200} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} error={err('insAdjEmail')} />
      <View style={s.group}>
        <Text style={s.legend}>{WIZ.insAtFault}</Text>
        <Wrap>{(['no', 'yes', 'unknown'] as const).map((v) => <Pill key={v} label={v === 'yes' ? WIZ.yes : v === 'no' ? WIZ.no : WIZ.notSure} on={d.insAtFault === v} onPress={() => set('insAtFault', v)} />)}</Wrap>
      </View>
      <View style={s.group}>
        <Text style={s.legend}>{WIZ.insDrivable}</Text>
        <Wrap>{(['yes', 'no'] as const).map((v) => <Pill key={v} label={v === 'yes' ? WIZ.yes : WIZ.no} on={d.insDrivable === v} onPress={() => set('insDrivable', v)} />)}</Wrap>
      </View>
    </View>) : null;
  const reviewRows: Array<[string, string, number]> = [
    [WIZ.rows.car, byType ? `${byType.label}: ${TYPE.orSimilar(carName)}` : carName, 1],
    [WIZ.rows.pickup, d.from ? `${longDate(d.from)}, ${clock(d.tf)}, ${placeText(d.pickupAt, d.pickupAddress.label, d.pickupAirport, WIZ.place.deliveredTo)}` : '', 1],
    [WIZ.rows.ret, d.to ? `${longDate(d.to)}, ${clock(d.tt)}, ${placeText(d.returnAt, d.returnAddress.label || d.pickupAddress.label, d.returnAirport, WIZ.place.pickFrom)}` : '', 1],
    [WIZ.rows.driver, `${d.first} ${d.last}${age !== null ? WIZ.atPickup(age) : ''}`, 2], [WIZ.rows.contact, `${d.email}, ${d.phone}`, 2], [WIZ.rows.messages, CHANNEL_LABEL[channel], 2],
    [WIZ.rows.drivers, d.drivers.length ? d.drivers.map((x) => `${x.first} ${x.last}`).join(', ') : WIZ.none, 2],
    [WIZ.rows.licence, d.licClass === 'other' ? WIZ.licOther(d.licIssuer) : d.licClass ? WIZ.licOntario(d.licClass) : '', 3], [WIZ.rows.coverage, d.coverage === '5' ? `${WIZ.insTitle}${d.insInsurer ? ` (${d.insInsurer})` : ''}` : car?.insuranceIncluded ? WIZ.covIncluded : covText[d.coverage] ?? '', 3],
    ...(car?.noCreditCard ? [[WIZ.rows.card, WIZ.cardRow, 3] as [string, string, number]] : []),
    ...(noPrice ? [] : [[WIZ.rows.type, bookingType === 'non_refundable' ? WIZ.typeNonRef(T.nonRef ?? '') : WIZ.typeStd, 3] as [string, string, number]]),
    [WIZ.rows.addons, d.addons.filter((c) => c.quantity > 0).map((c) => { const o = addons.data?.find((x) => x.code === c.code); const n = o?.name ?? c.code.replace(/_/g, ' ');
      return `${c.quantity > 1 ? `${c.quantity} x ` : ''}${n}${c.hours ? `, ${c.hours} hours` : ''}`; }).join(', ') || WIZ.none, 4]
  ];
  const updDriver = (i: number, k: keyof Driver, v: string) => { const n = d.drivers.slice(); n[i] = { ...n[i]!, [k]: v }; set('drivers', n); setErrors((e) => { const c = { ...e }; for (const kk of Object.keys(c)) if (kk.startsWith(`drivers.${i}.`)) delete c[kk]; return c; }); };
  const typedRef = (text: string) => {
    set('referrer', text); set('referrerKey', '');
    clearTimeout(refTimer.current);
    const n = ++refSeq.current;
    if (text.trim().length < 3) { setRefs([]); return; }
    refTimer.current = setTimeout(() => { void api.call('book.referrers', { query: { q: text } }).then((r) => { if (n === refSeq.current) setRefs(r.ok ? r.data : []); }); }, 250);
  };

  return (
    <View style={{ flex: 1, backgroundColor: color.grouped }} testID="request">
      <Stack.Screen options={{ title: WIZ.title }} />
      {bot.sheet}
      {game.popup}
      <Over open={waiting && !bot.open} title={WIZ.waitTitle} body={WIZ.waitBody}><Button size="lg" label={sending ? WIZ.sending : WIZ.tryNow} busy={sending} onPress={() => again.current()} testID="kiosk-waiting" />
        <Button size="lg" variant="ghost" label={KIOSK.again} onPress={() => kiosk?.again()} testID="kiosk-waiting-again" /></Over>
      <PullActions grouped flush onRefresh={reloadAllLoaded} refreshing={wiz.refreshing} list={(pl) => (
      <ScrollView {...pl} ref={scroll} contentContainerStyle={{ padding: EDGE, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">
        {/* REQ-1323: where they are in one line over five bars; a done bar goes back to its step */}
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm, flexWrap: 'wrap' }}>
          <Text style={[type.small, { fontFamily: font.semi, color: color.ink }]}>{WIZ.stepOf(step, LAST)}</Text>
          {saved ? <Text style={type.small}>{WIZ.saved}</Text> : null}
          {kiosk ? null : <View style={{ marginLeft: 'auto', flexDirection: 'row' }}>
          <Text accessibilityRole="link" style={[type.small, s.link]} onPress={() => router.push('/cars' as never)}>{WIZ.crumb}</Text>
          <Text accessibilityRole="button" style={[type.small, s.link, { marginLeft: space.sm }]} onPress={startOver}>{WIZ.startOver}</Text>
          </View>}
        </View>
        <View style={s.steps} accessibilityLabel="Progress">
          {STEPS.map(([b, rest], i) => {
            const n = i + 1; const cur = n === step; const done = n < step;
            return (
              <Pressable key={b} disabled={!done} onPress={() => show(n)} hitSlop={{ top: 10, bottom: 10 }} accessibilityRole={done ? 'button' : undefined} accessibilityState={{ selected: cur }} accessibilityLabel={`${b}${rest}${done ? WIZ.done : ''}`} style={s.step}>
                <View style={[s.stepBar, (cur || done) && { backgroundColor: done ? color.black : color.red }]} />
              </Pressable>);
          })}
        </View>
        {restored ? <Notice tone="ok" title={WIZ.kept}>{WIZ.keptBody}</Notice> : null}

        <Animated.View style={{ transform: [{ translateX: slide }], marginTop: space.xs }}>
          {step === 1 ? (<>
            <Text accessibilityRole="header" style={s.h2}>{WIZ.s1}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`${WIZ.car}: ${byType ? typeLine(byType, noPrice) : option ? noPrice ? unpricedLabel(option.label) : option.label : WIZ.chooseCar}`} accessibilityHint={err('car')} onPress={() => setSheet('car')} testID="request-car"
              style={({ pressed }) => [RAISED, s.car, !!err('car') && { borderWidth: 1.5, borderColor: color.red }, pressed && { backgroundColor: color.field }]}>
              {car?.cover ? <Image source={{ uri: img(car.cover) }} style={s.carPic} contentFit="cover" /> : <IconTile icon="car" size={44} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.h3, { color: color.ink }]}>{byType?.label ?? (carName || WIZ.chooseCar)}</Text>
                {byType ? <Text style={type.small} testID="rq-type-note">{finding && !car ? TYPE.finding : typeIssue || TYPE.promise(carName)}</Text> : null}
                {noPick ? <Text style={s.link} accessibilityRole="button" onPress={() => setPickTry((n) => n + 1)}>{TYPE.again}</Text> : null}
                {noPrice || byType ? null : car ? <Text style={type.small}>{fromDay(car.from)}</Text> : option ? <Text style={type.small}>{fromDay(option.from)}</Text> : null}
                {!byType && option && !option.yearConfirmed ? <Text style={type.small}>{WIZ.yearLater}</Text> : null}
              </View>
              <Icon name="down" size={18} tint={color.onDark} />
            </Pressable>
            {err('car') ? <ErrorText text={err('car')!} /> : null}
            {!instant ? <RequestNotice insurer={noPrice} /> : null}
            <Sheet open={sheet === 'car'} onClose={() => setSheet('')} title={WIZ.car}>
              <SearchList items={carRows} find={(x) => x.label}>
                {(x) => x.t ? <Choice label={x.label} body={TYPE.group} on={d.category === x.t.code} testID={`rq-type-${x.t.code}`} onPress={() => { const code = x.t.code; setD((y) => noOwnerPlace({ ...y, category: code, car: '' })); setErrors({}); setSheet(''); }} />
                  : <Choice label={x.label} on={!byType && d.car === x.o.slug} onPress={() => { pickCar(x.o.slug); setSheet(''); }} />}</SearchList>
            </Sheet>
            {car?.isSample && q?.match ? (
              <Notice tone="ok" title={q.match.title}><Text style={type.body}>{q.match.body} <Text style={s.link} onPress={() => pickCar(q.match!.slug)}>{q.match.name}</Text></Text></Notice>) : null}
            <View style={s.box}>
            <Text style={s.legend}>{WIZ.dates}</Text>
            <Text style={[type.small, { marginBottom: space.sm }]}>{(byType ? TYPE : WIZ).datesHint(T.maxDays ?? String(rules.maxDays))}</Text>
            <Calendar months={2} min={today} days={car && !byType ? w.days : {}} maxDays={rules.maxDays} from={d.from} to={d.to} onChange={(v) => { set('from', v.from); set('to', v.to); }} />
            {err('dates') ? <ErrorText text={err('dates')!} /> : null}
            <View style={{ flexDirection: 'row', gap: space.sm }}><TimeSelect label={WIZ.pickupTime} value={d.tf} onChange={(v) => set('tf', v)} /><TimeSelect label={WIZ.returnTime} value={d.tt} onChange={(v) => set('tt', v)} /></View>
            <Text style={type.small}>{WIZ.timesHint(T.notice ?? '', T.turnaround ?? '')}</Text>
            </View>
            {place('pickup')}
            {place('return')}
            {nav(null, WIZ.toDriver, () => void go(1), 'rq-next-1')}
          </>) : null}

          {step === 2 ? (<>
            <Text accessibilityRole="header" style={s.h2}>{WIZ.s2}</Text>
            {pre && (pre.filled.length > 0 || pre.notes.length > 0) ? (
              <Notice title={WIZ.fromProfile}>
                <Text style={type.body}>{WIZ.fromProfileBody} <Text style={s.link} onPress={() => open('/account/profile')}>{WIZ.yourProfile}</Text></Text>
                {pre.notes.map((n) => <Text key={n.key} style={type.small}><Text style={{ fontFamily: font.semi }}>{WIZ.toUpdate}</Text> {n.message}</Text>)}
              </Notice>) : null}
            <View style={s.box}>
            <Field label={WIZ.first} value={d.first} onChangeText={(v) => set('first', v)} error={err('first')} autoCapitalize="words" autoComplete={kiosk ? 'off' : 'given-name'} textContentType={kiosk ? 'none' : 'givenName'} testID="rq-first" />
            <Field label={WIZ.last} value={d.last} onChangeText={(v) => set('last', v)} error={err('last')} autoCapitalize="words" autoComplete={kiosk ? 'off' : 'family-name'} textContentType={kiosk ? 'none' : 'familyName'} testID="rq-last" />
            <Field label={emailOptional ? `${WIZ.email} (${WIZ.optional})` : WIZ.email} value={d.email} onChangeText={(v) => set('email', v)} error={err('email')} help={WIZ.emailHint(emailOptional)} keyboardType="email-address" autoCapitalize="none" autoComplete={kiosk ? 'off' : 'email'} textContentType={kiosk ? 'none' : 'emailAddress'} testID="rq-email" />
            <Field label={WIZ.mobile} value={d.phone} onChangeText={(v) => set('phone', v)} error={err('phone')} help={WIZ.mobileHint} keyboardType="phone-pad" autoComplete={kiosk ? 'off' : 'tel'} textContentType={kiosk ? 'none' : 'telephoneNumber'} testID="rq-phone" />
            </View>
            <View style={s.box}>
              <Text style={s.legend}>{WIZ.reach}</Text>
              {CHANNELS.map((c) => <Choice key={c} label={CHANNEL_LABEL[c]} body={CHANNEL_HINT[c]} on={channel === c} onPress={() => set('notifyChannel', c)} testID={`rq-channel-${c}`} />)}
              {channel !== 'email' ? <Text style={type.small}>{pre?.channelHint ?? w.textLater}</Text> : null}
            </View>
            <View style={s.box}>
            {dob('dobM', d, 'dob', (part, v) => set(part, v))}
            <Text style={[type.small, { marginTop: -space.sm }]}>{(noPrice ? WIZ.ageHintNoPrice : WIZ.ageHint)(T.minAge ?? '')}</Text>
            </View>
            <View style={s.box}>
              <Text style={s.legend}>{WIZ.drivers}</Text>
              <Text style={type.small}>{noPrice ? WIZ.driversHintNoPrice(T.licence ?? '') : WIZ.driversHint(T.addDrvPct ?? '', T.licence ?? '')}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginVertical: space.sm }}>
                <Pressable accessibilityRole="button" accessibilityLabel={WIZ.fewer} disabled={!d.drivers.length} onPress={() => set('drivers', removeLastDriver(d.drivers) as Driver[])} style={[s.qty, !d.drivers.length && { opacity: 0.3 }]}><Text style={s.qtyT}>−</Text></Pressable>
                <Text style={[type.h2, { minWidth: 24, textAlign: 'center', fontVariant: ['tabular-nums'] }]}>{d.drivers.length}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={WIZ.more} disabled={d.drivers.length >= rules.maxAdditional} onPress={() => set('drivers', addDriver(d.drivers, rules.maxAdditional) as Driver[])} style={[s.qty, d.drivers.length >= rules.maxAdditional && { opacity: 0.3 }]} testID="rq-add-driver"><Text style={s.qtyT}>+</Text></Pressable>
              </View>
              <Text style={type.small}>{stepperHint(d.drivers.length, rules.maxAdditional)}</Text>
              {err('drivers') ? <ErrorText text={err('drivers')!} /> : null}
            </View>
            {pre?.onFile.length && d.drivers.length < rules.maxAdditional ? (
              <Wrap style={{ alignItems: 'center', marginBottom: space.md }}><Text style={type.small}>{WIZ.onFile}</Text>
                {pre.onFile.filter((x) => !d.drivers.some((y) => `${y.first} ${y.last}`.trim().toLowerCase() === x.label.trim().toLowerCase())).map((x) => <Button key={x.label} label={WIZ.add(x.label)} variant="outline" onPress={() => set('drivers', [...d.drivers, x.row as unknown as Driver])} />)}
              </Wrap>) : null}
            {d.drivers.map((x, i) => (
              <View key={i} style={s.driver}>
                <Text style={s.legend}>{WIZ.driverN(i + 1)}</Text>
                <Field label={WIZ.first} value={x.first} onChangeText={(v) => updDriver(i, 'first', v)} error={err(`drivers.${i}.name`)} autoCapitalize="words" />
                <Field label={WIZ.last} value={x.last} onChangeText={(v) => updDriver(i, 'last', v)} autoCapitalize="words" />
                <Field label={WIZ.email} value={x.email} onChangeText={(v) => updDriver(i, 'email', v)} error={err(`drivers.${i}.email`)} keyboardType="email-address" autoCapitalize="none" />
                {dob(`d${i}`, x, `drivers.${i}.dob`, (part, v) => updDriver(i, part, v))}
              </View>))}
            <View style={s.box}>
            <Select label={`${WIZ.heard} (${WIZ.optional})`} value={w.heard.find(([v]) => v === d.heardAbout)?.[1] ?? WIZ.chooseOne} onPress={() => setSheet('heard')} testID="rq-heard" />
            <Sheet open={sheet === 'heard'} onClose={() => setSheet('')} title={WIZ.heard}>
              <SearchList items={w.heard} find={([, l]) => l}>{([v, l]) => <Choice label={l} on={d.heardAbout === v} onPress={() => { set('heardAbout', v); setSheet(''); }} />}</SearchList>
            </Sheet>
            <Field label={`${WIZ.referrer} (${WIZ.optional})`} value={d.referrer} onChangeText={typedRef} help={d.referrerKey ? WIZ.referrerChosen : WIZ.referrerHint} autoCorrect={false} testID="rq-referrer" />
            {refs.length ? <View style={s.list}>{refs.map((o) => (
              <Pressable key={o.key} accessibilityRole="button" onPress={() => { refSeq.current++; set('referrer', o.label); set('referrerKey', o.key); setRefs([]); }} style={s.listItem}>
                <Text style={type.body}><Text style={{ fontFamily: font.semi }}>{o.label}</Text> <Text style={type.small}>{o.note}</Text></Text>
              </Pressable>))}</View> : null}
            </View>
            {nav(1, WIZ.toLicence, () => void go(2), 'rq-next-2')}
          </>) : null}

          {step === 3 ? (<>
            <Text accessibilityRole="header" style={s.h2}>{WIZ.s3}</Text>
            {pre && (pre.licence || pre.address) ? (
              <Text style={[type.small, { marginBottom: space.md }]}>
                {pre.licence ? <>{WIZ.licenceOnFile(pre.licence)}{pre.notes.some((n) => n.key === 'licence') ? <Text style={{ fontFamily: font.semi }}>{WIZ.updateBefore}</Text> : null} </> : null}
                {pre.address ? WIZ.home(pre.address) : null}
              </Text>) : null}
            <View style={s.box}>
              <Text style={s.legend}>{WIZ.licClass}</Text>
              <Wrap>
                {[...rules.licenceClasses].sort().map((c) => <Pill key={c} label={WIZ.ontario(c)} on={d.licClass === c} onPress={() => set('licClass', c)} />)}
                {rules.otherLicence ? <Pill label={WIZ.other} on={d.licClass === 'other'} onPress={() => set('licClass', 'other')} /> : null}
              </Wrap>
              <Text style={[type.small, { marginTop: space.sm }]}>{WIZ.licHint}</Text>
              {err('licClass') ? <ErrorText text={err('licClass')!} /> : null}
            </View>
            {d.licClass === 'other' ? <Field label={WIZ.issuer} value={d.licIssuer} onChangeText={(v) => set('licIssuer', v)} placeholder={WIZ.issuerPh} error={err('licIssuer')} /> : null}
            {car?.insuranceIncluded ? (<>
              <Notice tone="ok" title={WIZ.included}>{WIZ.includedBody(!!car.noCreditCard)}</Notice>
              <Check label={WIZ.insIncluded} on={d.coverage === '5'} onChange={(v) => set('coverage', v ? '5' : '')} testID="coverage-ins-included" />
              {insurerFields ? <View style={s.box}>{insurerFields}</View> : null}</>) : (
              <View style={s.box}>
                <Text style={s.legend}>{WIZ.covered}</Text>
                <Text style={[type.small, { marginBottom: space.sm }]}>{WIZ.coveredHint}</Text>
                {(car?.planOffered === false || !planOk ? ['1', '2', '5'] : ['1', '2', '3', '5']).map((v) => (
                  <View key={v}>
                    <Choice label={v === '5' ? WIZ.insTitle : covText[v]!.replace(', priced in your offer', '')} body={v === '5' ? WIZ.insBody : WIZ.covBody[v]} on={d.coverage === v} onPress={() => set('coverage', v)} testID={`rq-coverage-${v}`} />
                    {v === '2' ? <Text style={[type.small, s.link, { marginTop: -space.xs, marginBottom: space.sm }]} accessibilityRole="link" onPress={() => open('/credit-card-rental-coverage')}>{WIZ.whichCards}</Text> : null}
                    {v === '3' ? <PlanCovers onOpen={open} /> : null}
                  </View>))}
                {car?.planOffered === false ? <Text style={type.small}>{WIZ.planNot}</Text> : !planOk && !err('coverage') ? <Text style={type.small}>{PLAN_AGE}</Text> : null}
                {err('coverage') ? <ErrorText text={err('coverage')!} /> : null}
                {d.coverage === '2' ? (<>
                  <Select label={WIZ.whichCard} value={cards.data?.find((c) => c.id === d.coverageCard)?.label ?? (cards.data ? WIZ.chooseCard : WIZ.loadingCards)} onPress={() => setSheet('card')} error={err('coverageCard')} testID="coverage-card-select" />
                  <Text style={[type.small, { marginTop: -space.sm, marginBottom: space.sm }]}>{WIZ.notOnList}</Text>
                  <Sheet open={sheet === 'card'} onClose={() => setSheet('')} title={WIZ.whichCard}>
                    <SearchList items={cards.data ?? []} find={(c) => c.label}>{(c) => <Choice label={c.label} on={d.coverageCard === c.id} onPress={() => { set('coverageCard', c.id); setSheet(''); }} />}</SearchList>
                  </Sheet>
                  {cardCheck.data ? <Notice tone={cardCheck.data.result === 'covered' ? 'ok' : 'bad'}>{cardCheck.data.result === 'covered' ? cardCheck.data.message : WIZ.cardNo(cardCheck.data.message)}{(cardCheck.data.lines ?? []).map((l) => `\n${l}`).join('')}</Notice> : null}
                  <Check label={w.acks.card} on={d.coverageCardAck} onChange={(v) => set('coverageCardAck', v)} error={err('coverageCardAck')} testID="coverage-card-ack" />
                </>) : null}
                {insurerFields}
                {d.coverage === '1' ? <Check label={w.acks.opcf} on={d.opcfAck} onChange={(v) => set('opcfAck', v)} error={err('opcfAck')} testID="coverage-opcf-ack" /> : null}
              </View>)}
            {noPrice ? null : <View style={s.box}>
              <Text style={s.legend}>{WIZ.type}</Text>
              <Choice label={WIZ.standard} body={WIZ.standardBody(T.cEarly ?? '', T.c2 ?? '')} on={bookingType === 'standard'} onPress={() => set('bookingType', 'standard')} />
              <Text style={[type.small, s.link, { marginTop: -space.xs, marginBottom: space.sm }]} accessibilityRole="link" onPress={() => open('/cancellation-policy')}>{WIZ.tiers}</Text>
              <Choice label={WIZ.nonRef(T.nonRef ?? '')} body={nonRefOk ? WIZ.nonRefBody : WIZ.nonRefLater(rules.nonRefMinDays)} on={bookingType === 'non_refundable'} disabled={!nonRefOk} onPress={() => set('bookingType', 'non_refundable')} />
            </View>}
            <View style={s.box}><Field label={`${WIZ.notes} (${WIZ.optional})`} value={d.notes} onChangeText={(v) => set('notes', v)} placeholder={WIZ.notesPh} help={WIZ.notesHint} error={err('notes')} multiline maxLength={rules.noteMax} /></View>
            {nav(2, WIZ.toAddons, () => void go(3), 'rq-next-3')}
          </>) : null}

          {step === 4 ? (<>
            <Text accessibilityRole="header" style={s.h2}>{WIZ.s4}</Text>
            <Text style={[type.small, { marginBottom: space.md }]}>{noPrice ? WIZ.addonsHintNoPrice : WIZ.addonsHint}</Text>
            {!car ? <Text style={type.body}>{WIZ.carFirst}</Text> : addons.loading && !addons.data ? <Busy rows={2} /> : <AddonList noPrice={noPrice} options={addons.data ?? []} value={d.addons} onChange={(v) => set('addons', v)} />}
            {err('addons') ? <ErrorText text={err('addons')!} /> : null}
            {game.card(4)}
            {nav(3, WIZ.review, () => void go(4), 'rq-next-4')}
          </>) : null}

          {step === 5 ? (<>
            <Text accessibilityRole="header" style={s.h2}>{WIZ.s5}</Text>
            <View style={[s.box, { paddingVertical: 4 }]}>{reviewRows.map(([k, v, n], i) => (
              <View key={k} style={[s.row, i > 0 && s.hair]}>
                <IconTile icon={REVIEW_ICON[k] ?? 'file'} size={32} />
                <View style={{ flex: 1 }}><Text style={[type.small, { fontFamily: font.semi }]}>{k}</Text><Text style={[type.body, { color: color.ink }]}>{v}</Text></View>
                <Text style={[type.small, s.link]} accessibilityRole="button" accessibilityLabel={`${WIZ.edit} ${k}`} onPress={() => show(n)}>{WIZ.edit}</Text>
              </View>))}</View>
            {game.card(5)}
            {noPrice ? null : <View style={s.box}>
              <Field label={`${WIZ.promo} (${WIZ.optional})`} value={d.promo} onChangeText={(v) => set('promo', v.toUpperCase().replace(/\s+/g, ''))} autoCapitalize="characters" autoCorrect={false} maxLength={40}
                help={!d.promo ? WIZ.promoHint : promoLine} error={err('promo')} testID="promo-code" />
              {pre?.discounts.length ? (
                <View style={{ marginBottom: space.md }}>
                  <Text style={[type.small, { fontFamily: font.semi, marginBottom: space.xs }]}>{WIZ.savedDiscount}</Text>
                  <Wrap>{pre.discounts.map((c) => <Pill key={c.code} on={d.promo === c.code} onPress={() => set('promo', d.promo === c.code ? '' : c.code)}
                    label={`${c.code}: ${c.what}${c.days_left !== null && c.days_left < 30 ? ` (${c.days_left === 0 ? WIZ.endsToday : WIZ.daysLeft(c.days_left)})` : ''}`} />)}</Wrap>
                </View>) : null}
            </View>}
            {/* REQ-1000: a request is explained once, by the notice at the top */}
            {instant ? <Notice title={WIZ.instantWhat}>{WIZ.instantWhatBody(pre?.cardsOn === false)}</Notice> : null}
            <Check label={`${w.agreeLine.replace(/Terms of use and Privacy policy\.$/, '')}${WIZ.terms}${WIZ.and}${WIZ.privacy}.`} on={d.agree} onChange={(v) => set('agree', v)} error={err('agree')} testID="agree" />
            <Wrap style={{ marginTop: -space.xs, marginBottom: space.md }}>
              <Text style={[type.small, s.link]} accessibilityRole="link" onPress={() => open('/terms')}>{WIZ.terms}</Text>
              <Text style={[type.small, s.link]} accessibilityRole="link" onPress={() => open('/privacy')}>{WIZ.privacy}</Text>
            </Wrap>
            {/* REQ-1420: the final step after sending, said before it (the website's rq-instant-tip) */}
            {!kiosk && !pre?.canBookNow && d.coverage !== '5' && carOk ? <View testID="rq-instant-tip"><Notice title={WIZ.instantTipTitle}>{WIZ.instantTipBody}</Notice></View> : null}
            {kiosk || noPrice ? null : <BookChoice value={instant ? 'instant' : 'request'} onChange={setHow} canBookNow={!!pre?.canBookNow && d.coverage !== '5'} cardsOn={pre?.cardsOn !== false} carOk={carOk} onRewards={() => open('/account/rewards')} />}
            {nav(4, sending ? WIZ.sending : instant ? WIZ.bookInstantly : WIZ.send, () => void send(), instant ? 'rq-book-now' : 'rq-send')}
            {instant ? <Text style={[type.small, { marginTop: space.sm }]}>{WIZ.afterInstant(pre?.cardsOn === false)}</Text> : null}
          </>) : null}
        </Animated.View>

        {stuck === 'shown' && w.phone ? (
          <View style={s.stuck} testID="stuck-help">
            <Text style={[type.h3, { color: color.ink }]}>{WIZ.stuckTitle}</Text>
            <Text style={type.small}>{WIZ.stuckBody}</Text>
            <Wrap style={{ marginTop: space.sm }}>
              <Button label={WIZ.stuckCall(w.phone.display)} onPress={() => void Linking.openURL(`tel:${w.phone!.tel}`)} testID="stuck-help-call" />
              <Button label={WIZ.stuckClose} variant="ghost" onPress={() => setStuck('closed')} testID="stuck-help-close" />
            </Wrap>
          </View>) : null}
      </ScrollView>)}>{null}</PullActions>

      {/* Your request (estimate): the website's side summary as a bar that opens the estimate */}
      <Pressable style={[s.bar, { paddingBottom: Math.max(space.md, low) }]} onPress={() => setSheet('sum')} accessibilityRole="button" accessibilityLabel={noPrice ? WIZ.summary : `${WIZ.summary} ${WIZ.estimate}`} testID="rq-summary">
        {car?.cover ? <Image source={{ uri: img(car.cover) }} style={s.thumb} contentFit="cover" /> : null}
        <View style={{ flex: 1 }}>
          <Text style={[type.small, { fontFamily: font.semi, color: color.ink }]} numberOfLines={1}>{WIZ.summary} {noPrice ? null : <Text style={type.small}>{WIZ.estimate}</Text>}</Text>
          <Text style={type.small} numberOfLines={1}>{byType?.label ?? (carName || WIZ.chooseToSee)}</Text>
        </View>
        {d.coverage === '5' ? null : q?.quote && haveDates ? <Tween text={q.total} cents={q.quote.total_cents} style={type.h3} /> : byType ? byType.from_cents ? <Text style={type.h3}>{fromDay(byType.from_cents)}</Text> : null : car ? <Text style={type.h3}>{fromDay(car.from)}</Text> : option ? <Text style={type.h3}>{fromDay(option.from)}</Text> : null}
      </Pressable>
      <Sheet open={sheet === 'sum'} onClose={() => setSheet('')} title={noPrice ? WIZ.summary : `${WIZ.summary} ${WIZ.estimate}`}>
        {car ? <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', marginBottom: space.sm }}>
          {car.cover ? <Image source={{ uri: img(car.cover) }} style={{ width: 96, height: 64, borderRadius: radius.sm }} contentFit="cover" /> : null}
          <View style={{ flex: 1 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{byType?.label ?? carName}</Text>{carWords ? <Text style={type.small}>{carWords}</Text> : null}</View>
        </View> : <Text style={type.body}>{carName || WIZ.chooseToSee}</Text>}
        {car && d.coverage === '5' ? <Notice tone="info" testID="estimate-insurer">{WIZ.insPrice}</Notice> : null}
        {car && w.estimate && d.coverage !== '5' ? <Estimate words={w.estimate.words as never} rates={w.estimate.rates} q={haveDates ? q : null} loading={quote.loading} dated={haveDates} onAddDays={(n) => set('to', addDays(d.to, n))} /> : null}
      </Sheet>
    </View>
  );
}

function ErrorText({ text }: { text: string }) {
  return <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.red, marginBottom: space.sm }]}>{text}</Text>;
}
/** A select as the website draws it: the label, then the chosen value; the choices open in a sheet. */
function Select({ label, value, onPress, error, testID }: { label: string; value: string; onPress: () => void; error?: string; testID?: string }) {
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityHint={error} onPress={onPress} style={[s.select, !!error && { borderColor: color.red }]} testID={testID}>
        <Text style={[type.body, { flex: 1, color: color.ink }]} numberOfLines={2}>{value}</Text><Chevron />
      </Pressable>
      {error ? <ErrorText text={error} /> : null}
    </View>
  );
}
function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={onPress} style={[s.pill, on && { backgroundColor: color.black, borderColor: color.black }]}>
      <Text style={[type.body, { color: on ? color.white : color.ink, fontFamily: font.semi }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  h2: { ...type.h1, fontSize: textSize.d2, lineHeight: 34, marginBottom: GAP },
  legend: { ...type.h3, fontSize: textSize.d4, lineHeight: 23, color: color.ink, marginBottom: space.sm },
  group: { marginBottom: space.md },
  link: { color: color.ink, fontFamily: font.semi, textDecorationLine: 'underline', textDecorationColor: color.red },
  box: { ...RAISED, padding: space.lg, marginBottom: GAP },
  car: { flexDirection: 'row', alignItems: 'center', gap: GAP, padding: 12, marginBottom: GAP }, carPic: { width: 112, height: 75, borderRadius: radius.md, backgroundColor: color.black },
  steps: { flexDirection: 'row', gap: 6, marginTop: space.sm },
  step: { flex: 1, height: 24, justifyContent: 'center' },
  stepBar: { height: 5, borderRadius: 3, backgroundColor: COLOR['grey-300'] },
  nav: { flexDirection: 'row', gap: space.sm, alignItems: 'center', marginTop: space.lg },
  select: { minHeight: 50, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  qty: { width: 44, height: 44, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  qtyT: { fontSize: 22, color: color.ink, lineHeight: 24 },
  driver: { borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.md },
  list: { borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, marginTop: -space.sm, marginBottom: space.md, overflow: 'hidden' },
  listItem: { padding: space.md, minHeight: 48, borderBottomWidth: 1, borderBottomColor: color.line, backgroundColor: color.white },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'center', paddingVertical: 12 }, hair: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  pill: { borderWidth: 1.5, borderColor: color.line, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  stuck: { borderWidth: 1.5, borderColor: color.ink, borderRadius: radius.md, padding: space.md, marginTop: space.lg, backgroundColor: color.white, gap: space.xs },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, backgroundColor: color.white, boxShadow: lift.up },
  thumb: { width: 56, height: 38, borderRadius: radius.sm }
});
