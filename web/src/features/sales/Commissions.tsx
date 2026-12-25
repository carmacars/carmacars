import { More } from '@/features/portal/Chrome';
import type { ReactNode } from 'react';
import { InfoTip } from '@/components/InfoTip';
import { $, Card, Table, Tiles, d } from '@/features/admin/ui';

// A staff member's commissions (migration 0058): this month's progress (Sales: rental days against the target and the
// tier), the totals by status, and each commission. My sales (assistants and field staff) and Admin > Staff > Sales.
export interface MonthProgress {
  month: string; label: string; scheme: 'flat' | 'sales_tier' | 'override'; days: number; rate_bps: number; target_days: number; mid_days: number;
  tiers: Array<{ from_days: number; bps: number }>; progress_pct: number; next: { days: number; bps: number; to_go: number } | null; rises: string | null;
  /** 0174, Sales only: the mode and, for remote, the touches against the minimum and the rate the month would end at */
  mode?: 'in_person' | 'remote'; tier_bps?: number; projected_bps?: number; touches?: number; min_touches?: number; below_minimum?: boolean; drop_tiers?: number; dropped?: boolean;
}
/** 0174: one Sales month on the statement (the mode, days, tier, touches and the drop), as a line. */
export interface MonthLine { month: string; label: string; work_mode: 'in_person' | 'remote'; tier_days: number; tier_bps: number; rate_bps: number; touches: number; min_touches: number;
  below_minimum: boolean; dropped: boolean; locked: boolean; line: string }
export interface CommissionRow {
  id: string; booking_number: string; kind: 'commission' | 'clawback' | 'adjustment' | 'owner_recruit'; month: string; month_label: string; rental_days: number; tier_days: number | null;
  base_cents: number; /** r35 UX (1109): the add-on part of the base */ addon_base_cents?: number; rate_bps: number; amount_cents: number; status: 'accruing' | 'pending_approval' | 'approved' | 'paid' | 'reversed' | 'void'; reason: string | null; note: string | null;
  scheme: string | null; earned_at: string | null; approved_at: string | null; paid_at: string | null; month_open: boolean; work_mode?: 'in_person' | 'remote' | null;
  paid: { method: string; reference: string | null; paid_on: string; pay_period: string | null } | null;
  /** 0340: a commission for an owner brought in, and its clawbacks: what it is for */
  what?: string; owner?: string;
}
export interface StaffCommissions {
  scheme: 'flat' | 'sales_tier' | 'override'; month: MonthProgress;
  totals: { not_earned: number; pending: number; approved: number; paid: number; reversed: number; earned: number };
  rows: CommissionRow[];
  mode?: 'in_person' | 'remote' | null; months?: MonthLine[];
}

export const pctBps = (bps: number) => `${bps % 100 === 0 ? bps / 100 : (bps / 100).toFixed(2)}%`;
const METHOD: Record<string, string> = { e_transfer: 'e-Transfer', bank_transfer: 'bank transfer', wise: 'Wise', cash: 'cash', other: 'another way', pay_statement: 'pay statement' };

/** A commission's status in words. */
export function statusWords(r: CommissionRow): string {
  if (r.kind === 'clawback') return r.status === 'paid' ? 'Reversed after payment, taken off a payment' : 'Reversed after payment, taken off your next payment';
  if (r.kind === 'adjustment') return r.status === 'paid' ? 'Adjustment, paid' : r.status === 'approved' ? 'Adjustment, approved' : 'Adjustment, pending approval';
  switch (r.status) {
    case 'accruing': return 'Not earned yet';
    case 'pending_approval': return r.month_open ? 'Pending approval (after the month ends)' : 'Pending approval';
    case 'approved': return 'Approved, to be paid';
    case 'paid': return r.paid ? `Paid ${d(r.paid.paid_on)}, ${METHOD[r.paid.method] ?? r.paid.method}${r.paid.method === 'pay_statement' && r.paid.pay_period ? ` of ${d(r.paid.pay_period)}` : r.paid.reference ? ` ${r.paid.reference}` : ''}` : 'Paid';
    case 'reversed': return 'Reversed';
    default: return 'No commission';
  }
}

