'use client';
import { motionOK } from '@/lib/motion';
import { useEffect, useRef, useState } from 'react';
import { browserRpc } from '@/lib/browser-rpc';
import { emitTrack } from '@/lib/track/emit';
import { clock, shortDate, torontoInstant } from '@/lib/dates';
import { money } from '@/lib/format';
import { rentalDays } from '@/lib/rental-days';
import { upsell, upsellText } from './upsell';

// PriceBreakdown (docs/blueprint/00-overview.md section 6): shows exactly the lines
// public.quote_booking returns. No arithmetic on money here; the labels only describe the lines.

export type { Quote, QuoteInput, QuoteLine, LabelTokens } from './estimate-words';
import { retryOnce } from './retry';
import { describe, ESTIMATE_WORDS as W, rateRows, type Quote, type QuoteInput, type LabelTokens } from './estimate-words';

/** Live visitors (0086): the price shown for their dates, for the beacon (sent only with analytics consent). */
function priceShown(q: Quote) {
  const d: Record<string, string> = { days: String(q.billable_days), total: String(Math.round(q.total_cents / 100)), avail: q.available ? '1' : '0' };
  if (q.lines.some((l) => l.charge_type === 'delivery')) d.deliv = '1';
  if (q.lines.some((l) => l.charge_type === 'additional_driver')) d.xdrv = '1';
  emitTrack({ k: 'quote_seen', d });
}

export function useQuote(input: QuoteInput | null) {
  const [res, setRes] = useState<{ key: string; q: Quote | null; error: string } | null>(null);
  const key = input ? JSON.stringify(input) : '';
  const first = useRef(true);
  useEffect(() => {
    if (!input) return;
    let live = true;
    // 0102: the first price of the page is asked at once; later changes wait for the typing to settle
    const t = setTimeout(() => {
      retryOnce(() => browserRpc<Quote>('quote_booking', { p_vehicle: input.vehicleId, p_pickup: torontoInstant(input.from, input.tf), p_return: torontoInstant(input.to, input.tt), p_options: input.options }), () => live)
        .then((r) => { if (live) { setRes({ key, q: r, error: '' }); priceShown(r); } })
        .catch((e: Error) => { if (live) setRes({ key, q: null, error: e.message }); });
    }, first.current ? 0 : 300);
    first.current = false;
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!input) return { q: null, error: '', loading: false };
  const current = res && res.key === key;
  // while a new quote loads, the last one stays on screen (no layout shift)
  return { q: res?.q ?? null, error: current ? res.error : '', loading: !current };
}

/** A price that runs from its last value to the new one (and is marked data-moving meanwhile, for motion.css). */
export function Tween({ cents, className }: { cents: number; className?: string }) {
  const [shown, setShown] = useState(cents);
  const from = useRef(cents);
  useEffect(() => {
    const start = from.current; from.current = cents;
    if (start === cents || !motionOK()) { setShown(cents); return; } // r50: the footer's Pause animations too
    const t0 = performance.now(); let raf = 0;
    const step = (now: number) => { const k = 1 - Math.pow(1 - Math.min(1, (now - t0) / 280), 3); setShown(Math.round(start + (cents - start) * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [cents]);
  return <b className={className} data-moving={shown !== cents || undefined}>{money(shown, { cents: true })}</b>;
}

export function Estimate({ q, error, loading, from, to, tf, tt, rates, hst, labels, problem, coverageChosen, maxDays, onAddDays }: {
  q: Quote | null; error: string; loading: boolean; from: string; to: string; tf: string; tt: string; hst: string; maxDays: number;
  rates: { daily: number; weekend: number; weekly: number; monthly: number; multi?: number | null }; labels: LabelTokens; problem?: string; coverageChosen?: boolean; onAddDays?: (n: number) => void;
}) {
  if (!from || !to) {
    return (
      <div className="estimate" aria-live="polite">
        <p className="estimate__empty">{W.empty}</p>
        <table className="spec spec--num"><tbody>
          {rateRows(rates).map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}
        </tbody></table>
      </div>
    );
  }
  return (
    <div className="estimate" aria-live="polite" aria-busy={loading || undefined}>
      {problem && <p className="alert alert--warn"><span className="alert__title">{W.checkTimes}</span><span>{problem}</span></p>}
      <div className="estimate__dates">
        <div><span className="xs muted">{W.pickup}</span><b>{shortDate(from)}</b><span className="small">{clock(tf)}</span></div>
        <div><span className="xs muted">{W.return}</span><b>{shortDate(to)}</b><span className="small">{clock(tt)}</span></div>
        <div className="estimate__days"><b className="num">{q?.billable_days ?? ''}</b><span className="xs">{q ? rentalDays(q.billable_days, torontoInstant(from, tf), torontoInstant(to, tt)).replace(/^\d+ /, '') : ''}</span></div>
      </div>
      {error && <p className="alert alert--warn"><span className="alert__title">{W.noPrice}</span><span>{W.noPriceBody}</span></p>}
      {q && q.problems.map((p) => <p key={p.code} className="alert alert--warn"><span>{p.message}</span></p>)}
      {!q && !error && <div className="skeleton sk-line" style={{ height: '8rem' }} aria-hidden="true" />}
      {q && (
        <>
          <table className="estimate__lines">
            <tbody>
              {q.lines.map((l, i) => { const d = describe(l, labels); return <tr key={i}><th scope="row">{d.k}{d.note && <small>{d.note}</small>}</th><td className="num">{money(l.amount_cents, { cents: true })}</td></tr>; })}
              {(coverageChosen ?? q.coverage.option === 3) && q.coverage.priced_in_offer && <tr><th scope="row">{W.plan}<small>{W.planNote}</small></th><td>{q.coverage.price_note ?? W.planPriced}</td></tr>}
              <tr><th scope="row">HST ({hst})</th><td className="num">{money(q.hst_cents, { cents: true })}</td></tr>
            </tbody>
            <tfoot><tr><th scope="row">{W.total}<small>{W.totalNote}</small></th><td className="num"><Tween cents={q.total_cents} /></td></tr></tfoot>
          </table>
          <Nudge q={q} rates={rates} maxDays={maxDays} onAddDays={onAddDays} />
          <dl className="estimate__after">
            <div><dt>{W.deposit}</dt><dd className="num">{money(q.deposit_cents)} <small>{q.deposit_method === 'card_hold' ? W.cardHold : W.refunded}</small></dd></div>
            <div><dt>{W.km}</dt><dd className="num">{q.km_allowance_total.toLocaleString('en-CA')} km <small>then {money(q.overage_cents_per_km, { cents: true })} per km</small></dd></div>
          </dl>
        </>
      )}
    </div>
  );
}

/** REQ-UPSELL: "add N more days and the weekly rate applies", from the car's real rates and the quote's rental charge. */
function Nudge({ q, rates, maxDays, onAddDays }: { q: Quote; rates: { weekly: number; monthly: number }; maxDays: number; onAddDays?: (n: number) => void }) {
  const u = upsell({ days: q.billable_days, rentalCents: q.lines.find((l) => l.charge_type === 'rental_charge')?.amount_cents ?? 0, weekly: rates.weekly, monthly: rates.monthly, maxDays });
  if (!u) return null;
  const w = upsellText(u);
  return (
    <p className="estimate__nudge" data-testid="estimate-upsell" role="status">
      <span>{w.text}</span>
      {onAddDays && <button type="button" className="btn btn--ghost btn--sm" onClick={() => onAddDays(u.addDays)} data-testid="estimate-upsell-add">{w.button}</button>}
    </p>
  );
}
