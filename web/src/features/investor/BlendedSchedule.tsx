import { money } from '@/lib/format';

// REQ-092 (5844): an investment repaid in blended monthly payments (the owner: "12 blended payments"): each payment's
// interest, principal and the balance after it, due on the 15th of the month after its month. Shown only; the statements
// and payouts stay the record.
export interface BlendedLine { n: number; month: string; due_on: string; payment_cents: number; interest_cents: number; principal_cents: number; balance_cents: number }
export interface BlendedPlan { investment_id: string; investment_date: string; principal_cents: number; yearly_bps: number; months: number; schedule: BlendedLine[] }

const c = (n: number) => money(n, { cents: true });
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function BlendedSchedule({ plans }: { plans: BlendedPlan[] }) {
  return (
    <>{plans.map((p) => (
      <div key={p.investment_id} className="stack-s" data-testid="blended-schedule">
        <p className="small">{c(p.principal_cents)} from {day(p.investment_date)} at {p.yearly_bps / 100}% a year, repaid in {p.months} blended monthly payments of about <b className="num">{c(p.schedule[0]?.payment_cents ?? 0)}</b>: each pays the interest on the balance and the rest of the principal.</p>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Payment</th><th scope="col">Due</th><th scope="col" className="num">Payment</th><th scope="col" className="num">Interest</th><th scope="col" className="num">Principal</th><th scope="col" className="num">Balance after</th></tr></thead>
            <tbody>{p.schedule.map((l) => (
              <tr key={l.n}><td className="num">{l.n}</td><td>{day(l.due_on)}</td><td className="num">{c(l.payment_cents)}</td><td className="num">{c(l.interest_cents)}</td><td className="num">{c(l.principal_cents)}</td><td className="num">{c(l.balance_cents)}</td></tr>))}</tbody>
          </table>
        </div>
      </div>))}</>
  );
}
