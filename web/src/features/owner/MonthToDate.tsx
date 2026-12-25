import Link from '@/components/Link';
import { money } from '@/lib/format';
import { day, monthOf } from './Blocks';
import type { OwnerMonthToDate } from './types';
import { MTD, MTD_LINE } from '@/features/app-words/owner-money';

// The owner's month to date (0151): the statement this month would give today, marked provisional (bookings, revenue,
// fees, the expected payout), and the rentals still under way. An approved statement for the month is the final one and
// is linked instead. A plain section: the owner portal's design styles it (ow-mtd).
const LINE = MTD_LINE;
const c = (v: number | null | undefined) => money(Number(v ?? 0), { cents: true });

export function MonthToDate({ m }: { m: OwnerMonthToDate | null }) {
  if (!m) return null;
  if (m.final) {
    return (
      <section className="ow-mtd" aria-labelledby="mtd-t" data-testid="owner-mtd">
        <h2 className="d4" id="mtd-t">{monthOf(m.month)}</h2>
        <p>{MTD.approved} <Link prefetch={false} className="link" href={`/owner/statements/${m.statement_id}`}>{m.statement_number}</Link>{MTD.approvedPayout(c(m.payout_cents), day(m.payout_date))}</p>
      </section>
    );
  }
  const t = m.totals;
  return (
    <section className="ow-mtd" aria-labelledby="mtd-t" data-testid="owner-mtd">
      <h2 className="d4" id="mtd-t">{MTD.soFar(monthOf(m.month))} <span className="badge badge--outline" data-testid="owner-mtd-provisional">{MTD.provisional}</span></h2>
      <p className="small muted">{MTD.lead}</p>
      {t ? (
        <dl className="pt-dl" data-testid="owner-mtd-totals">
          <div><dt>{MTD.ownerRevenue}</dt><dd>{c(t.owner_revenue_cents)}</dd></div>
          <div><dt>{MTD.revenueShare}</dt><dd>{c(-t.revenue_share_cents)}</dd></div>
          {t.deductions_cents > 0 && <div><dt>{MTD.deductions}</dt><dd>{c(-t.deductions_cents)}</dd></div>}
          {t.kickbacks_earned_cents > 0 && <div><dt>{MTD.kickbacks}</dt><dd>{c(t.kickbacks_earned_cents)}</dd></div>}
          {t.balance_brought_forward_cents !== 0 && <div><dt>{MTD.broughtForward}</dt><dd>{c(t.balance_brought_forward_cents)}</dd></div>}
          <div><dt><b>{MTD.expected}</b></dt><dd className="pt-total" data-testid="owner-mtd-payout">{c(t.payout_cents)}{m.payout_date ? <span className="small muted">{MTD.on(day(m.payout_date))}</span> : null}</dd></div>
        </dl>
      ) : <p className="small">{m.unavailable ? MTD.unavailable : MTD.nothing}</p>}
      {(m.held_back ?? 0) > 0 && <p className="small muted" data-testid="owner-mtd-held">{MTD.heldBack(m.held_back ?? 0)}</p>}
      {/* order: the owner's cars */ (m.vehicles ?? []).filter((v) => v.lines.length).map((v) => (
        <div key={v.vehicle_id} className="ow-mtd__car">
          <h3 className="pt-kicker">{v.name}{v.plate ? ` · ${v.plate}` : ''}</h3>
          <ul className="ow-rows">{/* order: the lines of one statement */ v.lines.map((l, i) => (
            <li key={i}><span>{LINE[l.line_type] ?? l.line_type.replace(/_/g, ' ')}{l.booking_number ? ` · ${l.booking_number}` : ''}{l.starts_on ? ` · ${day(l.starts_on)} to ${day(l.ends_on)}` : ''}</span>
              <span className="ow-amount">{c(l.amount_cents)}</span></li>))}</ul>
        </div>))}
      {m.in_progress.length > 0 && (
        <div className="ow-mtd__live" data-testid="owner-mtd-live">
          <h3 className="pt-kicker">{MTD.underWay}</h3>
          <ul className="ow-rows">{/* order: the trip due back first */ m.in_progress.map((b, i) => (
            <li key={b.booking_number ?? `u${i}`}><span>{b.vehicle_name}{b.booking_number ? ` · ${b.booking_number}` : ''}</span><span className="ow-meta"><span>{day(b.pickup_at)} to {day(b.return_at)}</span>
              <span>{b.status === 'unavailable' ? MTD.unavailableBooking : b.status === 'on_rent' ? MTD.onRent : MTD.booked}</span></span></li>))}</ul>
          <p className="small muted">{MTD.joins}</p>
        </div>)}
    </section>
  );
}
