'use client';
import { useId, useMemo, useState } from 'react';
import { DateInput } from '@/components/DateInput';
import { money } from '@/lib/format';
import { BLANK_CAR, carDefaults, carPayoutSchedule, fundCarLines, fundCars, investmentCalc, type CarInputs } from './calc';
import { longDate, monthLabel } from '../deck/returns';
import { FOOTNOTES } from '../deck/pitch';
import { CALC, CAR_FIELDS as CAR_FIELD_LIST, FUND_CAR } from '@/features/app-words/investor';

// The two interactive sheets of the investor portal's Model page, in the browser: the workbook's "Investment calculator"
// and "Fund a car (owner program)" (./calc.ts has the formulas). Nothing is sent anywhere; the download writes the same
// sheets with the same formulas.
const $ = (dollars: number) => money(Math.round(dollars * 100), { cents: true });
const $0 = (dollars: number) => money(Math.round(dollars) * 100);
const pct = (f: number) => `${+(f * 100).toFixed(2)}%`;
const num = (s: string) => Number(String(s).replace(/[$,%\s]/g, ''));

export function InvestmentCalculator({ amount, start, rate, lockupMonths, reinvest, minimum }: { amount: number; start: string; rate: number; lockupMonths: number; reinvest: boolean; minimum: number }) {
  const id = useId().replace(/:/g, '');
  const [amt, setAmt] = useState(String(amount));
  const [date, setDate] = useState(start);
  const [r, setR] = useState(String(+(rate * 100).toFixed(2)));
  const [re, setRe] = useState(reinvest);
  const a = num(amt), rr = num(r) / 100;
  const ok = Number.isFinite(a) && a > 0 && a <= 100_000_000 && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(rr) && rr >= 0 && rr <= 1;
  const res = useMemo(() => (ok ? investmentCalc({ amount: a, start: date, rate: rr, lockupMonths, reinvest: re }, minimum) : null), [ok, a, date, rr, lockupMonths, re, minimum]);
  return (
    <div className="im-calc" data-testid="model-calculator">
      <form className="pu-panel im-inputs" onSubmit={(e) => e.preventDefault()} aria-labelledby={`${id}-h`}>
        <h2 className="pu-title" id={`${id}-h`}>{CALC.inputs}</h2>
        <div className="im-fields">
          <div className="field">
            <label className="label" htmlFor={`${id}-a`}>{CALC.amount}</label>
            <input className="input" id={`${id}-a`} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} aria-describedby={`${id}-am`} data-testid="calc-amount" />
            <p className={`small${res?.belowMinimum ? ' im-warn' : ' muted'}`} id={`${id}-am`} role={res?.belowMinimum ? 'alert' : undefined}>{res?.belowMinimum ? CALC.below($0(minimum)) : CALC.minimum($0(minimum))}</p>
          </div>
          <div className="field">
            <label className="label" htmlFor={`${id}-d`}>{CALC.start}</label>
            <DateInput className="input" id={`${id}-d`} value={date} onChange={(e) => setDate(e.target.value)} data-testid="calc-start" />
          </div>
          <div className="field">
            <label className="label" htmlFor={`${id}-r`}>{CALC.rate}</label>
            <input className="input" id={`${id}-r`} inputMode="decimal" value={r} onChange={(e) => setR(e.target.value)} aria-describedby={`${id}-rm`} data-testid="calc-rate" />
            <p className="small muted" id={`${id}-rm`}>{CALC.rateNote}</p>
          </div>
          <div className="field">
            <span className="label" id={`${id}-m`}>{CALC.mode}</span>
            <div className="pu-seg" role="group" aria-labelledby={`${id}-m`}>
              <button type="button" aria-pressed={!re} onClick={() => setRe(false)} data-testid="calc-paid">{CALC.paid}</button>
              <button type="button" aria-pressed={re} onClick={() => setRe(true)} data-testid="calc-reinvest">{CALC.reinvest}</button>
            </div>
          </div>
        </div>
        <p className="small muted">{CALC.lockupNote(lockupMonths)}</p>
      </form>
      {res ? <>
        <div className="im-stats" aria-live="polite" data-testid="calc-results">
          <div className="im-stat im-stat--accent"><span>{CALC.monthly}</span><b data-testid="calc-monthly">{$(res.monthlyPayout)}</b><small>{CALC.monthlySub(re, lockupMonths)}</small></div>
          <div className="im-stat"><span>{CALC.lockupEnds}</span><b>{longDate(res.lockupEnds)}</b><small>{CALC.firstPayment(longDate(res.firstPayment))}</small></div>
          <div className="im-stat"><span>{CALC.paid36}</span><b data-testid="calc-paid36">{$0(res.paidBy36)}</b><small>{CALC.paid24($0(res.paidBy24))}</small></div>
          <div className="im-stat"><span>{CALC.value36}</span><b data-testid="calc-value">{$0(res.value36)}</b><small>{CALC.multiple(res.multiple36.toFixed(2))}</small></div>
        </div>
        <section className="pu-panel" aria-labelledby={`${id}-s`}>
          <div className="im-head"><h2 className="pu-title" id={`${id}-s`}>{CALC.schedule}</h2><span className="small muted">{CALC.marked}</span></div>
          <div className="im-scroll" tabIndex={0} role="region" aria-label={CALC.schedule}>
            <table className="im-table" data-testid="calc-table">
              <thead><tr>{CALC.cols.map((h, i) => <th key={h} scope="col" className={i > 2 ? 'num' : undefined}>{h}</th>)}</tr></thead>
              <tbody>{/* order: a projection month by month */ res.rows.map((x) => (
                <tr key={x.n} className={x.n === 24 || x.n === 36 ? 'is-mark' : x.phase === 'Lockup' ? 'is-lock' : undefined}>
                  <td>{x.n}</td><td>{longDate(x.date)}</td><td>{x.phase}</td><td className="num">{$0(x.balanceStart)}</td><td className="num">{$(x.earned)}</td><td className="num">{$(x.paid)}</td><td className="num">{$0(x.cumPaid)}</td><td className="num">{$0(x.balanceEnd)}</td>
                </tr>))}</tbody>
            </table>
          </div>
          <p className="small muted">{CALC.note}</p>
        </section>
      </> : <p className="error" role="alert">{CALC.invalid}</p>}
    </div>
  );
}

