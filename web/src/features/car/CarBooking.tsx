'use client';
import Link from '@/components/Link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar } from '@/features/calendar/Calendar';
import { TimeSelect } from '@/features/calendar/TimeSelect';
import { blocksFromCalendar, clash, timeProblem, type Block } from '@/features/calendar/availability';
import { Estimate, Tween, useQuote, type LabelTokens } from '@/features/booking/Estimate';
import { browserRpc } from '@/lib/browser-rpc';
import { addDays, clock, shortDate, torontoInstant, torontoMinutesNow, torontoToday, validIso, validTime } from '@/lib/dates';
import { money } from '@/lib/format';
import { partDay, rentalDays } from '@/lib/rental-days';
import { AddonPicker, useAddonOptions } from '@/features/addons/AddonPicker';
import { addonsPayload, type AddonChoice } from '@/features/addons/model';
import { FreeInstead } from '@/features/booking/FreeInstead';
import { SampleMatch } from '@/features/booking/SampleMatch';
import { gateOn, type GateRules } from '@/features/phone-gate/rules';
import { usePhoneGate, useGatePassed } from '@/features/phone-gate/usePhoneGate';
import { RequestNotice } from '@/features/booking/RequestNotice';
import { BookChoice, useInstantOffer, type BookHow } from '@/features/booking/BookChoice';
import { BOOKING as W } from './booking-copy';

export interface CarBookingProps {
  vehicleId: string; slug: string; name: string; deliveryFee: number; pickupFee: number;
  rates: { daily: number; weekend: number; weekly: number; monthly: number; multi?: number | null };
  maxDays: number; noticeMinutes: number; tokens: LabelTokens & { notice: string; turnaround: string; offerHours: string; hst: string; fullAge: string; youngA: string; youngB: string };
  allowsYoung: boolean;
  /** REQ-1311: the car's class, and the example cars never offered instead of it */
  cls: string; examples: string[];
  /** 0102: a sample (example) car offers the best real car free for the chosen dates */
  isSample?: boolean;
  /** r50 hotfix2 (5114): the car may be booked at once (the fleet read says; false for sample cars and owners kept off it) */
  instantBook?: boolean;
  /** 0280: the phone number box (site_facts().phone_gate) */
  gate?: GateRules | null;
}

const NO_BLOCKS: Block[] = [];

export const AGE_BANDS = { '26_plus': 'fullAge', '21_to_25': 'youngB', '18_to_20': 'youngA' } as const;
export type AgeBand = keyof typeof AGE_BANDS;

/** The car's unavailable stretches for the next six months (public_vehicle_calendar, anonymous). */
export function useBlocks(vehicleId: string | null) {
  const [got, setGot] = useState<{ id: string; blocks: Block[]; failed: boolean } | null>(null);
  useEffect(() => {
    if (!vehicleId) return;
    let live = true; const today = torontoToday();
    type Row = { unavailable_from: string; unavailable_to: string };
    // one quiet retry before the visitor is told the calendar did not load (Nov 14)
    const ask = () => browserRpc<Row[]>('public_vehicle_calendar', { p_vehicle: vehicleId, p_from: today, p_to: addDays(today, 183) });
    // REQ-899: when the browser's own read is cancelled twice, the website's shared read (longer deadline, kept copy) answers
    const viaSite = () => fetch(`/api/availability?v=${vehicleId}&from=${today}&to=${addDays(today, 183)}`).then(async (r) => { if (!r.ok) throw new Error('busy'); return ((await r.json()) as { data: Row[] }).data; });
    ask().catch(() => new Promise<Row[]>((ok, no) => { setTimeout(() => { if (live) ask().then(ok, () => viaSite().then(ok, no)); else no(new Error('gone')); }, 1200); }))
      .then((rows) => { if (live) setGot({ id: vehicleId, blocks: blocksFromCalendar(rows), failed: false }); })
      .catch(() => { if (live) setGot({ id: vehicleId, blocks: [], failed: true }); });
    return () => { live = false; };
  }, [vehicleId]);
  const mine = got && got.id === vehicleId ? got : null;
  return { blocks: useMemo(() => mine?.blocks ?? [], [mine]), failed: mine?.failed ?? false };
}

/** r40 (2421): the hours Fleet takes to answer when this device's renter has Any car, any time (the cookie the account
 *  pages set), else null. A hint only: the database checks the tier again when the request is sent. */
function useAnyCar(): number | null {
  const [h, setH] = useState<number | null>(null);
  useEffect(() => {
    const v = Number(document.cookie.split('; ').find((c) => c.startsWith('cc-anycar='))?.split('=')[1] ?? '');
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Number.isFinite(v) && v >= 1 && v <= 72) setH(v);
  }, []);
  return h;
}

