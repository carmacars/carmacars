import { newestFirst } from '@/lib/sort';
import { money } from '@/lib/format';
import { day } from '@/features/owner/Blocks';
import { FEES } from '@/features/app-words/owner-money';
import { bucketsUsed, moneyLines, pctOf, type FeeBreakdown as Data, type FeeRow, type FeeTotals } from './model';

// REQ-973 (6570): every fee on a statement, per car and per booking, with the payments behind each booking. The owner statement page
// (shareholders) and Admin's statement page both show this one component; the CSV and PDF links serve the same read.
const c = (v: number) => money(v, { cents: true });

function Totals({ t, split, used, testId }: { t: FeeTotals; split: boolean; used: ReturnType<typeof bucketsUsed>; testId?: string }) {
  return (
    <dl className="pt-dl pt-dl--money" data-testid={testId}>
      {used.filter(([k]) => (t.buckets?.[k] ?? 0) !== 0).map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{c(t.buckets[k]!)}</dd></div>)}
      {moneyLines(t, { split }).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{c(v)}</dd></div>)}
    </dl>
  );
}

function Booking({ r, bookingHref }: { r: FeeRow; bookingHref?: (n: string) => string }) {
  const name = FEES.booking(r.booking_number);
  return (
    <li data-testid={`fee-booking-${r.booking_number}`}>
      <details>
        <summary className="ow-fee-sum">
          <span>{name}</span>
          <span className="ow-amount">{c(r.total_cents)}</span>
          <span className="ow-meta">
            <span>{day(r.pickup_at)} to {day(r.return_at)}</span>
            {r.in_progress && <span>{FEES.underWay}</span>}
            {r.on_statement_partial && r.earned_days !== null && r.rental_days !== null && <span>{FEES.partial(r.earned_days, r.rental_days)}</span>}
            {r.owner_payout_cents !== null && <span>{FEES.ownerShare} {c(r.on_statement_cents ?? r.owner_payout_cents)}</span>}
          </span>
        </summary>
        <div className="stack" style={{ paddingTop: 'var(--s-3)' }}>
          {bookingHref && <a className="link small" href={bookingHref(r.booking_number)}>{name}</a>}
          <h4 className="small">{FEES.fees}</h4>
          <dl className="pt-dl pt-dl--money">
            {r.fees.map((f) => <div key={f.code}><dt>{f.label}</dt><dd>{c(f.amount_cents)}</dd></div>)}
          </dl>
          {!r.has_split && <p className="small muted">{FEES.noSplit}</p>}
          <dl className="pt-dl pt-dl--money">
            {moneyLines(r, { split: r.has_split, pct: pctOf(r.company_share_bps) }).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{c(v)}</dd></div>)}
          </dl>
          <h4 className="small">{FEES.payments}</h4>
          {r.payments.length ? (
            <ul className="ow-rows">
              {newestFirst(r.payments, 'at').map((p) => (
                <li key={p.id}><span>{p.kind === 'refund' ? FEES.refund : (p.method ?? '').replace(/_/g, ' ')}</span><span className="ow-amount">{c(p.amount_cents)}</span>
                  <span className="ow-meta"><span>{day(p.at)}</span>{p.reference && <span>{FEES.ref(p.reference)}</span>}</span></li>
              ))}
            </ul>
          ) : r.paid_cents === 0 ? <p className="small muted">{FEES.noPayments}</p> : null}
        </div>
      </details>
    </li>
  );
}

export function FeeBreakdown({ data, csvHref, pdfHref, bookingHref }: { data: Data; csvHref: string; pdfHref: string; bookingHref?: (n: string) => string }) {
  const used = bucketsUsed(data);
  return (
    <section className="pt-card stack" aria-labelledby="fee-breakdown" data-testid="fee-breakdown">
      <div className="pt-card__head"><h2 className="d4" id="fee-breakdown">{FEES.title}</h2></div>
      <p className="small muted">{FEES.lead}</p>
      <p className="row"><a className="btn btn--ghost btn--sm" href={csvHref} data-testid="fee-breakdown-csv">{FEES.csv}</a> <a className="btn btn--ghost btn--sm" href={pdfHref} data-testid="fee-breakdown-pdf">{FEES.pdf}</a></p>
      {data.cars.length === 0 && <p className="small muted">{FEES.none}</p>}
      {/* cars: one owner's cars */ data.cars.map((car) => (
        <div key={car.vehicle_id} className="stack" data-testid={`fee-car-${car.vehicle_id}`}>
          <h3 className="d4">{car.vehicle_name}{car.plate ? ` · ${car.plate}` : ''}</h3>
          <ul className="ow-rows">{car.bookings.map((r) => <Booking key={`${r.booking_id}-${r.vehicle_id}`} r={r} bookingHref={bookingHref} />)}</ul>
          <h4 className="small">{FEES.carTotals}</h4>
          <Totals t={car.totals} split={car.bookings.some((r) => r.has_split)} used={used} />
        </div>
      ))}
      {data.cars.length > 1 && <><h3 className="d4">{FEES.allTotals}</h3><Totals t={data.totals} split used={used} testId="fee-breakdown-totals" /></>}
    </section>
  );
}