/** The month's progress toward the target, as a bar (Sales), or the flat rate. */
export function MonthTarget({ m, own }: { m: MonthProgress; own: boolean }) {
  if (m.scheme !== 'sales_tier') {
    return <p className="small" data-testid="commission-rate">{own ? 'Your' : 'Their'} commission: {pctBps(m.rate_bps)} of the rental charge of each rental {own ? 'you' : 'they'} source{m.scheme === 'override' ? ' (a rate set by an Admin)' : ''}.</p>;
  }
  return (
    <div className="stack" data-testid="sales-target">
      <p className="small"><b>{m.label}: {m.days} of {m.target_days} rental days.</b> {own ? 'Your' : 'Their'} rate now: <b>{pctBps(m.rate_bps)}</b>{m.rises ? `, ${m.rises}` : ', the top tier'}.</p>
      <div role="progressbar" aria-label={`Rental days this month: ${m.days} of the ${m.target_days} target`} aria-valuemin={0} aria-valuemax={m.target_days} aria-valuenow={Math.min(m.days, m.target_days)}
        style={{ position: 'relative', height: '0.9rem', background: 'var(--grey-100)', border: '1px solid var(--grey-300)', borderRadius: 'var(--ui-r-pill)', overflow: 'hidden', maxWidth: '40rem' }}>
        <span style={{ display: 'block', height: '100%', width: `${m.progress_pct}%`, background: 'var(--red-600)' }} />
        <span aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: `${Math.round(100 * m.mid_days / Math.max(m.target_days, 1))}%`, borderLeft: '2px solid var(--text)' }} />
      </div>
      {m.mode && <p className="small" data-testid="sales-mode-line"><b>{m.mode === 'remote' ? 'Remote' : 'In person'}.</b>{m.mode === 'remote' && m.min_touches ? (m.dropped
        ? ` Under ${m.min_touches} touches: the month's rate is ${pctBps(m.rate_bps)} instead of ${pctBps(m.tier_bps ?? m.rate_bps)}.`
        : m.below_minimum ? ` ${m.touches} of ${m.min_touches} touches: if the month ended now the rate would be ${pctBps(m.projected_bps ?? m.rate_bps)}.` : ` ${m.touches} of ${m.min_touches} touches: minimum met.`) : ''}</p>}
      <p className="small muted">Tiers: {m.tiers.map((x, i) => (i === 0 ? `under ${m.tiers[1]?.from_days ?? m.mid_days} days ${pctBps(x.bps)}` : `from ${x.from_days} days ${pctBps(x.bps)}`)).join(', ')}. The month&apos;s tier applies to all of that month&apos;s rentals; days count when a rental is completed and paid.</p>
    </div>
  );
}

