// REQ-975 (the co-owner doc 2 edit 24, migration 6568): what an insurer authorized beside what we entered and bill on an insurance
// replacement, the gap, and the report of every rental as CSV and PDF. The figures come from app.insurer_rate_compare; this
// file only reads them out. Pure: the unit tests run it directly. The files name no company: they are for our own books.
import { money } from '../../lib/format.ts';
import { cell, dollars } from '../insurers/rates.ts';

export interface AuthLine { id: string; kind: 'initial' | 'extension' | 'change'; daily_rate_cents: number | null; days: number | null; total_cents: number | null;
  return_at: string | null; authorized_on: string | null; reference: string | null; note: string | null; at: string; by: string | null;
  /** 7261 (REQ-1206): the vehicle and class authorized with this line */
  vehicle?: string | null; class_code?: string | null }
export interface RateCompare {
  authorized: { daily_rate_cents: number | null; days: number | null; total_cents: number | null; authorized_on: string | null; reference: string | null;
    kind: AuthLine['kind'] | null; recorded_at: string | null; unrecorded: boolean; vehicle?: string | null; class_code?: string | null };
  entered: { daily_rate_cents: number | null; days: number | null; total_cents: number | null; source: 'booking' | 'draft' | 'next_version' | 'sent';
    invoice_number: string | null; invoice_status: string | null };
  last_sent: { version: number; kind: 'estimate' | 'invoice'; sent_at: string; rental_cents: number | null; total_cents: number } | null;
  paid_cents: number;
  difference: { daily_rate_cents: number | null; days: number | null; total_cents: number | null; above_authorized: boolean };
  history: AuthLine[];
}
export interface RateRow { booking_number: string; claim_number: string | null; insurer: string; pickup_at: string; return_at: string; booking_status: string;
  authorized: RateCompare['authorized']; entered: RateCompare['entered']; last_sent: RateCompare['last_sent']; paid_cents: number;
  difference: RateCompare['difference']; authorizations: number }
export interface RateReport { rows: RateRow[]; count: number; from: string | null; to: string | null; today: string; insurer: string | null;
  above_count: number; authorized_cents: number; entered_cents: number; paid_cents: number }

export const AUTH_KIND: Record<AuthLine['kind'], string> = { initial: 'First authorization', extension: 'Extension', change: 'Change' };
export const ENTERED_SOURCE: Record<RateCompare['entered']['source'], string> = {
  booking: 'from the booking (no invoice yet)', draft: 'the draft invoice', next_version: 'the next version (changes not sent)', sent: 'the invoice as sent' };

export const day = (iso: string | null | undefined) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('sv-SE', { timeZone: 'America/Toronto' }) : '');
const $ = (c: number | null | undefined) => (c == null ? 'not given' : money(c, { cents: true }));
const n = (v: number | null | undefined) => (v == null ? 'not given' : String(+v.toFixed(2)));
/** A signed gap: "+$5.00", "-2", "none"; "" when a side is not given. */
export function gap(v: number | null | undefined, cents = true): string {
  if (v == null) return '';
  if (v === 0) return 'none';
  const s = cents ? money(Math.abs(v), { cents: true }) : String(+Math.abs(v).toFixed(2));
  return `${v > 0 ? '+' : '-'}${s}`;
}

/** The three rows of the card (rate, days, total): authorized, entered, the gap, and whether entered is above. */
export type CompareRow = { k: string; authorized: string; entered: string; gap: string; above: boolean };
export function compareRows(c: RateCompare): [CompareRow, CompareRow, CompareRow] {
  const d = c.difference;
  return [
    { k: 'Daily rate', authorized: $(c.authorized.daily_rate_cents), entered: $(c.entered.daily_rate_cents), gap: gap(d.daily_rate_cents), above: (d.daily_rate_cents ?? 0) > 0 },
    { k: 'Days', authorized: n(c.authorized.days), entered: n(c.entered.days), gap: gap(d.days, false), above: (d.days ?? 0) > 0 },
    { k: 'Total (rate x days)', authorized: $(c.authorized.total_cents), entered: $(c.entered.total_cents), gap: gap(d.total_cents), above: (d.total_cents ?? 0) > 0 }];
}

/** The warning on the card, or null: entered above authorized names each figure that is above. */
export function aboveWarning(c: RateCompare): string | null {
  if (!c.difference.above_authorized) return null;
  const what = compareRows(c).filter((r) => r.above).map((r) => `${r.k.replace(' (rate x days)', '').toLowerCase()} ${r.gap}`);
  return `Entered above what the insurer authorized: ${what.join(', ')}. Get a new authorization (Record an authorization) or correct the invoice before sending it.`;
}

const HEAD = ['Booking', 'Insurer', 'Claim', 'Pickup', 'Return', 'Booking status', 'Authorized rate', 'Authorized days', 'Authorized total', 'Authorized on', 'Authorization reference',
  'Authorizations', 'Entered rate', 'Entered days', 'Entered total', 'Entered from', 'Invoice', 'Last version sent', 'Last sent total (with fees and HST)', 'Paid',
  'Rate difference', 'Days difference', 'Total difference', 'Above authorized'];

/** The report as CSV: one line a rental, amounts in dollars, dates as Toronto days; each line ties to its booking and invoice. */
export function rateReportCsv(r: RateReport): string {
  const lines = r.rows.map((x) => [x.booking_number, x.insurer, x.claim_number, day(x.pickup_at), day(x.return_at), x.booking_status.replace(/_/g, ' '),
    dollars(x.authorized.daily_rate_cents), x.authorized.days, dollars(x.authorized.total_cents), day(x.authorized.authorized_on), x.authorized.reference, x.authorizations,
    dollars(x.entered.daily_rate_cents), x.entered.days, dollars(x.entered.total_cents), ENTERED_SOURCE[x.entered.source] ?? x.entered.source, x.entered.invoice_number,
    x.last_sent ? `${x.last_sent.kind} v${x.last_sent.version}, ${day(x.last_sent.sent_at)}` : '', dollars(x.last_sent?.total_cents), dollars(x.paid_cents),
    dollars(x.difference.daily_rate_cents), x.difference.days, dollars(x.difference.total_cents), x.difference.above_authorized ? 'yes' : 'no'].map(cell).join(','));
  return [HEAD.map(cell).join(','), ...lines].join('\r\n') + '\r\n';
}

/** insurer-authorized-vs-billed-2026-12-12.csv (or .pdf); no company name in it. */
export const rateReportFileName = (today: string, ext: 'csv' | 'pdf') => `insurer-authorized-vs-billed-${today}.${ext}`;

