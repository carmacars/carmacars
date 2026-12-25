'use client';
import { InfoTip } from '@/components/InfoTip';
import { useEffect, useId, useRef, useState } from 'react';
import { publicRead } from '@/lib/browser-rpc';
import { motionOK } from '@/lib/motion';
import { money } from '@/lib/format';
import { YearMakeModel } from '@/features/vin/VinEntry';
import { VinScan } from '@/features/vin/VinScan';
import type { CarEdits } from '@/features/vin/entry';
import { cleanVin } from '@/features/vin/vin';
import { lookupVin } from '@/server/actions/apply';
import { CALC_WORDS as W, DAYS, OWN_COSTS, SHARE, afterOwnCosts, estimate, monthlyAt, occupancyDays, type CalcData, type OwnCosts } from './earnings';
import { applyHref } from './apply-schema';

// The earnings calculator (migration 0354, docs/changes/2026-11-06-owner-earnings-calculator.md): on List your car near
// the top, and compact at the start of the application. Every number is worked out here from the page's small JSON
// (public.owner_calc_data; the application reads it once from the database API, kept for the tab): moving a slider asks
// nothing of the server. The car by year, make and model (the lists of Add a car) or by its VIN (one look-up).
// 5141 (the owner, Nov 27): the owner's rule sets the month: at 80% occupancy a typical car makes about $1,200 for its owner,
// never under $800, more for a newer car or a class in higher demand; an old car of a premium make is not priced as premium.
// The days start at the occupancy (Program settings), the share and the season move the month, a year is its twelve months
// added up over the GTA season, and the result says plainly that it is a rough estimate, not a promise.

const KEY = 'cc_owner_calc';
const dollars = (cents: number) => money(Math.round(cents / 100) * 100);

