'use client';
import { useRouter } from 'next/navigation';
import { memo, startTransition as later, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { CarCard } from '@/components/CarCard';
import { Icon } from '@/components/Icon';
import { DateRange } from '@/features/calendar/DateRange';
import { TimeSelect } from '@/features/calendar/TimeSelect';
import { browserRpc } from '@/lib/browser-rpc';
import { shortDate, torontoInstant, torontoToday, validIso, validTime } from '@/lib/dates';
import { money, plural } from '@/lib/format';
import type { ListCar } from '@/features/fleet/list-car';
import { cardPhotoCap, type GateRules } from '@/features/phone-gate/rules';
import { usePhoneGate } from '@/features/phone-gate/usePhoneGate';
import { FleetQuiz } from '@/features/fleet/FleetQuiz';
import { QUIZ } from '@/features/fleet/quiz-words';
import { fits, fromParam, score, summary as quizSummary, toParam, type Quiz } from '@/features/fleet/quiz';
import { carIdentity, carMake, familyGroups } from '@/features/vin/car-identity';

// The fleet (docs/blueprint/01-public-site.md 4.2, prototype fleet page). The list of cars is in the
// static HTML; filters apply in the browser, and chosen dates ask public.search_available which cars
// are free for the whole stretch, with the rental charge from the database.
import { FLEET as W, SEATS, SORTS, TRANS } from './fleet-copy';
import { fleetRows, priceRange, type Avail } from './fleet-filter';
import { colourGroup } from './car-search';

type Props = { cars: ListCar[]; labels: Record<string, string>; classes: string[]; maxDays: number; gate?: GateRules | null;
  /** REQ-1306: the list inside the customer tablet: it never writes the address and offers no way out */ inside?: boolean };

// The server renders every car with the default filters (useSearchParams would leave only a skeleton in the
// static HTML, and crawlers would see no car links). After hydration the address's filters and dates are
// read once and the browser is remounted with them.
export function FleetBrowser(props: Props) {
  const [qs, setQs] = useState<string | null>(null);
  // the address is browser-only state, read once after hydration (the server has no query on a static page)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setQs(props.inside ? '' : window.location.search); }, [props.inside]);
  return <Browser key={qs ?? ''} {...props} p={new URLSearchParams(qs ?? '')} sync={qs !== null && !props.inside} />;
}

// REQ-318 (Dec 23): with about 180 cars, React took every card's photo and buttons in one go and the page did not answer a tap for
// 0.7 s on a phone. The first cards are whole in the HTML; the rest are light (every name, link and price, at the same size).
// REQ-1343 (Dec 24): every card then became whole for good, so a scroll down /cars held all their photos and an iPhone ended the
// tab ("a problem repeatedly occurred"). A card is whole only while it is near the screen; far away it is light again.
const FIRST = 12, NEAR = '2000px 0px';
const FleetCard = memo(CarCard);
type Row = { c: ListCar; busy: boolean; href: string; price?: string; unit?: string };
const watch = new WeakMap<Element, (near: boolean) => void>();
let io: IntersectionObserver | null = null;
const FleetItem = memo(function FleetItem({ c, busy, href, price, unit, i, labels, photosMax }: Row & { i: number; labels: Record<string, string>; photosMax: number }) {
  const [whole, setWhole] = useState(i < FIRST);
  const li = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = li.current!;
    io ??= new IntersectionObserver((es) => later(() => es.forEach((en) => watch.get(en.target)?.(en.isIntersecting))), { rootMargin: NEAR });
    // a card in use (its link or a button has the focus) stays as it is
    watch.set(el, (near) => { if (near || !el.contains(document.activeElement)) setWhole(near); });
    io.observe(el);
    return () => { io?.unobserve(el); watch.delete(el); };
  }, []);
  return (
    <li ref={li} className={busy ? 'is-booked' : undefined}>
      <FleetCard key={whole ? 'whole' : 'light'} light={!whole} c={c} labels={labels} tag="h2" eager={i === 0} href={href} booked={busy} photosMax={photosMax} price={price} unit={unit} />
    </li>
  );
});
function FleetCards({ rows, labels, photosMax }: { rows: Row[]; labels: Record<string, string>; photosMax: number }) {
  return rows.map((r, i) => <FleetItem key={r.c.slug} {...r} i={i} labels={labels} photosMax={photosMax} />);
}