const CAR_FIELDS = CAR_FIELD_LIST as ReadonlyArray<{ k: keyof CarInputs; label: string; unit: '$' | '%' | 'days' | 'text'; hint?: string }>;
type Draft = Record<keyof CarInputs, string>;
const toDraft = (c: CarInputs): Draft => Object.fromEntries(CAR_FIELDS.map((f) => [f.k, f.unit === 'text' ? String(c[f.k]) : f.unit === '%' ? String(+(Number(c[f.k]) * 100).toFixed(2)) : String(c[f.k])])) as Draft;
const fromDraft = (d: Draft): CarInputs => Object.fromEntries(CAR_FIELDS.map((f) => [f.k, f.unit === 'text' ? d[f.k] : f.unit === '%' ? (num(d[f.k]) || 0) / 100 : num(d[f.k]) || 0])) as unknown as CarInputs;

export function FundACar({ firstMonth, dailyRateCents }: { firstMonth: string; dailyRateCents?: number | null }) {
  const id = useId().replace(/:/g, '');
  const [cars, setCars] = useState<Draft[]>([toDraft(carDefaults(dailyRateCents))]);
  const [open, setOpen] = useState(0);
  const parsed = cars.map(fromDraft);
  const { each, total } = fundCars(parsed);
  const sched = carPayoutSchedule(firstMonth, total.cash);
  const set = (i: number, k: keyof CarInputs, v: string) => setCars((cs) => cs.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const rows: Array<[string, (r: (typeof each)[number] | typeof total) => string, boolean?]> = fundCarLines($0, pct).map((f, i) => [FUND_CAR.lines[i]!, f, (FUND_CAR.strong as readonly number[]).includes(i)]);
  return (
    <div className="im-car" data-testid="model-fund-car">
      <div className="pu-panel">
        <div className="im-head">
          <h2 className="pu-title">{FUND_CAR.yourCars}</h2>
          {cars.length > 1 && <div className="pu-seg" role="group" aria-label={FUND_CAR.carToEdit}>
            {cars.map((_, i) => <button key={i} type="button" aria-pressed={open === i} onClick={() => setOpen(i)}>{FUND_CAR.car(i + 1)}</button>)}
          </div>}
        </div>
        <div className="im-fields im-fields--car">
          {CAR_FIELDS.map((f) => (
            <div className="field" key={f.k}>
              <label className="label" htmlFor={`${id}-${f.k}`}>{f.label}</label>
              <input className="input" id={`${id}-${f.k}`} inputMode={f.unit === 'text' ? 'text' : 'decimal'} value={cars[open]?.[f.k] ?? ''} onChange={(e) => set(open, f.k, e.target.value)}
                aria-describedby={f.hint ? `${id}-${f.k}-h` : undefined} data-testid={`car-${f.k}`} />
              {f.hint && <p className="small muted" id={`${id}-${f.k}-h`}>{f.hint}</p>}
            </div>
          ))}
        </div>
        <div className="im-actions">
          {cars.length < 3 && <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setCars((c) => [...c, toDraft({ ...BLANK_CAR, name: FUND_CAR.car(c.length + 1) })]); setOpen(cars.length); }} data-testid="car-add">{FUND_CAR.add}</button>}
          {cars.length > 1 && <button type="button" className="btn btn--quiet btn--sm" onClick={() => { setCars((c) => c.filter((_, j) => j !== open)); setOpen(0); }}>{FUND_CAR.remove(open + 1)}</button>}
        </div>
      </div>
      <div className="im-stats" aria-live="polite">
        <div className="im-stat im-stat--accent"><span>{FUND_CAR.monthly}</span><b data-testid="car-cash">{$0(total.cash)}</b><small>{cars.length > 1 ? FUND_CAR.together(cars.length) : FUND_CAR.paidOn10th}</small></div>
        <div className="im-stat"><span>{FUND_CAR.yearly}</span><b>{$0(total.yearlyCash)}</b><small>{FUND_CAR.afterDep($0(total.yearlyNet))}</small></div>
        <div className="im-stat"><span>{FUND_CAR.roi}</span><b>{pct(total.roi)}</b><small>{FUND_CAR.roiSub}</small></div>
        <div className="im-stat"><span>{FUND_CAR.payback}</span><b>{total.paybackMonths === null ? FUND_CAR.na : FUND_CAR.paybackMonths(total.paybackMonths.toFixed(1))}</b><small>{FUND_CAR.paybackSub}</small></div>
      </div>
      <section className="pu-panel" aria-labelledby={`${id}-t`}>
        <h2 className="pu-title" id={`${id}-t`}>{FUND_CAR.byMonth}</h2>
        <div className="im-scroll" tabIndex={0} role="region" aria-label="Fund a car, month by month">
          <table className="im-table im-table--lines">
            <thead><tr><th scope="col">{FUND_CAR.line}</th>{parsed.map((c, i) => <th key={i} scope="col" className="num">{c.name || FUND_CAR.car(i + 1)}</th>)}{parsed.length > 1 && <th scope="col" className="num">{FUND_CAR.allCars}</th>}</tr></thead>
            <tbody>{rows.map(([l, f, strong]) => (
              <tr key={l} className={strong ? 'is-strong' : undefined}><th scope="row">{l}</th>{each.map((r, i) => <td key={i} className="num">{f(r)}</td>)}{parsed.length > 1 && <td className="num">{f(total)}</td>}</tr>))}</tbody>
          </table>
        </div>
      </section>
      <section className="pu-panel" aria-labelledby={`${id}-p`}>
        <h2 className="pu-title" id={`${id}-p`}>{FUND_CAR.schedule}</h2>
        <div className="im-scroll" tabIndex={0} role="region" aria-label={FUND_CAR.schedule}>
          <table className="im-table">
            <thead><tr>{FUND_CAR.cols.map((h, i) => <th key={h} scope="col" className={i > 1 ? 'num' : undefined}>{h}</th>)}</tr></thead>
            <tbody>{/* order: a projection month by month */ sched.map((s) => <tr key={s.month}><td>{monthLabel(s.month)}</td><td>{longDate(s.paidOn)}</td><td className="num">{$0(s.payout)}</td><td className="num">{$0(s.cumulative)}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="small muted">{FUND_CAR.note(FOOTNOTES.illustration)}</p>
      </section>
    </div>
  );
}