/** A number that runs to its new value (never under reduced motion). */
function useRunning(target: number) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current; from.current = target;
    if (start === target || !motionOK()) { setShown(target); return; }
    const t0 = performance.now(); let raf = 0;
    const step = (now: number) => { const k = 1 - Math.pow(1 - Math.min(1, (now - t0) / 450), 3); setShown(Math.round(start + (target - start) * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return shown;
}
function Running({ cents, className, testId }: { cents: number; className?: string; testId?: string }) {
  const v = useRunning(cents);
  return <b className={className} data-testid={testId} data-value={Math.round(cents / 100)} data-moving={v !== cents || undefined}>{dollars(v)}</b>;
}

export function EarningsCalculator({ data: given = null, compact = false }: { data?: CalcData | null; compact?: boolean }) {
  const uid = useId().replace(/[^\w-]/g, '');
  const [data, setData] = useState<CalcData | null>(given);
  const [car, setCar] = useState<CarEdits>({});
  const [by, setBy] = useState<'list' | 'vin'>('list');
  const [vin, setVin] = useState('');
  const [vinMsg, setVinMsg] = useState('');
  const [body, setBody] = useState<string | null>(null);
  const [days, setDays] = useState<number>(() => occupancyDays(given));
  const touched = useRef(false);
  const [share, setShare] = useState<number>(SHARE.start);
  const [insurance, setInsurance] = useState(false);
  // REQ-540: the owner's own monthly costs, in dollars as typed
  const [own, setOwn] = useState<Record<string, string>>({});

  // the application reads the numbers once (the database API with the anon key: no Worker work), kept for the tab
  useEffect(() => {
    if (given) return;
    let live = true;
    let kept: CalcData | null = null;
    try { const c = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { at: number; v: CalcData } | null; if (c && Date.now() - c.at < 30 * 60_000) kept = c.v; } catch { /* none */ }
    void (kept ? Promise.resolve(kept) : publicRead<CalcData>('owner_calc_data', {})).then((v) => {
      if (!live || !v) return;
      setData(v);
      if (!touched.current) setDays(occupancyDays(v));
      if (!kept) { try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), v })); } catch { /* none */ } }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [given]);

  const lookUp = async (typed?: string) => {
    const v = cleanVin(typed ?? vin);
    if (v.length !== 17) { setVinMsg(W.vinLen); return; }
    setVinMsg(W.vinLooking);
    const r = await lookupVin(v);
    if (!r.ok) { setVinMsg(r.message); return; }
    const d = r.data.decode as { year?: number | null; make?: string | null; model?: string | null; trim?: string | null; body_class?: string | null } | null;
    if (!d?.make) { setVinMsg(W.vinNone); setBy('list'); return; }
    setCar({ year: String(d.year ?? ''), make: d.make ?? '', model: d.model ?? '', trim: d.trim ?? '' });
    setBody(d.body_class ?? null);
    setVinMsg(W.vinFound([d.year, d.make, d.model, d.trim].filter(Boolean).join(' ')));
  };

  const chosen = !!(car.make && car.model);
  const at = data && chosen ? monthlyAt(data, { year: Number(car.year) || null, make: car.make, model: car.model, trim: car.trim ?? null, body }) : null;
  const fees = data?.fees ?? { insurance_cents: null, tracker_cents: null };
  const occ = occupancyDays(data);
  const e = at ? estimate({ at: at.cents, days, occupancyDays: occ, sharePct: share, fees, season: data?.season, discountPct: data?.discount_pct }) : null;
  const peak = e ? Math.max(1, ...e.months.map((m) => m.days)) : 1;
  const insuranceInFees = fees.insurance_cents !== null;
  const ownCents: OwnCosts = Object.fromEntries(OWN_COSTS.map((c) => [c.key, Math.round((Number(own[c.key]) || 0) * 100)]));
  const after = e ? afterOwnCosts(e.average, ownCents, insuranceInFees) : null;
  const fill = (v: number, min: number, max: number) => ({ ['--fill' as string]: `${((v - min) / (max - min)) * 100}%` });

  return (
    <section className={`ecalc${compact ? ' ecalc--compact' : ''}`} aria-labelledby={`${uid}-h`} data-testid="earnings-calculator">
      <div className="ecalc__in">
        <div className="ecalc__inputs stack">
          <h2 className={compact ? 'd4' : 'd2'} id={`${uid}-h`}>{compact ? W.hCompact : W.h}</h2>
          {!compact && <p className="muted">{W.lead(occ, dollars(data?.target?.typical_cents ?? 120000))}</p>}
          <div className="ecalc__byrow"><div className="seg ecalc__by" role="radiogroup" aria-label="Your car by">
            <label><input type="radio" name={`${uid}-by`} checked={by === 'list'} onChange={() => setBy('list')} /><span>{W.byList}</span></label>
            <label><input type="radio" name={`${uid}-by`} checked={by === 'vin'} onChange={() => setBy('vin')} data-testid="ecalc-by-vin" /><span>{W.byVin}</span></label>
          </div><InfoTip k="vin" topic="VIN" /></div>
          {by === 'list'
            ? <YearMakeModel value={car} onChange={(c) => { setCar(c); setBody(null); }} prefix="ecalc" />
            : <div className="field">
                <span className="label-line"><label className="label" htmlFor={`${uid}-vin`}>VIN</label><InfoTip k="vin" topic="VIN" /></span>
                <div className="row ecalc__vin">
                  <input className="input" id={`${uid}-vin`} value={vin} maxLength={20} autoComplete="off" spellCheck={false} onChange={(e) => setVin(e.target.value.toUpperCase())}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void lookUp(); } }} aria-describedby={`${uid}-vin-m`} data-testid="ecalc-vin" data-guide="ecalc-vin" />
                  <button type="button" className="btn" onClick={() => void lookUp()}>{W.lookUp}</button>
                </div>
                {/* release 28: the VIN from the door-jamb barcode or a photo, then looked up at once */}
                <VinScan prefix="ecalc" compact onVin={(v) => { setVin(v); void lookUp(v); }} />
                <p className="hint" id={`${uid}-vin-m`} aria-live="polite">{vinMsg || W.vinHint}</p>
              </div>}
          <div className="field ecalc__slider">
            <div className="ecalc__lab"><label className="label" htmlFor={`${uid}-days`}>{W.days}</label><output htmlFor={`${uid}-days`} className="num" data-testid="ecalc-days-out">{W.daysOut(days)}</output></div>
            <input className="range" type="range" id={`${uid}-days`} min={DAYS.min} max={DAYS.max} step={1} value={days} style={fill(days, DAYS.min, DAYS.max)}
              onChange={(e) => { touched.current = true; setDays(Number(e.target.value)); }} aria-valuetext={`${days} days`} aria-describedby={`${uid}-days-h`} data-testid="ecalc-days" />
            <p className="hint" id={`${uid}-days-h`}>{W.daysHint(occ)}</p>
          </div>
          <div className="field ecalc__slider">
            <div className="ecalc__lab"><label className="label" htmlFor={`${uid}-share`}>{W.share} <span className="opt">{W.shareOpt}</span></label><output htmlFor={`${uid}-share`} className="num" data-testid="ecalc-share-out">{share}%</output></div>
            <input className="range" type="range" id={`${uid}-share`} min={SHARE.min} max={SHARE.max} step={5} value={share} style={fill(share, SHARE.min, SHARE.max)}
              onChange={(e) => setShare(Number(e.target.value))} aria-valuetext={`${share} percent`} data-testid="ecalc-share" />
          </div>
          {/* REQ-540: the five costs of owning the car, each a month, typed by the owner */}
          <fieldset className="ecalc__costs" data-testid="ecalc-costs">
            <legend className="label">{W.costs} <span className="opt">{W.costsOpt}</span></legend>
            {OWN_COSTS.map((c) => {
              const fleet = c.key === 'insurance' && insuranceInFees;
              return (
                <div className="field ecalc__cost" key={c.key}>
                  <label className="label" htmlFor={`${uid}-c-${c.key}`}>{c.label}</label>
                  {fleet
                    ? <p className="hint" id={`${uid}-c-${c.key}`} data-testid="ecalc-cost-insurance-fleet">{W.fleetIns(dollars(fees.insurance_cents ?? 0))}</p>
                    : <input className="input num" id={`${uid}-c-${c.key}`} type="number" inputMode="decimal" min={0} max={20000} step={1} placeholder="0" value={own[c.key] ?? ''}
                        onChange={(ev) => setOwn((o) => ({ ...o, [c.key]: ev.target.value }))} aria-describedby={`${uid}-c-${c.key}-h`} data-testid={`ecalc-cost-${c.key}`} />}
                  {!fleet && <p className="hint" id={`${uid}-c-${c.key}-h`}>{c.hint}</p>}
                </div>
              );
            })}
          </fieldset>
          <label className="switch ecalc__ins"><input type="checkbox" role="switch" className="switch" checked={insurance} onChange={(e) => setInsurance(e.target.checked)} data-testid="ecalc-insurance" /><span>{W.cheaper}</span></label>
        </div>

        <div className="ecalc__out on-dark" aria-live="polite" data-testid="ecalc-result" data-guide="ecalc-result">
          {!data && <p className="muted">{W.loading}</p>}
          {data && !chosen && <><p className="ecalc__kicker">{W.kicker}</p><p className="ecalc__big ecalc__big--wait">{W.pick}</p><p className="small ecalc__note">{W.pickNote}</p></>}
          {e && at && <>
            <p className="ecalc__kicker" data-testid="ecalc-class">{W.klass(at.label, at.age, dollars(e.listedCents), at.floored)}</p>
            <p className="ecalc__big"><Running cents={e.average} testId="ecalc-monthly" /> <span>{W.month(e.beforeFees)}</span></p>
            <p className="ecalc__year"><Running cents={e.yearly} testId="ecalc-yearly" /> <span>{W.year1}</span></p>
            <p className="ecalc__range" data-testid="ecalc-range">From <b className="num">{dollars(e.slow.net)}</b> in a slow month ({e.slow.name}) to <b className="num">{dollars(e.busy.net)}</b> in a busy one ({e.busy.name}).</p>
            {/* the year by month: the GTA season. The bars are for the eye; the sentence above and the list under them say the same */}
            <div className="ecalc__season" data-testid="ecalc-season">
              <p className="ecalc__season-h">{W.seasonH}</p>
              <ol className="ecalc__bars" aria-label="Rented days by month">{e.months.map((m) => (
                <li key={m.key} className={m.key === e.busy.key ? 'is-busy' : m.key === e.slow.key ? 'is-slow' : undefined} style={{ ['--h' as string]: `${Math.round((m.days / peak) * 100)}%` }}>
                  <span className="ecalc__bar" aria-hidden="true" /><span className="ecalc__bar-n num">{m.days}</span><abbr title={m.name}>{m.name.slice(0, 1)}</abbr><span className="vh">: {m.days} days, {dollars(m.net)}</span></li>))}</ol>
            </div>
            <dl className="ecalc__lines">
              <div><dt>{W.revenue}</dt><dd className="num"><Running cents={e.revenueAverage} /></dd></div>
              <div><dt>{W.yourShare(share)}</dt><dd className="num"><Running cents={e.shareAverage} /></dd></div>
              <div><dt>{W.fees}</dt><dd data-testid="ecalc-fees">{e.fees !== null ? <>−<Running cents={e.fees} /></> : W.feesQuoted}</dd></div>
              {after && after.costs > 0 && <>
                <div><dt>{W.ownCosts}</dt><dd className="num" data-testid="ecalc-own-costs">−<Running cents={after.costs} /></dd></div>
                <div><dt>{W.left}</dt><dd className="num" data-testid="ecalc-after-costs">{after.left < 0 ? '−' : ''}<Running cents={Math.abs(after.left)} /></dd></div>
              </>}
            </dl>
            {insurance && <div className="ecalc__ins-box" data-testid="ecalc-insurance-box">
              <p><b>On our fleet policy:</b> {fees.insurance_cents !== null ? <>{dollars(fees.insurance_cents)} a month for insurance{fees.tracker_cents !== null ? <>, plus {dollars(fees.tracker_cents)} for the tracker</> : null}.</> : 'the insurance fee is quoted in your agreement.'}</p>
              <p>In your slowest month ({e.slow.name}, {e.slow.days} days rented) your share is <b className="num" data-testid="ecalc-low">{dollars(e.slow.share)}</b>{e.fees !== null ? <>, {e.slow.net >= 0 ? `${dollars(e.slow.net)} after fees` : `${dollars(-e.slow.net)} short of the fees`}</> : ' before fees'}.</p>
            </div>}
            {e.short > 0 && <p className="ecalc__warn" data-testid="ecalc-short">{W.short(e.short)}</p>}
            <div className="ecalc__disclaimer" role="note" data-testid="ecalc-disclaimer">
              <b>{W.roughH}</b>
              <span>{W.rough}</span>
            </div>
            {/* 0344: the application starts with this car and estimate, and its lead carries them */}
            {!compact && <p><a className="btn btn--primary" href={applyHref({ year: Number(car.year) || undefined, make: car.make, model: car.model, vin: by === 'vin' ? cleanVin(vin) : undefined, estimate_cents: e.average > 0 ? e.average : undefined })} data-testid="ecalc-apply">{W.apply}</a></p>}
          </>}
        </div>
      </div>
    </section>
  );
}
