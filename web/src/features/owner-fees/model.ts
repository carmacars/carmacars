// REQ-973 (6570): the fee breakdown read (app.fee_breakdown_view) and its CSV. One shape for the owner portal, Admin, the app and the PDF.
// relative, so the app (apps/carmacars-native) imports this file too
import { FEE_BUCKETS, FEES } from '../app-words/owner-money.ts';

export interface FeeLine { code: string; label: string; bucket: string; revenue_class: string; amount_cents: number; hst_cents: number }
export interface FeePayment { kind: 'payment' | 'refund'; id: string; at: string; method: string | null; provider: string | null; purpose: string | null; amount_cents: number; reference: string | null }
export interface FeeRow {
  booking_id: string; booking_number: string; vehicle_id: string; owner_id: string | null; status: string; pickup_at: string; return_at: string; ends_on: string;
  in_progress: boolean; shareholder: boolean; fees: FeeLine[]; buckets: Record<string, number>;
  charged_cents: number; hst_cents: number; total_cents: number; paid_cents: number; deposit_applied_cents: number; owing_cents: number; payments: FeePayment[];
  has_split: boolean; owner_revenue_cents: number | null; kept_before_share_cents: number | null; company_share_bps: number | null; company_share_cents: number | null;
  owner_payout_cents: number | null; kickback_cents: number | null; owner_expense_cents: number | null; partner_cost_cents: number | null;
  statement_id: string | null; statement_number: string | null; on_statement_owner_revenue_cents: number | null; on_statement_share_cents: number | null;
  on_statement_cents: number | null; on_statement_partial: boolean | null; earned_days: number | null; rental_days: number | null; counts_for_owner: boolean;
}
export interface FeeTotals {
  bookings: number; charged_cents?: number | null; hst_cents?: number | null; total_cents?: number | null; paid_cents?: number | null; deposit_applied_cents?: number | null;
  owing_cents?: number | null; owner_revenue_cents?: number | null; kept_before_share_cents?: number | null; company_share_cents?: number | null;
  owner_payout_cents?: number | null; on_statement_cents?: number | null;
  buckets: Record<string, number>;
}
export interface FeeCar { vehicle_id: string; vehicle_name: string; plate: string | null; shareholder: boolean; totals: FeeTotals; bookings: FeeRow[] }
export interface FeeBreakdown { cars: FeeCar[]; totals: FeeTotals; statement_number?: string; statement_month?: string; owner_name?: string }

/** The fee groups that hold money, in the fixed order. */
export function bucketsUsed(b: FeeBreakdown): Array<readonly [string, string]> {
  return FEE_BUCKETS.filter(([k]) => (b.totals.buckets?.[k] ?? 0) !== 0 || b.cars.some((c) => (c.totals.buckets?.[k] ?? 0) !== 0));
}

/** The money lines of a booking or a group: [label, cents]. The split lines only where the booking has one. */
export function moneyLines(t: Pick<FeeTotals, 'charged_cents' | 'hst_cents' | 'total_cents' | 'paid_cents' | 'deposit_applied_cents' | 'owing_cents' | 'owner_revenue_cents' | 'kept_before_share_cents' | 'company_share_cents' | 'owner_payout_cents' | 'on_statement_cents'>,
  o: { split: boolean; pct?: string } = { split: true }): Array<[string, number]> {
  const owing = t.owing_cents ?? 0;
  const rows: Array<[string, number]> = [[FEES.charged, t.charged_cents ?? 0], [FEES.hst, t.hst_cents ?? 0], [FEES.total, t.total_cents ?? 0], [FEES.paid, t.paid_cents ?? 0]];
  if (t.deposit_applied_cents) rows.push([FEES.fromDeposit, t.deposit_applied_cents]);
  rows.push([owing < 0 ? FEES.overpaid : FEES.owing, Math.abs(owing)]);
  if (o.split) rows.push([FEES.revenue, t.owner_revenue_cents ?? 0], [FEES.keptBefore, t.kept_before_share_cents ?? 0], [FEES.share(o.pct ?? ''), t.company_share_cents ?? 0], [FEES.ownerShare, t.owner_payout_cents ?? 0]);
  if (t.on_statement_cents !== null && t.on_statement_cents !== undefined) rows.push([FEES.onStatement, t.on_statement_cents]);
  return rows;
}

export const pctOf = (bps: number | null | undefined) => (bps === null || bps === undefined ? '' : (bps / 100).toLocaleString('en-CA', { maximumFractionDigits: 2 }));

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // a leading = + - @ would run as a formula in a spreadsheet
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));

/** The CSV: one row per booking, a total row per car and one for all cars. Amounts in dollars, before or with tax as the header says. */
export function feeBreakdownCsv(b: FeeBreakdown): string {
  const used = bucketsUsed(b);
  const head = ['Car', 'Plate', 'Booking', 'Pickup', 'Return', 'Status', ...used.map(([, l]) => `${l} (before tax)`), FEES.charged, FEES.hst, FEES.total, FEES.paid, FEES.fromDeposit,
    FEES.owing, FEES.revenue, FEES.keptBefore, 'CarmaCars share %', FEES.share(''), FEES.ownerShare, FEES.onStatement, 'Statement', FEES.payments];
  const out = [head];
  const total = (label: string, car: FeeCar | null, t: FeeTotals) => [label, car?.plate ?? '', '', '', '', '', ...used.map(([k]) => dollars(t.buckets?.[k] ?? 0)),
    dollars(t.charged_cents), dollars(t.hst_cents), dollars(t.total_cents), dollars(t.paid_cents), dollars(t.deposit_applied_cents), dollars(t.owing_cents),
    dollars(t.owner_revenue_cents), dollars(t.kept_before_share_cents), '', dollars(t.company_share_cents), dollars(t.owner_payout_cents), dollars(t.on_statement_cents), '', ''];
  for (const c of b.cars) {
    for (const r of c.bookings) {
      out.push([c.vehicle_name, c.plate ?? '', r.booking_number, r.pickup_at.slice(0, 10), r.return_at.slice(0, 10), r.status, ...used.map(([k]) => dollars(r.buckets?.[k] ?? 0)),
        dollars(r.charged_cents), dollars(r.hst_cents), dollars(r.total_cents), dollars(r.paid_cents), dollars(r.deposit_applied_cents), dollars(r.owing_cents),
        dollars(r.owner_revenue_cents), dollars(r.kept_before_share_cents), pctOf(r.company_share_bps), dollars(r.company_share_cents), dollars(r.owner_payout_cents),
        dollars(r.on_statement_cents), r.statement_number ?? '',
        r.payments.map((p) => `${p.at.slice(0, 10)} ${p.kind === 'refund' ? FEES.refund : (p.method ?? '').replace(/_/g, ' ')} ${dollars(p.amount_cents)}${p.reference ? ` ${FEES.ref(p.reference)}` : ''}`).join('; ')]);
    }
    out.push(total(`${FEES.carTotals}: ${c.vehicle_name}`, c, c.totals));
  }
  out.push(total(FEES.allTotals, null, b.totals));
  return out.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