/** Today in Toronto, again when the tab comes back after midnight (2026-11-06: a car page left open overnight kept
 *  yesterday as its first day, and its calendar the month before). */
export function useToday() {
  const [, bump] = useState(0);
  const today = torontoToday();
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible' && torontoToday() !== today) bump((n) => n + 1); };
    document.addEventListener('visibilitychange', on); window.addEventListener('focus', on);
    const t = window.setInterval(on, 60_000);
    return () => { document.removeEventListener('visibilitychange', on); window.removeEventListener('focus', on); window.clearInterval(t); };
  }, [today]);
  return today;
}

export function CarBooking(p: CarBookingProps) {
  const sp = useSearchParams();
  const today = useToday();
  const { blocks, failed } = useBlocks(p.vehicleId);
  const [from, setFrom] = useState(() => (validIso(sp.get('from')) && sp.get('from')! >= today ? sp.get('from')! : ''));
  const [to, setTo] = useState(() => (validIso(sp.get('to')) && from && sp.get('to')! >= from ? sp.get('to')! : ''));
  const [tf, setTf] = useState(validTime(sp.get('tf')) ? sp.get('tf')! : '10:00');
  const [tt, setTt] = useState(validTime(sp.get('tt')) ? sp.get('tt')! : '10:00');
  const [deliver, setDeliver] = useState(!!sp.get('deliver'));
  const [collect, setCollect] = useState(!!sp.get('collect'));
  const [age, setAge] = useState<AgeBand>(() => { const a = sp.get('age') as AgeBand | null; return a && a in AGE_BANDS ? a : '26_plus'; });
  const [clashNote, setClashNote] = useState('');
  const [taken, setTaken] = useState<{ from: string; to: string } | null>(null);
  // r40 (2421): a Platinum renter's Any car, any time: taken dates may be picked; the request goes to Fleet first
  const anyCarHours = useAnyCar();
  const open = anyCarHours !== null;
  // 0066: add-ons chosen here are priced live and carried to the request (?addons=code:count:hours)
  const [addons, setAddons] = useState<AddonChoice[]>(() => (sp.get('addons') ?? '').split(',').map((x) => x.split(':'))
    .filter(([c]) => /^[a-z0-9_]{2,40}$/.test(c ?? '')).map(([c, n, h]) => ({ code: c!, quantity: Math.min(Math.max(Number(n) || 1, 1), 20), hours: h ? Number(h) || null : null })));
  const checked = useRef(false);
  // r50 (3900): Book instantly or Request to book (the default); carried to the booking flow as ?how=instant
  const [how, setHow] = useState<BookHow>(() => (sp.get('how') === 'instant' ? 'instant' : 'request'));
  const instantOk = useInstantOffer();
  // 0280: picking dates and seeing whether this car is free for them is always open; the booked days on the calendar
  // (the full availability) show once a mobile number was given on this device
  const passed = useGatePassed();
  const { ask, dialog } = usePhoneGate(p.gate);
  const gated = gateOn(p.gate, 'dates') && !passed;

  // dates carried from the fleet that this car cannot do are cleared, with a note
  useEffect(() => {
    if (checked.current || open || !blocks.length || !from || !to) return;
    checked.current = true;
    if (clash(from, tf, to, tt, blocks)) {
      // the calendar arrived after the page: the carried dates are taken, so clear them once
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setClashNote(W.clash(shortDate(from), shortDate(to)));
      setTaken({ from, to });
      setFrom(''); setTo('');
    }
  }, [blocks, from, to, tf, tt, open]);

  const ready = !!(from && to);
  const options = useMemo(() => ({
    pickup_method: deliver ? 'delivered' : 'collected', return_method: collect ? 'picked_up' : 'returned',
    ...(deliver ? { pickup_location: { kind: 'delivery' } } : {}), ...(collect ? { return_location: { kind: 'delivery' } } : {}),
    drivers: [{ role: 'renter', age_band: age }], addons: addonsPayload(addons)
  }), [deliver, collect, age, addons]);
  const { options: addonOptions } = useAddonOptions(p.vehicleId, ready ? from : undefined, ready ? to : undefined, tf, tt);
  const { q, error, loading } = useQuote(ready ? { vehicleId: p.vehicleId, from, to, tf, tt, options } : null);
  const problem = ready ? timeProblem({ name: p.name, from, tf, to, tt, blocks: open ? NO_BLOCKS : blocks, todayIso: today, nowMinutes: torontoMinutesNow(), noticeMinutes: p.noticeMinutes, noticeText: p.tokens.notice, turnaroundText: p.tokens.turnaround }) : '';

  const query = new URLSearchParams();
  if (ready) { query.set('from', from); query.set('to', to); query.set('tf', tf); query.set('tt', tt); }
  // instant only for a real car on dates it shows free (Any car, any time on taken dates is a request for Fleet)
  const carInstantOk = !p.isSample && p.instantBook !== false && !(ready && (problem || clash(from, tf, to, tt, blocks)));
  const instant = how === 'instant' && instantOk.canBookNow && carInstantOk;
  if (instant) query.set('how', 'instant');
  if (deliver) query.set('deliver', '1'); if (collect) query.set('collect', '1'); if (age !== '26_plus') query.set('age', age);
  const chosen = addons.filter((c) => c.quantity > 0);
  if (chosen.length) query.set('addons', chosen.map((c) => [c.code, c.quantity, c.hours ?? ''].join(':').replace(/:$/, '')).join(','));
  const href = `/book/${p.slug}${query.size ? '?' + query : ''}`;

  useEffect(() => {
    const s = query.toString();
    window.history.replaceState(null, '', `/cars/${p.slug}${s ? '?' + s : ''}${window.location.hash}`);
    window.dispatchEvent(new CustomEvent('cc:estimate', { detail: { href, total: q && ready ? q.total_cents : null, days: q?.billable_days ?? null, from, to, tf, tt } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [href, q, ready]);

  return (
    <section className="car-sec" aria-labelledby="h-dates">
      <h2 className="d2" id="h-dates">{W.title}</h2>
      {open && <p className="alert alert--ok" data-testid="any-car-note"><span className="alert__title">{W.anyCar}</span><span>{W.anyCarBody(anyCarHours)}{ready && clash(from, tf, to, tt, blocks) ? W.anyCarTaken : ''}</span></p>}
      {clashNote && <p className="alert alert--warn"><span className="alert__title">{W.taken}</span><span>{clashNote}</span></p>}
      {clashNote && taken && <FreeInstead slug={p.slug} cls={p.cls} daily={p.rates.daily} from={taken.from} to={taken.to} tf={tf} tt={tt} blocks={blocks} noticeMinutes={p.noticeMinutes} examples={p.examples} options={options}
        onDates={(v) => { setFrom(v.from); setTo(v.to); setClashNote(''); }} />}
      {failed && <p className="alert alert--warn"><span className="alert__title">{W.noLive}</span><span>{W.noLiveBody}</span></p>}
      <div className="booking">
        <div className="booking__cal">
          <p className="small booking__full" data-testid="full-availability">{gated
            ? <button type="button" className="link" onClick={() => void ask('dates', () => undefined)} data-testid="see-full-availability">{W.seeFull}</button>
            : <span className="muted">{W.crossed}</span>}</p>
          <Calendar months={1} min={today} today={today} maxDays={p.maxDays} blocks={gated || open ? NO_BLOCKS : blocks} from={from} to={to}
            onChange={(v) => { setFrom(v.from); setTo(v.to); if (v.to) setClashNote(''); }} />
          <div className="field-row booking__times">
            <TimeSelect id="car-tf" label={W.pickupTime} value={tf} onChange={setTf} />
            <TimeSelect id="car-tt" label={W.returnTime} value={tt} onChange={setTt} />
          </div>
          <div className="stack booking__opts">
            {p.deliveryFee > 0 && <label className="check"><input type="checkbox" role="switch" className="switch" name="deliver" checked={deliver} onChange={(e) => setDeliver(e.target.checked)} /><span>{W.deliver} <span className="muted num">{W.plusDistance(money(p.deliveryFee))}</span></span></label>}
            {p.pickupFee > 0 && <label className="check"><input type="checkbox" role="switch" className="switch" name="collect" checked={collect} onChange={(e) => setCollect(e.target.checked)} /><span>{W.collect} <span className="muted num">{W.plusDistance(money(p.pickupFee))}</span></span></label>}
            <div className="field">
              <label className="label" htmlFor="car-age">{W.age}</label>
              <select className="select" id="car-age" value={age} onChange={(e) => setAge(e.target.value as AgeBand)}>
                <option value="26_plus">{W.ageOlder(p.tokens.fullAge)}</option>
                <option value="21_to_25">{p.tokens.youngB}</option>
                {p.allowsYoung && <option value="18_to_20">{p.tokens.youngA}</option>}
              </select>
            </div>
            {addonOptions.length > 0 && (
              <details className="booking__addons" open={addons.length > 0} data-testid="car-addons">
                <summary className="label">{W.addons} <span className="opt">{W.optional}</span>{addons.length ? <span className="muted">{W.chosen(addons.length)}</span> : null}</summary>
                <AddonPicker idPrefix="car" compact options={addonOptions} value={addons} onChange={setAddons} />
              </details>
            )}
            <p className="small muted">{W.notice(p.tokens.notice)}</p>
          </div>
        </div>
        <div className="booking__est">
          <h3 className="d4">{W.estimate}</h3>
          {p.isSample && ready && <SampleMatch vehicleId={p.vehicleId} name={p.name} from={from} to={to} tf={tf} tt={tt}
            href={(slug) => `/book/${slug}?${new URLSearchParams({ from, to, tf, tt }).toString()}`} />}
          <Estimate q={q} error={error} loading={loading} from={ready ? from : ''} to={ready ? to : ''} tf={tf} tt={tt} rates={p.rates} hst={p.tokens.hst} maxDays={p.maxDays} labels={p.tokens} problem={problem} onAddDays={(n) => setTo(addDays(to, n))} />
          {!instant && <RequestNotice testId="car-request-notice" />}
          <BookChoice idPrefix="car" value={instant ? 'instant' : 'request'} onChange={setHow} canBookNow={instantOk.canBookNow} cardsOn={instantOk.cardsOn} carOk={carInstantOk} />
          <Link className="btn btn--primary btn--lg btn--block" href={href} data-book data-testid="car-book-go"><span>{instant ? W.instant : W.request}</span></Link>
          {/* REQ-1000 (the owner, Dec 11: said three times on one screen): a request is explained once, by the notice above */}
          {instant && <p className="small muted booking__assure" data-testid="car-instant-assure"><b>{W.instantAssure(instantOk.cardsOn)[0]}</b>{W.instantAssure(instantOk.cardsOn)[1]}</p>}
        </div>
      </div>
      {dialog}
    </section>
  );
}

// The sticky Request to book bar: appears once the car header has scrolled away, hides while the
// estimate's own button is on screen; carries the total from the estimate.
export function BookBar({ name, daily, slug }: { name: string; daily: number; slug: string }) {
  const [state, setState] = useState<{ href: string; total: number | null; days: number | null; from: string; to: string; tf: string; tt: string }>({ href: `/book/${slug}`, total: null, days: null, from: '', to: '', tf: '', tt: '' });
  const [on, setOn] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: Event) => setState((e as CustomEvent).detail);
    window.addEventListener('cc:estimate', h);
    return () => window.removeEventListener('cc:estimate', h);
  }, []);
  useEffect(() => {
    const top = document.querySelector('.car-top');
    if (!top || !('IntersectionObserver' in window)) return;
    let past = false; let ctaIn = false; let raf = 0; let tries = 0;
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => { if (e.target === top) past = !e.isIntersecting && e.boundingClientRect.top < 0; else ctaIn = e.isIntersecting; });
      setOn(past && !ctaIn);
    }, { threshold: 0 });
    io.observe(top);
    // the booking panel renders in the browser after this bar: watch its button once it exists
    const findCta = () => { const cta = document.querySelector('.booking__est [data-book]'); if (cta) io.observe(cta); else if (tries++ < 600) raf = requestAnimationFrame(findCta); };
    findCta();
    return () => { cancelAnimationFrame(raf); io.disconnect(); document.documentElement.style.setProperty('--bar-h', '0px'); };
  }, []);
  useEffect(() => { document.documentElement.style.setProperty('--bar-h', on && bar.current ? bar.current.offsetHeight + 'px' : '0px'); }, [on]);
  const ready = state.total !== null && state.days !== null && state.from && state.to;
  const span: [number, string, string] | null = ready ? [state.days!, torontoInstant(state.from, state.tf), torontoInstant(state.to, state.tt)] : null;
  return (
    <div className={`bookbar${on ? ' is-on' : ''}`} role="region" aria-label="Request to book" ref={bar} inert={!on}>
      <div className="wrap bookbar__in">
        <div className="bookbar__car"><b>{name}</b></div>
        <div className="bookbar__price">
          {ready ? <Tween className="num" cents={state.total!} /> : <b className="num">{W.barFrom(money(daily))}</b>}
          <span className="xs muted">{span ? `${rentalDays(...span)}, ${shortDate(state.from).split(', ')[1]} to ${shortDate(state.to).split(', ')[1]}${partDay(...span) ? ` at ${clock(state.tt)}` : ''}, with HST` : W.barPick}</span>
        </div>
        <a className="btn btn--quiet btn--sm bookbar__dates" href="#dates">{W.changeDates}</a>
        <Link className="btn btn--primary" href={state.href}>{state.href.includes('how=instant') ? W.instant : W.request}</Link>
      </div>
    </div>
  );
}