function Browser({ cars, labels, classes, maxDays, gate, inside, p, sync }: Props & { p: URLSearchParams; sync: boolean }) {
  const router = useRouter();
  const today = torontoToday();
  const { minP, maxP } = priceRange(cars);

  const [dates, setDates] = useState(() => {
    const f = p.get('from'); const t = p.get('to');
    return validIso(f) && validIso(t) && f >= today && t >= f ? { from: f, to: t } : { from: '', to: '' };
  });
  const [tf, setTf] = useState(validTime(p.get('tf')) ? p.get('tf')! : '10:00');
  const [tt, setTt] = useState(validTime(p.get('tt')) ? p.get('tt')! : '10:00');
  const [cls, setCls] = useState<string[]>(() => (p.get('cls') ?? '').split(',').filter((c) => classes.includes(c)));
  const [seats, setSeats] = useState(() => (SEATS.some(([v]) => v === p.get('seats')) ? p.get('seats')! : 'any'));
  const [trans, setTrans] = useState(() => (TRANS.some(([v]) => v === p.get('trans')) ? p.get('trans')! : 'any'));
  // r50 hotfix2: only the cars a renter with a complete profile can book at once (never a sample car; the database says)
  const [inst, setInst] = useState(p.get('instant') === '1');
  const [young, setYoung] = useState(p.get('young') === '1');
  // make, model and colour (the owner's request of October 31, 2026): the lists come from the cars on the site
  // r48 AN (3151): one make and one model family per car (car-identity.ts, the database's rule); the trim is a detail on
  // the card, never its own option ("CLA 250" and "CLA-Class", "330i" and "3 Series" are one model)
  const makeOf = (c: { make: string }) => carMake(c.make);
  const makes = useMemo(() => [...new Set(cars.map(makeOf).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [cars]);
  const [make, setMake] = useState(() => { const m = carMake(p.get('make') ?? ''); return makes.includes(m) ? m : ''; });
  const tree = useMemo(() => familyGroups(cars.filter((c) => !make || makeOf(c) === make)), [cars, make]);
  const models = useMemo(() => tree.flatMap((m) => m.families.map((f) => f.model)), [tree]);
  const [model, setModel] = useState(() => {
    const m = p.get('model') ?? '';
    if (!m) return '';
    // an old link (?model=C300, ?model=C-Class&trim=C300) finds its family
    const mk = p.get('make') || cars.find((c) => carIdentity(c.make, m, null).model !== m)?.make || '';
    return carIdentity(mk, m, null).model;
  });
  const famOf = (c: { make: string; model: string; trim?: string | null; model_family?: string | null }) => ({ model: c.model_family || carIdentity(c.make, c.model, c.trim ?? null).model });
  // REQ-1317: about ten plain colours, not every paint name (31 of them on Dec 24)
  const colourOf = (c: { colour: string | null }) => colourGroup(c.colour);
  const colours = useMemo(() => [...new Set(cars.map(colourOf).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [cars]);
  const [col, setCol] = useState<string[]>(() => [...new Set((p.get('colour') ?? '').split(',').map(colourGroup))].filter((c) => colours.includes(c)));
  const modelOk = model && models.includes(model) ? model : '';
  const [max, setMax] = useState(() => { const m = Number(p.get('max')); return m >= minP && m <= maxP ? m : maxP; });
  const [sort, setSort] = useState(() => (SORTS.some(([v]) => v === p.get('sort')) ? p.get('sort')! : 'featured'));
  // the which-car quiz: its answers limit the cars and, on the Trending sort, put the best match first
  const [quiz, setQuiz] = useState<Quiz | null>(() => fromParam(p.get('qz')));
  const [quizOpen, setQuizOpen] = useState(false);
  // the site search box (the WebSite SearchAction of 0061): words matched against make, model, trim, class and body
  const [q, setQ] = useState(() => (p.get('q') ?? '').trim().slice(0, 60));
  const qText = q;
  const words = useMemo(() => qText.toLowerCase().split(/\s+/).filter(Boolean), [qText]);
  const [showBooked, setShowBookedRaw] = useState(false);
  // 0280: the cars booked for the chosen dates (the full availability) show once a mobile number was given on this device
  const { ask, dialog } = usePhoneGate(gate);
  const setShowBooked = (v: boolean) => { if (v) void ask('dates', () => setShowBookedRaw(true)); else setShowBookedRaw(false); };
  const [res, setRes] = useState<{ key: string; avail: Map<string, Avail> | null; failed: boolean } | null>(null);
  const [panel, setPanel] = useState(false);
  const [, startTransition] = useTransition();
  const openBtn = useRef<HTMLButtonElement>(null);
  const tripBtn = useRef<HTMLButtonElement>(null); const foldBtn = useRef<HTMLButtonElement>(null);
  // the dates and sorting bar folds to one line (the owner's request of October 23, 2026): open at the top of the page,
  // folded by itself on a phone once the visitor scrolls into the cars, open again back at the top; the arrow folds or
  // opens it at any width (on a desktop folding also hides the filters column, so the cars take the whole width)
  const [folded, setFolded] = useState(false);
  // REQ-1429: on a phone the bar is one "Trip dates" row and a Filters button, as in the app, until it is opened
  const [trip, setTrip] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const mode = p.get('mode') ?? '';
  const hasDates = !!(dates.from && dates.to);

  // live availability for the chosen dates, kept with the dates it answers
  const availKey = hasDates ? `${dates.from} ${tf} ${dates.to} ${tt}` : '';
  useEffect(() => {
    if (!availKey) return;
    let live = true;
    // one quiet retry: a busy moment of the database is not shown to the visitor (the owner's report, Nov 14)
    const pickup = torontoInstant(dates.from, tf), ret = torontoInstant(dates.to, tt);
    const ask = () => browserRpc<Avail[]>('search_available', { p_pickup: pickup, p_return: ret, p_filters: {} });
    // REQ-899: when the browser's own read is cancelled twice, the website's shared read (longer deadline, kept copy) answers
    const viaSite = () => fetch(`/api/availability?p=${encodeURIComponent(pickup)}&r=${encodeURIComponent(ret)}`).then(async (r) => { if (!r.ok) throw new Error('busy'); return ((await r.json()) as { data: Avail[] }).data; });
    ask().catch(() => new Promise<Avail[]>((ok, no) => { setTimeout(() => { if (live) ask().then(ok, () => viaSite().then(ok, no)); else no(new Error('gone')); }, 1200); }))
      .then((rows) => { if (live) setRes({ key: availKey, avail: new Map(rows.map((r) => [r.vehicle_id, r])), failed: false }); })
      .catch(() => { if (live) setRes({ key: availKey, avail: null, failed: true }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availKey]);
  const current = !!availKey && res?.key === availKey;
  const avail = current ? res!.avail : null;
  const failed = current ? res!.failed : false;
  const loading = !!availKey && !current;

  // reflect state in the address bar (canonical stays /cars)
  useEffect(() => {
    const q = new URLSearchParams();
    if (hasDates) { q.set('from', dates.from); q.set('to', dates.to); q.set('tf', tf); q.set('tt', tt); }
    if (mode) q.set('mode', mode);
    if (cls.length) q.set('cls', cls.join(','));
    if (seats !== 'any') q.set('seats', seats);
    if (trans !== 'any') q.set('trans', trans);
    if (inst) q.set('instant', '1');
    if (young) q.set('young', '1');
    if (make) q.set('make', make);
    if (modelOk) q.set('model', modelOk);
    if (col.length) q.set('colour', col.join(','));
    if (max < maxP) q.set('max', String(max));
    if (sort !== 'featured') q.set('sort', sort);
    if (quiz) q.set('qz', toParam(quiz));
    if (qText) q.set('q', qText);
    const s = q.toString();
    // only when the address changes, and with the router's own history state: a replaceState with null state makes the
    // app router restore its tree from the address, which renders this again (Safari stopped a loop of these at 100)
    // REQ-1059 (Dec 13 09:53 UTC, iPhone Safari): dragging the price slider changes max many times a second, and Safari
    // throws after 100 address writes in 10 s; the address is written once the filters rest for 300 ms
    const next = `/cars${s ? '?' + s : ''}`;
    if (!sync) return;
    const t = window.setTimeout(() => {
      if (window.location.pathname + window.location.search !== next) window.history.replaceState(window.history.state, '', next);
    }, 300);
    return () => window.clearTimeout(t);
  }, [sync, hasDates, dates.from, dates.to, tf, tt, mode, cls, seats, trans, inst, young, make, modelOk, col, max, sort, maxP, qText, quiz]);

  useEffect(() => { document.documentElement.style.overflow = panel ? 'hidden' : ''; return () => { document.documentElement.style.overflow = ''; }; }, [panel]);

  // fold on a phone once the cars have scrolled 200px under the stuck bar; open again once the bar is back in its place.
  // Measured from a mark above the bar (the bar's own height changes when it folds), with a wide gap between the two
  // points so the page moving up when the bar folds never opens it again. Only crossing a point acts, so the arrow wins
  // in between.
  useEffect(() => {
    const phone = window.matchMedia('(max-width: 39.99rem), (max-width: 63.99rem) and (max-height: 45rem)'); // and a phone on its side or an open iPhone Duo: the bar took half the screen
    let past = false; let raf = 0;
    const check = () => {
      raf = 0;
      if (!top.current || !bar.current) return;
      const y = top.current.getBoundingClientRect().top; const stick = parseFloat(getComputedStyle(bar.current).top) || 0;
      if (!past && y < stick - 200) { past = true; if (phone.matches) { setFolded(true); setTrip(false); } }
      else if (past && y > stick - 1) { past = false; if (phone.matches) setFolded(false); }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(check); };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);

  const rows = useMemo(() => fleetRows(cars, { cls, seats, trans, inst, young, make, model: modelOk, col, maxDollars: max, words },
    { avail, hasDates, sort, labels, makeOf, familyOf: (c) => famOf(c).model, colourOf, ...(quiz ? { fits: (c: (typeof cars)[number]) => fits(c, quiz), score: (c: (typeof cars)[number]) => score(c, quiz) } : {}) }),
  [cars, cls, seats, trans, inst, young, make, modelOk, col, max, avail, hasDates, sort, words, labels, quiz]);

  const shown = rows.filter((r) => r.ok && (!r.busy || showBooked));
  const free = shown.filter((r) => !r.busy).length;
  const booked = rows.filter((r) => r.ok && r.busy).length;
  const chips: [string, string][] = [
    ...cls.map((k) => ['cls:' + k, labels[k] ?? k] as [string, string]),
    ...(seats !== 'any' ? [['seats', W.seatChip(seats)] as [string, string]] : []),
    ...(trans !== 'any' ? [['trans', trans] as [string, string]] : []),
    ...(inst ? [['instant', W.instant] as [string, string]] : []),
    ...(young ? [['young', W.young] as [string, string]] : []),
    ...(make ? [['make', make] as [string, string]] : []),
    ...(modelOk ? [['model', modelOk] as [string, string]] : []),
    ...col.map((k) => ['col:' + k, k] as [string, string]),
    ...(max < maxP ? [['max', W.upTo(money(max * 100))] as [string, string]] : []),
    ...(quiz ? [['quiz', quizSummary(quiz)] as [string, string]] : []),
    ...(qText ? [['q', `"${qText}"`] as [string, string]] : [])
  ];
  const clearAll = () => { setCls([]); setSeats('any'); setTrans('any'); setInst(false); setYoung(false); setMake(''); setModel(''); setCol([]); setMax(maxP); setQ(''); setQuiz(null); };
  const removeChip = (k: string) => { if (k === 'make') { setMake(''); setModel(''); return; } if (k === 'model') { setModel(''); return; } if (k.startsWith('col:')) { setCol(col.filter((c) => c !== k.slice(4))); return; } if (k.startsWith('cls:')) setCls(cls.filter((c) => c !== k.slice(4))); else if (k === 'seats') setSeats('any'); else if (k === 'trans') setTrans('any'); else if (k === 'instant') setInst(false); else if (k === 'young') setYoung(false); else if (k === 'q') setQ(''); else if (k === 'quiz') setQuiz(null); else setMax(maxP); };
  const carHref = (slug: string) => {
    if (!hasDates) return `/cars/${slug}`;
    const q = new URLSearchParams({ from: dates.from, to: dates.to, tf, tt });
    if (mode === 'delivery') { q.set('deliver', '1'); q.set('collect', '1'); }
    return `/cars/${slug}?${q}`;
  };
  const heading = W.heading(hasDates, free, hasDates ? shortDate(dates.from) : '', hasDates ? shortDate(dates.to) : '', shown.length < cars.length);
  const openPanel = (e: { currentTarget: HTMLButtonElement }) => { openBtn.current = e.currentTarget; setPanel(true); };
  const closePanel = () => { setPanel(false); openBtn.current?.focus(); };
  const summary = [hasDates ? `${shortDate(dates.from)} to ${shortDate(dates.to)}` : W.anyDates, chips.length ? W.active(chips.length) : W.filters, plural(shown.length, 'car')].join(' · ');

  return (
    <div className={[loading && 'is-loading', folded && 'is-folded'].filter(Boolean).join(' ') || undefined}>
      <div ref={top} aria-hidden="true"></div>
      <section className={`fleet-bar${folded ? ' is-folded' : ''}${trip ? ' is-trip' : ''}`} aria-label="Dates and sorting" ref={bar}>
        <div className="wrap fleet-bar__trip">
          <button type="button" className="fleet-bar__open" aria-expanded={false} aria-controls="fleet-options" data-testid="fleet-trip" ref={tripBtn} onClick={() => { setFolded(false); setTrip(true); requestAnimationFrame(() => foldBtn.current?.focus()); }}>
            <Icon name="cal" /><span><b>{hasDates ? `${shortDate(dates.from)} to ${shortDate(dates.to)}` : 'Trip dates'}</b><span className="small muted">{hasDates ? `${plural(shown.length, 'car')} · times and sort` : 'See prices, set times and sort'}</span></span>
          </button>
          <button type="button" className="btn btn--ghost btn--sm" aria-expanded={panel} aria-controls="filter-panel" data-testid="fleet-trip-filters" onClick={openPanel}>Filters{chips.length ? ` (${chips.length})` : ''}</button>
        </div>
        <div className="fleet-bar__fold" id="fleet-options" data-testid="fleet-options">
          <div className="wrap fleet-bar__in">
            <div className="field fleet-bar__dates">
              <DateRange id="fl" from={dates.from} to={dates.to} min={today} today={today} maxDays={maxDays} onChange={(v) => startTransition(() => setDates(v))} />
            </div>
            <TimeSelect id="fl-tf" label={W.pickupTime} value={tf} onChange={setTf} />
            <TimeSelect id="fl-tt" label={W.returnTime} value={tt} onChange={setTt} />
            <div className="field fleet-bar__sort">
              <label className="label" htmlFor="fl-sort">{W.sortBy}</label>
              <select className="select" id="fl-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
                {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <button type="button" className="btn btn--ghost fleet-bar__filters" aria-expanded={panel} aria-controls="filter-panel" onClick={openPanel}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h14M6 10h8M8.5 14h3" fill="none" stroke="currentColor" strokeWidth="2" /></svg>Filters<b>{chips.length ? ` (${chips.length})` : ''}</b>
            </button>
          </div>
        </div>
        <div className="wrap fleet-bar__tog">
          <button type="button" className="fleet-bar__toggle" aria-expanded={!folded} aria-controls="fleet-options" data-testid="fleet-fold" ref={foldBtn} onClick={() => { if (trip) { setTrip(false); requestAnimationFrame(() => tripBtn.current?.focus()); } else setFolded(!folded); }}>
            {folded ? <><span className="vh">Show dates and filters: </span><span className="fleet-bar__sum">{summary}</span></> : <span className="vh">Hide dates and filters</span>}
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 12.5l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
          </button>
        </div>
      </section>
      <section className="section--tight fleet-main">
        <div className="wrap fleet-layout">
          <aside className={`filters${panel ? ' is-open' : ''}`} id="filter-panel" aria-label="Filters" onKeyDown={(e) => { if (e.key === 'Escape' && panel) closePanel(); }}>
            <form onSubmit={(e) => e.preventDefault()}>
              <span className="filters__grip" aria-hidden="true"></span>
              <div className="filters__head"><h2 className="d3">{W.filters}</h2><button type="button" className="modal__close" aria-label="Close filters" onClick={closePanel}>×</button></div>
              <div className="filters__group"><button type="button" className="btn btn--ghost filters__quiz" data-testid="fleet-quiz-open" onClick={() => setQuizOpen(true)}>{QUIZ.open}</button></div>
              <fieldset className="filters__group"><legend>{W.type} <span className="small muted">{W.anyOf}</span></legend>
                {classes.map((c) => (
                  <label className="check" key={c}><input type="checkbox" name="cls" value={c} checked={cls.includes(c)} onChange={(e) => setCls(e.target.checked ? [...cls, c] : cls.filter((x) => x !== c))} /><span>{labels[c] ?? c}</span></label>
                ))}
              </fieldset>
              <div className="filters__group">
                <label className="check"><input type="checkbox" name="instant" checked={inst} onChange={(e) => setInst(e.target.checked)} data-testid="filter-instant" /><span>{W.instant} <span className="small muted">{W.instantNote}</span></span></label>
                {/* only when it would narrow the list: today every car takes them */}
                {(young || cars.some((c) => !c.allows_18_to_20)) && <label className="check"><input type="checkbox" name="young" checked={young} onChange={(e) => setYoung(e.target.checked)} data-testid="filter-young" /><span>{W.young}</span></label>}
              </div>
              <fieldset className="filters__group"><legend>{W.seats}</legend>
                <div className="seg">{SEATS.map(([v, l]) => <label key={v}><input type="radio" name="seats" value={v} checked={seats === v} onChange={() => setSeats(v)} />{l}</label>)}</div>
              </fieldset>
              <div className="filters__group">
                <label className="filters__legend" htmlFor="fl-make">{W.make}</label>
                <select className="select" id="fl-make" value={make} onChange={(e) => { setMake(e.target.value); setModel(''); }}>
                  <option value="">{W.anyMake}</option>{makes.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                <label className="filters__legend" htmlFor="fl-model">{W.model}</label>
                <select className="select" id="fl-model" value={modelOk} onChange={(e) => setModel(e.target.value)}>
                  <option value="">{W.anyModel}</option>{tree.map((g) => {
                    const opts = g.families.map((f) => <option key={f.model} value={f.model}>{f.model} ({f.count})</option>);
                    return make || tree.length === 1 ? opts : <optgroup key={g.make} label={g.make}>{opts}</optgroup>;
                  })}
                </select>
              </div>
              {colours.length > 1 && <fieldset className="filters__group"><legend>{W.colour} <span className="small muted">{W.anyOf}</span></legend>
                {colours.map((c) => <label className="check" key={c}><input type="checkbox" name="colour" value={c} checked={col.includes(c)} onChange={(e) => setCol(e.target.checked ? [...col, c] : col.filter((x) => x !== c))} /><span>{c}</span></label>)}
              </fieldset>}
              <fieldset className="filters__group"><legend>{W.transmission}</legend>
                <div className="seg">{TRANS.map(([v, l]) => <label key={v}><input type="radio" name="trans" value={v} checked={trans === v} onChange={() => setTrans(v)} />{l}</label>)}</div>
              </fieldset>
              <div className="filters__group">
                <label className="filters__legend" htmlFor="fl-max">{W.rate}</label>
                <input className="range" type="range" id="fl-max" min={minP} max={maxP} step={10} value={max} aria-describedby="fl-max-out"
                  style={{ ['--fill' as string]: `${((max - minP) / Math.max(1, maxP - minP)) * 100}%` }} onChange={(e) => setMax(Number(e.target.value))} />
                <p className="small strong num" id="fl-max-out">{max >= maxP ? W.anyPrice : W.upToADay(money(max * 100))}</p>
              </div>
              {hasDates && <div className="filters__group">
                <label className="check"><input type="checkbox" role="switch" className="switch" checked={showBooked} onChange={(e) => setShowBooked(e.target.checked)} /><span>{W.showBooked}</span></label>
              </div>}
              <div className="filters__foot">
                <button type="button" className="btn btn--quiet" onClick={clearAll}>{W.clearAll}</button>
                <button type="button" className="btn btn--primary" onClick={closePanel}>{shown.length ? W.show(plural(shown.length, 'car')) : W.noneMatch}</button>
              </div>
            </form>
          </aside>
          <div className="fleet-results">
            <div className="fleet-results__head">
              <p className="d3" aria-live="polite">{heading}</p>
              <div className="chips">
                {chips.map(([k, l]) => <button key={k} type="button" className="chip" onClick={() => removeChip(k)}><span className="vh">{W.removeFilter} </span>{l}<i aria-hidden="true">×</i></button>)}
                {chips.length > 1 && <button type="button" className="chip chip--clear" onClick={clearAll}>{W.clearAll}</button>}
              </div>
            </div>
            {failed && <p className="alert alert--warn"><span className="alert__title">{W.noLive}</span><span>{W.noLiveBody}</span></p>}
            {hasDates && booked > 0 && !showBooked && <p className="alert"><span>{W.someBooked}</span> <button type="button" className="link" onClick={() => setShowBooked(true)}>{W.showAnyway}</button></p>}
            {loading && <ul className="fleet-grid fleet-grid--skeleton" aria-hidden="true">{Array.from({ length: 3 }, (_, i) => <li key={i}><div className="skeleton sk-img"></div><div className="skeleton sk-title"></div><div className="skeleton sk-line" style={{ width: '40%' }}></div></li>)}</ul>}
            <ul className="fleet-grid" id="fleet-grid" hidden={!shown.length} aria-busy={loading || undefined}>
              <FleetCards rows={shown.map(({ c, busy, a }) => ({ c, busy, href: carHref(c.slug), price: a ? money(a.rental_charge_cents) : undefined, unit: a ? W.card.days(a.billable_days, money(a.total_cents, { cents: true })) : sort === 'deposit' ? W.withDeposit(money(c.deposit_cents)) : undefined }))}
                labels={labels} photosMax={cardPhotoCap(gate)} />
            </ul>
            {!shown.length && (
              <div className="empty">
                <p className="d2">{hasDates && booked ? W.emptyBooked : W.empty}</p>
                <p className="muted measure">{hasDates && booked ? W.emptyBookedBody : W.emptyBody}</p>
                <div className="row">
                  <button type="button" className="btn" onClick={clearAll}>{W.clearFilters}</button>
                  <button type="button" className="btn btn--ghost" onClick={() => setDates({ from: '', to: '' })}>{W.clearDates}</button>
                  {hasDates && !inside && <button type="button" className="btn btn--ghost" onClick={() => router.push('/contact?topic=dates')}>{W.askUs}</button>}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
      {dialog}
      <FleetQuiz open={quizOpen} initial={quiz} onClose={() => setQuizOpen(false)} onApply={(a) => { setQuiz(a); setQuizOpen(false); setPanel(false); }} />
    </div>
  );
}
