import { money } from '@/lib/format';
import { BLENDED } from '@/features/app-words/investor';

// REQ-092 (5844): an investment repaid in blended monthly payments (the owner: "12 blended payments"): each payment's
// interest, principal and the balance after it, due on the 15th of the month after its month. Shown only; the statements
// and payouts stay the record.
export interface BlendedLine { n: number; month: string; due_on: string; payment_cents: number; interest_cents: number; principal_cents: number; balance_cents: number }
export interface BlendedPlan { investment_id: string; investment_date: string; principal_cents: number; yearly_bps: number; months: number; schedule: BlendedLine[] }

const c = (n: number) => money(n, { cents: true });
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function BlendedSchedule({ plans }: { plans: BlendedPlan[] }) {
  return (
    <>{/* order: the investments in the order made */ plans.map((p) => (
      <div key={p.investment_id} className="stack-s" data-testid="blended-schedule">
        <p className="small">{BLENDED.lineHead(c(p.principal_cents), day(p.investment_date), p.yearly_bps / 100, p.months)}<b className="num">{c(p.schedule[0]?.payment_cents ?? 0)}</b>{BLENDED.lineTail}</p>
        <div className="table-scroll adm-scroll">
          <table className="adm-table adm-table--dense adm-table--cards" role="table">
            <thead><tr>{BLENDED.head.map((h, i) => <th key={i} scope="col" className={i > 1 ? 'num' : undefined}>{h}</th>)}</tr></thead>
            <tbody>{/* order: a payment schedule by date */ p.schedule.map((l) => (
              <tr key={l.n}><td role="cell" data-label={BLENDED.head[0]} className="num">{l.n}</td><td role="cell" data-label={BLENDED.head[1]}>{day(l.due_on)}</td><td role="cell" data-label={BLENDED.head[2]} className="num">{c(l.payment_cents)}</td><td role="cell" data-label={BLENDED.head[3]} className="num">{c(l.interest_cents)}</td><td role="cell" data-label={BLENDED.head[4]} className="num">{c(l.principal_cents)}</td><td role="cell" data-label={BLENDED.head[5]} className="num">{c(l.balance_cents)}</td></tr>))}</tbody>
          </table>
        </div>
      </div>))}</>
  );
}
