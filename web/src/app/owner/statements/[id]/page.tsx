import { pageMeta } from '@/features/seo/meta';
import { partialMonthNotice, periodOf } from '@/features/owner/period';
import { InfoTip } from '@/components/InfoTip';
import { money } from '@/lib/format';
import { Back, Dl } from '@/features/portal/Blocks';
import { day } from '@/features/owner/Blocks';
import { MODE_LABEL, type StatementLine } from '@/features/owner/types';
import { ownerFeeBreakdown, ownerStatement, requireOwner } from '@/server/owner/data';
import { FeeBreakdown } from '@/features/owner-fees/FeeBreakdown';
import { STATEMENT, statementLead, statementLine } from '@/features/app-words/owner-money';
import { inCarsOrder, payoutWaitingOn, torontoDay } from '@/features/owner/insights';
import { PayoutWaiting } from '@/features/owner/PayoutWaiting';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Statement', path: '/owner/statements', noindex: true, description: 'A monthly owner statement.' });

const c = (v?: number) => (v === undefined || v === null ? '' : money(v, { cents: true }));
function LineRow({ l }: { l: StatementLine }) {
  const { title, detail } = statementLine(l, c, day);
  return <li><span>{title}</span><span className="ow-amount">{c(l.line_type === 'invoice_owing' ? -(l.fee_cents ?? 0) : l.amount_cents)}</span><span className="ow-meta">{detail.map((d, i) => <span key={i}>{d}</span>)}</span></li>;
}