export function Commissions({ c, own, compact, rowAction }: { c: StaffCommissions; own: boolean; compact?: boolean; rowAction?: (r: CommissionRow) => ReactNode }) {
  const tot = c.totals;
  if (compact) {
    return (
      <section className="fd-card stack" aria-labelledby="cm-t" data-testid="commissions">
        <h2 className="d4" id="cm-t">Commissions<InfoTip k="commission" topic="commission" /></h2>
        <MonthTarget m={c.month} own={own} />
        <ul className="fd-shots" data-testid="commission-totals">
          <li><span>Not earned yet</span><span>{$(tot.not_earned)}</span></li>
          <li><span>Pending approval</span><span>{$(tot.pending)}</span></li>
          <li><span>Approved</span><span>{$(tot.approved)}</span></li>
          <li><span>Paid</span><span>{$(tot.paid)}</span></li>
          <li><span>Reversed</span><span>{$(tot.reversed)}</span></li>
        </ul>
        {c.rows.length ? <ul className="fd-shots" data-testid="commission-rows">{c.rows.map((r) => (
          <li key={r.id}><span>{r.booking_number} · {r.month_label}{r.owner ? ` · owner ${r.owner}` : ''}</span><span>{$(r.amount_cents)} · {statusWords(r)}</span></li>))}</ul>
          : <p className="small muted">No commissions yet.</p>}
      </section>
    );
  }
  return (
    <Card title="Commissions" testId="commissions">
      <MonthTarget m={c.month} own={own} />
      <div data-testid="commission-totals"><Tiles items={[
        { k: 'Earned', v: $(tot.earned), sub: 'pending, approved and paid, less reversals' },
        { k: 'Pending approval', v: $(tot.pending) },
        { k: 'Approved', v: $(tot.approved), sub: 'to be paid' },
        { k: 'Paid', v: $(tot.paid) }
      ]} />
      <More summary="More figures" testId="commission-more-figures"><Tiles items={[
        { k: 'Reversed', v: $(tot.reversed), warn: tot.reversed > 0 },
        { k: 'Not earned yet', v: $(tot.not_earned), sub: 'rentals ahead or not paid in full' }
      ]} /></More></div>
      <Table<CommissionRow & Record<string, unknown>> list="my-commissions" testId="commission-rows" caption="Commissions" rows={c.rows as Array<CommissionRow & Record<string, unknown>>} rowKey={(r) => r.id}
        empty={own ? 'No commissions yet. Mark a rental "I sourced this client" when you found the renter.' : 'No commissions yet.'} cols={[
          { key: 'booking_number', label: 'Booking', className: 'wrap', render: (r) => <>{r.booking_number}{r.what ? <span className="adm-sub">{r.what}</span> : null}</> },
          { key: 'month_label', label: 'Month' },
          { key: 'rental_days', label: 'Days', num: true, render: (r) => (r.kind === 'commission' ? r.rental_days : '') },
          { key: 'base_cents', label: 'Rental charge and add-ons', num: true, render: (r) => (r.scheme === 'recruit_flat' ? '' : <>{$(r.base_cents)}{Number(r.addon_base_cents ?? 0) > 0 ? <span className="adm-sub" data-testid="commission-addons">incl. {$(r.addon_base_cents)} add-ons</span> : null}</>) },
          { key: 'rate_bps', label: 'Rate', num: true, render: (r) => <>{r.scheme === 'recruit_flat' ? 'flat' : pctBps(r.rate_bps)}{r.work_mode ? <span className="adm-sub">{r.work_mode === 'remote' ? 'remote' : 'in person'}</span> : null}</> },
          { key: 'amount_cents', label: 'Commission', num: true, render: (r) => $(r.amount_cents) },
          { key: 'status', label: 'Status', className: 'wrap', render: (r) => <span data-testid={`commission-status-${r.booking_number}-${r.kind}`}>{statusWords(r)}{r.reason ? <span className="adm-sub">{r.reason}</span> : null}{r.note ? <span className="adm-sub">{r.note}</span> : null}</span> },
          ...(rowAction ? [{ key: 'act', label: 'Actions', render: (r: CommissionRow & Record<string, unknown>) => rowAction(r) }] : [])]} />
      {c.months && c.months.length > 0 && (
        <div data-testid="commission-months"><h3 className="va-duty-h">By month</h3>
          <ul className="small">{c.months.map((x) => <li key={x.month} data-testid={`commission-month-${x.month}`}>{x.line}{x.locked ? ' Approved: the month is locked.' : ''}</li>)}</ul></div>)}
      <ul className="small">
        <li>A commission counts on a rental {own ? 'you' : 'they'} marked &quot;I sourced this client&quot;, or that an Admin credited. It is the rate on the rental charge before tax, after discounts, less refunds.</li>
        <li>It is earned when the rental is completed and paid in full. None is earned on a cancelled, refunded, unpaid or charged-back rental, or on {own ? 'your' : 'their'} own or household rental. {own ? 'Your' : 'Their'} home address must be in {own ? 'your' : 'their'} profile: until it is, a commission waits as not earned yet.</li>
        <li>An Admin approves each commission (a Sales month after it ends), then records the payment. A refund or chargeback after payment is taken off the next payment.</li>
        <li>For an owner {own ? 'you bring' : 'they bring'} in, the commission is the one an Admin approved on the request: a flat amount at the owner&apos;s first paid rental, or a percent of each paid rental for the time approved. It is a CarmaCars expense and never changes the owner&apos;s revenue.</li>
      </ul>
    </Card>
  );
}
