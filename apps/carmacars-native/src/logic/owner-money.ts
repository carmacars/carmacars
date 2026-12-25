// Owner money screens: money and dates written as the site's owner pages write them (web/src/lib/format.ts money with cents,
// features/owner/Blocks.tsx day and monthOf, features/owner-rewards/model.ts pct, dollars and fmtDay). Types only are imported.
import type { PayoutStep } from '../../../../web/src/features/owner/types.ts';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** 123456 -> "$1,234.56", -500 -> "−$5.00": always with cents, a minus sign for money out (the site's money(c, { cents: true })). */
export function cash(cents: number | null | undefined): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return '';
  const c = Math.abs(Math.round(cents));
  return `${cents < 0 ? '−$' : '$'}${group(Math.floor(c / 100))}.${String(c % 100).padStart(2, '0')}`;
}
/** Whole dollars without cents, else with them: "$25", "$25.50" (Rewards). */
export function dollars(cents: number): string {
  const c = Math.abs(Math.round(cents));
  return `${cents < 0 ? '-' : ''}$${group(Math.floor(c / 100))}${c % 100 ? `.${String(c % 100).padStart(2, '0')}` : ''}`;
}
const parts = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return { y: y!, m: m!, d: d! }; };
/** A calendar date: "Fri, Nov 20, 2026". */
export function day(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const { y, m, d } = parts(iso);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}, ${y}`;
}
/** "November 2026". */
export const monthOf = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}/.test(iso) ? `${LONG[parts(iso).m - 1]} ${parts(iso).y}` : '');
/** "Nov". */
export const monthShort = (iso: string) => MONTHS[parts(iso).m - 1] ?? '';
/** An instant or a date in Toronto: "Nov 20, 2026" (Rewards). */
export function fmtDay(v: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const { y, m, d } = parts(v); return `${MONTHS[m - 1]} ${d}, ${y}`; }
  const p = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(v)).map((x) => [x.type, x.value]));
  return `${MONTHS[Number(p.month) - 1]} ${Number(p.day)}, ${p.year}`;
}
/** Basis points as a percent: 1000 -> "10%", 1250 -> "12.5%". */
export const pct = (bps: number) => `${bps % 100 === 0 ? bps / 100 : (bps / 100).toFixed(1)}%`;

// ---------------------------------------------------------------- what the owner money routes answer (web/src/features/owner/types.ts)
export interface DebitTerms { debit_day_text: string; payout_day_text: string; late_fee_rule: string }
export interface InvoiceRow { id: string; invoice_number: string; vehicle_name: string; billing_date: string; total_cents: number; payable: boolean; status: string; balance_cents?: number; kind?: string; title?: string | null; partly_paid?: boolean }
export interface InvoiceWords { status: string; badge: string; title: string; debit: string | null }
export interface MonthToDate {
  month: string; final: boolean; unavailable?: boolean; statement_id?: string; statement_number?: string; payout_cents?: number; payout_date?: string;
  totals?: { owner_revenue_cents: number; revenue_share_cents: number; deductions_cents: number; kickbacks_earned_cents: number; balance_brought_forward_cents: number; payout_cents: number } | null;
  vehicles?: Array<{ vehicle_id: string; name: string; plate: string | null; lines: Array<{ line_type: string; booking_number?: string; starts_on?: string; ends_on?: string; amount_cents?: number }> }>;
  in_progress: Array<{ booking_number: string | null; vehicle_name: string; status: string; pickup_at: string; return_at: string }>;
  held_back?: number;
}
export interface FleetLease {
  cars: Array<{ vehicle_id: string; name: string; plate: string | null; tier: 'regular' | 'troubled' | null; monthly_cents: number | null; delivered_on: string | null; next_payment_on: string | null; status: 'waiting_approval' | 'on_lease' }>;
  next_payment_on: string | null;
}
export interface OwnerMoney {
  home: {
    kind?: 'program' | 'partner' | 'company'; partner?: { payout_basis?: string } | null; fleet_supplier?: boolean; fleet_lease?: FleetLease | null; next_payout_date: string;
    owner: { owner_type: 'individual' | 'corporation'; legal_name: string; corporation_name: string | null };
    invoices: InvoiceRow[];
    /** REQ-1023 (6541): how many open invoices the owner can combine now */
    combinable?: number;
    /** 6613: take open invoices off the payout (deduct) or pay them first */
    payout_choice?: { choice: 'deduct' | 'pay_first'; open_count: number; open_cents: number };
    /** 6740: each step the owner still has to do before a payout can be sent */
    payout_waiting_on?: PayoutStep[];
    statements: Array<{ id: string; statement_number: string; statement_month: string; payout_date: string; status: string; payout_cents: number }>;
    payouts: Array<{ id: string; kind: string; amount_cents: number; method: string; scheduled_for: string; status: string; merged_into?: string | null }>;
    payment_methods: Array<{ id: string; kind: string; status: string; brand_or_bank: string | null; last4: string | null; is_default: boolean }>;
    payout_accounts: Array<{ id: string; method: string; account_last4: string | null; e_transfer_email: string | null; is_current: boolean; verified_at: string | null; submitted_at: string }>;
    auto_debit: { mandate: boolean; bank: string | null; bank_last4: string | null; paused: boolean; next_debit_on: string | null; next_debit_cents: number; processing_cents: number; next_notice_on: string; next_cycle_on: string; terms: DebitTerms; setup_refused?: boolean };
  };
  month_to_date: MonthToDate | null;
  extras: { from: string; to: string; lines: Array<{ line: string; cents: number }>; repairs: Array<{ id: string; on_date: string; car: string; description: string; cents: number; paid_by_label: string }> } | null;
  view: { invoices: Record<string, InvoiceWords>; periods: Record<string, string>; next: { date: string; cents: number | null }; mandate: { personal: string[]; business: string[]; payee: Array<[string, string]> } };
}