// The statement as stored (11-statements-and-reports.md section 2.1): owner totals, then each vehicle
// with every line and the booking or invoice behind it.
export default async function OwnerStatementPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ user, home }, { id }] = await Promise.all([requireOwner('/owner/statements'), params]);
  const s = await ownerStatement(user, id);
  const st = s.statement;
  const waiting = payoutWaitingOn(home);
  const today = torontoDay(new Date());
  const lead = (payout_date: string) => statementLead({ paid: !!s.payout?.paid_at, payout_date, waits: waiting.length > 0, debit_day_text: home.auto_debit.terms.debit_day_text }, today, day);
  // REQ-973 (6570): a shareholder sees every fee, booking by booking (null for a regular owner)
  const fees = await ownerFeeBreakdown(user, st.id);
  // r44 (2783): a statement shorter than a full period says so
  const partial = partialMonthNotice({ statement_month: st.statement_month, period_starts_on: s.period_starts_on ?? st.period_starts_on, period_ends_on: s.period_ends_on ?? st.period_ends_on, partial_month: s.partial_month });
  return (
    <>
      <Back href="/owner/money">{STATEMENT.back}</Back>
      <header className="stack"><p className="pt-kicker">{STATEMENT.kicker(st.statement_number, st.is_final)}</p><h1 className="d2">{periodOf(st)}</h1><p className="muted">{lead(st.payout_date)}</p>
        {partial && <p className="alert" role="note" data-testid="statement-partial"><span>{partial}</span></p>}
        {/* r48 O (3081): next month projected against this month, by how much and why (the season) */}
        {s.fee_waived && <p className="alert" role="note" data-testid="statement-fee-waived"><span>{STATEMENT.feeWaived}</span></p>}
        {s.forecast?.text && <p className="small" data-testid="statement-forecast">{s.forecast.text}</p>}
        <p><a className="btn btn--ghost btn--sm" href={`/files/owner_statement/${id}`} data-testid="statement-pdf">{STATEMENT.pdf}</a></p></header>
      {!s.payout?.paid_at && <PayoutWaiting steps={waiting} />}
      <div className="pt-split">
        <div className="stack-lg">
          {inCarsOrder(s.vehicles, home.vehicles).map((v) => (
            <section key={v.vehicle_id} className="pt-card" aria-label={v.name}>
              <div className="pt-card__head"><h2 className="d4">{v.name}</h2><span className="small muted">{[v.plate, MODE_LABEL[v.management_mode]].filter(Boolean).join(' · ')}</span></div>
              {v.lines.length ? <ul className="ow-rows">{v.lines.map((l) => <LineRow key={l.id} l={l} />)}</ul> : <p className="small muted">{STATEMENT.noRentals}</p>}
              <dl className="pt-dl pt-dl--money">
                {(v.totals.flat_payment_cents ?? 0) > 0 && <div><dt>{STATEMENT.flat}<InfoTip k="pay_model" topic="the flat monthly payment" /></dt><dd>{c(v.totals.flat_payment_cents)}</dd></div>}
                {!((v.totals.flat_payment_cents ?? 0) > 0 && !v.totals.owner_revenue_cents && !v.totals.revenue_share_cents) && <>
                <div><dt>{STATEMENT.ownerRevenue}</dt><dd>{c(v.totals.owner_revenue_cents)}</dd></div>
                <div><dt>{STATEMENT.revenueShare}<InfoTip k="revenue_share" topic="the Revenue Share" /></dt><dd>{c(-(v.totals.revenue_share_cents ?? 0))}</dd></div></>}
                <div><dt>{STATEMENT.net}</dt><dd>{c(v.totals.net_earnings_cents)}</dd></div>
                {(v.totals.fees_deducted_cents ?? 0) + (v.totals.late_fees_deducted_cents ?? 0) + (v.totals.owner_costs_deducted_cents ?? 0) + (v.totals.refund_chargeback_deducted_cents ?? 0) > 0 && <div><dt>{STATEMENT.deductions}</dt><dd>{c(-((v.totals.fees_deducted_cents ?? 0) + (v.totals.late_fees_deducted_cents ?? 0) + (v.totals.owner_costs_deducted_cents ?? 0) + (v.totals.refund_chargeback_deducted_cents ?? 0)))}</dd></div>}
                <div><dt><b>{STATEMENT.vehiclePayable}</b></dt><dd className="pt-total">{c(v.totals.payable_cents)}</dd></div>
              </dl>
            </section>
          ))}
          {fees && <FeeBreakdown data={fees} csvHref={`/files/owner_fee_breakdown/${st.id}?format=csv`} pdfHref={`/files/owner_fee_breakdown/${st.id}`} />}
          {s.owner_lines.length > 0 && <section className="pt-card" aria-labelledby="ow-ol"><h2 className="d4" id="ow-ol">{STATEMENT.across}</h2><ul className="ow-rows">{s.owner_lines.map((l) => <LineRow key={l.id} l={l} />)}</ul></section>}
        </div>
        <aside className="pt-split__aside">
          <section className="pt-card" aria-labelledby="ow-tot"><h2 className="d4" id="ow-tot">{STATEMENT.totals}</h2>
            <dl className="pt-dl pt-dl--money">
              <div><dt>{STATEMENT.vehiclesPayable}</dt><dd>{c(st.vehicles_payable_cents)}</dd></div>
              {st.kickbacks_earned_cents !== 0 && <div><dt>{STATEMENT.kickbacks}</dt><dd>{c(st.kickbacks_earned_cents)}</dd></div>}
              {st.hst_on_payout_cents !== 0 && <div><dt>{STATEMENT.hst}</dt><dd>{c(st.hst_on_payout_cents)}</dd></div>}
              {st.balance_brought_forward_cents !== 0 && <div><dt>{STATEMENT.broughtForward}</dt><dd>{c(st.balance_brought_forward_cents)}</dd></div>}
              {(st.invoices_owing_cents ?? 0) > 0 && <div><dt>{STATEMENT.stillOwed}</dt><dd>{c(-(st.invoices_owing_cents ?? 0))}</dd></div>}
              <div><dt><b>{st.balance_carried_forward_cents < 0 ? STATEMENT.owing : STATEMENT.payout}</b></dt><dd className="pt-total" data-testid="statement-payout">{c(st.balance_carried_forward_cents < 0 ? -st.balance_carried_forward_cents : st.payout_cents)}</dd></div>
            </dl>
            {s.not_collected?.line && <div className="stack" data-testid="statement-not-collected">
              <p className="small"><b>{s.not_collected.line}</b>{STATEMENT.notCollected}</p>
              <ul className="ow-rows">{s.not_collected.bookings.map((b) => <li key={`${b.booking_id}-${b.vehicle_id}`}><span>{STATEMENT.booking(b.booking_number)}</span><span className="ow-amount">{c(b.cents)}</span><span className="ow-meta"><span>{b.reason_label}</span></span></li>)}</ul>
            </div>}
            {s.payout && <Dl rows={[[STATEMENT.paid, s.payout.paid_at ? day(s.payout.paid_at) : s.payout.scheduled_for < today ? STATEMENT.notYet : STATEMENT.scheduled(day(s.payout.scheduled_for))], [STATEMENT.method, s.payout.method.replace('_', ' ')], [STATEMENT.reference, s.payout.reference ?? '']]} />}
          </section>
        </aside>
      </div>
    </>
  );
}
