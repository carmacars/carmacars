import { pageMeta } from '@/features/seo/meta';
import { partialMonthNotice, periodOf } from '@/features/owner/period';
import { InfoTip } from '@/components/InfoTip';
import { money } from '@/lib/format';
import { Back, Dl } from '@/features/portal/Blocks';
import { day } from '@/features/owner/Blocks';
import { MODE_LABEL, type StatementLine } from '@/features/owner/types';
import { ownerStatement, requireOwner } from '@/server/owner/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Statement', path: '/owner/statements', noindex: true, description: 'A monthly owner statement.' });

const c = (v?: number) => (v === undefined || v === null ? '' : money(v, { cents: true }));
const LINE: Record<string, string> = { rental: 'Rental', turo_trip: 'Turo trip', withheld: 'Withheld (chargeback open)', fees_deducted: 'Unpaid Fees deducted', owner_cost: 'Owner cost deducted', refund_or_chargeback: 'Earlier refund or chargeback', arrears_moved: 'Arrears moved', kickback_earned: 'Referral Kickback earned', hst_on_payout: 'HST on payout', balance_brought_forward: 'Balance brought forward', credit: 'Credit', later_revenue: 'Credit', flat_payment: 'Flat monthly payment', referral_share: 'Referral share' };

function LineRow({ l }: { l: StatementLine }) {
  const ref = l.booking_number ? `Booking ${l.booking_number}` : l.invoice_number ? `Invoice ${l.invoice_number}` : l.from_vehicle_name ? `From ${l.from_vehicle_name}` : '';
  const detail = (l.line_type === 'rental' || l.line_type === 'turo_trip') && l.flat_arrangement_id
    // 0196: a rental on a flat monthly payment car stays with CarmaCars
    ? [l.starts_on && `${day(l.starts_on)} to ${day(l.ends_on)}`, 'Flat monthly payment: CarmaCars keeps the rental']
    : l.line_type === 'rental'
    ? [l.starts_on && `${day(l.starts_on)} to ${day(l.ends_on)}`, `Rental Charge ${c(l.rental_charge_cents)}`, l.mileage_overage_cents ? `mileage ${c(l.mileage_overage_cents)}` : '', l.refunds_cents ? `refunds ${c(-l.refunds_cents)}` : '', l.chargebacks_cents ? `chargebacks ${c(-l.chargebacks_cents)}` : '', (l.kickback_cents ?? 0) - (l.staff_commission_cents ?? 0) ? `Referral Kickback ${c(-((l.kickback_cents ?? 0) - (l.staff_commission_cents ?? 0)))}` : '', l.staff_commission_cents ? `Staff commission ${c(-l.staff_commission_cents)}` : '', l.owner_expense_cents ? `Booking expenses ${c(-l.owner_expense_cents)}` : '', `Owner Revenue ${c(l.owner_revenue_cents)}`,
       l.booking_share_bps !== null && l.booking_share_bps !== undefined ? `Revenue Share for this booking ${(l.booking_share_bps / 100).toFixed(l.booking_share_bps % 100 ? 2 : 0)}%` : '',
       // 0156: each documented deduction with its reason, as the statement stores it
       l.owner_expense_cents || (l.booking_share_bps !== null && l.booking_share_bps !== undefined) ? (l.description ?? '').split('; ').slice(1).join('; ') : '']
    : l.line_type === 'turo_trip' ? [`Turo gross ${c(l.turo_gross_cents)}`, `Turo fees ${c(-(l.turo_fees_cents ?? 0))}`]
    : l.line_type === 'referral_share' ? [l.description ?? '', `on revenue ${c(l.rental_charge_cents)} at ${((l.booking_share_bps ?? 0) / 100).toFixed(0)} points`]
    : l.line_type === 'fees_deducted' ? [`Fees with HST ${c(l.fee_cents)}`, l.late_fee_cents ? `Late Fee ${c(l.late_fee_cents)}` : '']
    : [l.description ?? ''];
  return <li><span>{LINE[l.line_type] ?? l.line_type}{ref ? ` · ${ref}` : ''}</span><span className="ow-amount">{c(l.amount_cents)}</span><span className="ow-meta">{detail.filter(Boolean).map((d, i) => <span key={i}>{d}</span>)}</span></li>;
}

// The statement as stored (11-statements-and-reports.md section 2.1): owner totals, then each vehicle
// with every line and the booking or invoice behind it.
export default async function OwnerStatementPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ user, home }, { id }] = await Promise.all([requireOwner('/owner/statements'), params]);
  const s = await ownerStatement(user, id);
  const st = s.statement;
  // r44 (2783): a statement shorter than a full period says so
  const partial = partialMonthNotice({ statement_month: st.statement_month, period_starts_on: s.period_starts_on ?? st.period_starts_on, period_ends_on: s.period_ends_on ?? st.period_ends_on, partial_month: s.partial_month });
  return (
    <>
      <Back href="/owner/money">Statements</Back>
      <header className="stack"><p className="pt-kicker">Statement {st.statement_number}{st.is_final ? ' · Final statement' : ''}</p><h1 className="d2">{periodOf(st)}</h1><p className="muted">Payout date {day(st.payout_date)}, for the revenue earned in this period. Fees are billed separately on the {home.auto_debit.terms.debit_day_text}.</p>
        {partial && <p className="alert" role="note" data-testid="statement-partial"><span>{partial}</span></p>}
        {/* r48 O (3081): next month projected against this month, by how much and why (the season) */}
        {s.fee_waived && <p className="alert" role="note" data-testid="statement-fee-waived"><span>The management fee is waived on this statement. The next statement takes it again.</span></p>}
        {s.forecast?.text && <p className="small" data-testid="statement-forecast">{s.forecast.text}</p>}
        <p><a className="btn btn--ghost btn--sm" href={`/files/owner_statement/${id}`} data-testid="statement-pdf">Download PDF</a></p></header>
      <div className="pt-split">
        <div className="stack-lg">
          {s.vehicles.map((v) => (
            <section key={v.vehicle_id} className="pt-card" aria-label={v.name}>
              <div className="pt-card__head"><h2 className="d4">{v.name}</h2><span className="small muted">{[v.plate, MODE_LABEL[v.management_mode]].filter(Boolean).join(' · ')}</span></div>
              {v.lines.length ? <ul className="ow-rows">{v.lines.map((l) => <LineRow key={l.id} l={l} />)}</ul> : <p className="small muted">No rentals ended this month.</p>}
              <dl className="pt-dl pt-dl--money">
                {(v.totals.flat_payment_cents ?? 0) > 0 && <div><dt>Flat monthly payment<InfoTip k="pay_model" topic="the flat monthly payment" /></dt><dd>{c(v.totals.flat_payment_cents)}</dd></div>}
                {!((v.totals.flat_payment_cents ?? 0) > 0 && !v.totals.owner_revenue_cents && !v.totals.revenue_share_cents) && <>
                <div><dt>Owner Revenue</dt><dd>{c(v.totals.owner_revenue_cents)}</dd></div>
                <div><dt>Revenue Share<InfoTip k="revenue_share" topic="the Revenue Share" /></dt><dd>{c(-(v.totals.revenue_share_cents ?? 0))}</dd></div></>}
                <div><dt>Net earnings</dt><dd>{c(v.totals.net_earnings_cents)}</dd></div>
                {(v.totals.fees_deducted_cents ?? 0) + (v.totals.late_fees_deducted_cents ?? 0) + (v.totals.owner_costs_deducted_cents ?? 0) + (v.totals.refund_chargeback_deducted_cents ?? 0) > 0 && <div><dt>Deductions</dt><dd>{c(-((v.totals.fees_deducted_cents ?? 0) + (v.totals.late_fees_deducted_cents ?? 0) + (v.totals.owner_costs_deducted_cents ?? 0) + (v.totals.refund_chargeback_deducted_cents ?? 0)))}</dd></div>}
                <div><dt><b>Vehicle payable</b></dt><dd className="pt-total">{c(v.totals.payable_cents)}</dd></div>
              </dl>
            </section>
          ))}
          {s.owner_lines.length > 0 && <section className="pt-card" aria-labelledby="ow-ol"><h2 className="d4" id="ow-ol">Across your vehicles</h2><ul className="ow-rows">{s.owner_lines.map((l) => <LineRow key={l.id} l={l} />)}</ul></section>}
        </div>
        <aside className="pt-split__aside">
          <section className="pt-card" aria-labelledby="ow-tot"><h2 className="d4" id="ow-tot">Totals</h2>
            <dl className="pt-dl pt-dl--money">
              <div><dt>Vehicles payable</dt><dd>{c(st.vehicles_payable_cents)}</dd></div>
              {st.kickbacks_earned_cents !== 0 && <div><dt>Referral Kickbacks and shares earned</dt><dd>{c(st.kickbacks_earned_cents)}</dd></div>}
              {st.hst_on_payout_cents !== 0 && <div><dt>HST on payout</dt><dd>{c(st.hst_on_payout_cents)}</dd></div>}
              {st.balance_brought_forward_cents !== 0 && <div><dt>Balance brought forward</dt><dd>{c(st.balance_brought_forward_cents)}</dd></div>}
              <div><dt><b>{st.balance_carried_forward_cents < 0 ? 'Balance owing' : 'Payout'}</b></dt><dd className="pt-total" data-testid="statement-payout">{c(st.balance_carried_forward_cents < 0 ? -st.balance_carried_forward_cents : st.payout_cents)}</dd></div>
            </dl>
            {s.not_collected?.line && <div className="stack" data-testid="statement-not-collected">
              <p className="small"><b>{s.not_collected.line}</b>. Revenue counts when it is earned; we collect these bookings and nothing more is asked of you.</p>
              <ul className="ow-rows">{s.not_collected.bookings.map((b) => <li key={`${b.booking_id}-${b.vehicle_id}`}><span>Booking {b.booking_number}</span><span className="ow-amount">{c(b.cents)}</span><span className="ow-meta"><span>{b.reason_label}</span></span></li>)}</ul>
            </div>}
            {s.payout && <Dl rows={[['Paid', s.payout.paid_at ? day(s.payout.paid_at) : `Scheduled for ${day(s.payout.scheduled_for)}`], ['Method', s.payout.method.replace('_', ' ')], ['Reference', s.payout.reference ?? '']]} />}
          </section>
        </aside>
      </div>
    </>
  );
}
