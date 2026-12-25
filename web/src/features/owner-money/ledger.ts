// REQ-1175 (the owner Dec 15 2026: "It's just stuff that we have to bill to them, and it's rentals earning them income"): one
// owner money page for owners, Admin and the app. Three numbers (earned this month, billed and still open, what the owner
// receives next) and one list of every statement, invoice and payout. Pure: the web page, Admin's owner page and the app
// read it. The numbers are the ones the portal showed before (earnedThisMonth, payoutLine), so totals stay identical.
import { earnedThisMonth } from '../owner/now.ts';
import { payoutLine } from '../owner/insights.ts';
import type { PayoutStep } from '../owner/types.ts';

export type MoneyKind = 'earned' | 'billed' | 'paid';
export interface MoneyLine { key: string; kind: MoneyKind; date: string; number: string; title: string; cents: number; status: string; href: string; due: boolean;
  /** a billed line: the invoice as read, for its title and status words (owner/types.ts invoiceTitle, invoiceStatus) */
  invoice?: LedgerHome['invoices'][number] }
export interface LedgerHome {
  next_payout_date: string;
  statements: Array<{ id: string; statement_number: string; statement_month: string; payout_date: string; status: string; payout_cents: number; merged_into?: string | null }>;
  invoices: Array<{ id: string; invoice_number: string; vehicle_name: string; billing_date: string; status: string; total_cents: number; balance_cents?: number; payable: boolean; kind?: string; title?: string | null;
    period_month?: string | null; pending?: boolean; partly_paid?: boolean; from_statement?: boolean }>;
  vehicles?: unknown[]; payout_waiting_on?: PayoutStep[];
  payouts: Array<{ id: string; kind: string; amount_cents: number; scheduled_for: string; status: string; merged_into?: string | null }>;
}
export interface MoneyLinks { statement: (id: string) => string; invoice: (n: string) => string; payout: string }
export const OWNER_LINKS: MoneyLinks = { statement: (id) => `/owner/statements/${id}`, invoice: (n) => `/owner/invoices/${encodeURIComponent(n)}`, payout: '/owner/money?show=paid' };
export const adminLinks = (ownerId: string): MoneyLinks => ({ statement: (id) => `/admin/statements/${id}`, invoice: (n) => `/admin/invoices/${encodeURIComponent(n)}`, payout: `/admin/owners/${ownerId}?tab=money&show=paid` });

/** Old tab names (statements, payouts, invoices) open the same list filtered. */
export const SHOW_OF_TAB: Record<string, MoneyKind> = { statements: 'earned', payouts: 'paid', invoices: 'billed' };
export function showOf(sp: { show?: string; tab?: string }): MoneyKind | 'all' {
  const v = sp.show ?? (sp.tab ? SHOW_OF_TAB[sp.tab] : undefined);
  return v === 'earned' || v === 'billed' || v === 'paid' ? v : 'all';
}

/** Open invoices: billed and not paid yet (void, draft and credit notes are not money the owner owes). */
const openInvoice = (i: LedgerHome['invoices'][number]) => !['void', 'draft', 'paid'].includes(i.status) && i.kind !== 'credit_note' && (i.balance_cents ?? i.total_cents) > 0;

export function moneyNumbers(home: LedgerHome, mtd: Parameters<typeof earnedThisMonth>[0], today?: string) {
  const earned = earnedThisMonth(mtd);
  const next = payoutLine(home, mtd, today);
  const open = home.invoices.filter(openInvoice);
  return {
    earned: { cents: earned.cents, final: earned.final },
    billed: { cents: open.reduce((t, i) => t + (i.balance_cents ?? i.total_cents), 0), count: open.length },
    receive: { cents: next.cents, date: next.date, state: next.state }
  };
}

export function moneyLines(home: LedgerHome, links: MoneyLinks, show: MoneyKind | 'all' = 'all'): MoneyLine[] {
  const out: MoneyLine[] = [
    ...home.statements.map((s): MoneyLine => ({ key: `s:${s.id}`, kind: 'earned', date: s.payout_date, number: s.statement_number, title: s.statement_month,
      cents: s.payout_cents, status: s.merged_into ? 'merged' : s.status, href: links.statement(s.id), due: false })),
    ...home.invoices.filter((i) => i.status !== 'void' && i.status !== 'draft').map((i): MoneyLine => ({ key: `i:${i.id}`, kind: 'billed', date: i.billing_date, number: i.invoice_number,
      title: i.title ?? i.vehicle_name, cents: i.total_cents, status: i.status, href: links.invoice(i.invoice_number), due: i.payable, invoice: i })),
    ...home.payouts.map((p): MoneyLine => ({ key: `p:${p.id}`, kind: 'paid', date: p.scheduled_for, number: '', title: p.kind, cents: p.amount_cents,
      status: p.merged_into ? 'merged' : p.status, href: links.payout, due: false }))
  ];
  return out.filter((l) => show === 'all' || l.kind === show).sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

/** REQ-1301: what the list opens with: invoices to pay first, then the newest lines, `n` in all; the rest is folded. */
export function foldLines(lines: MoneyLine[], n = 12): { first: MoneyLine[]; older: MoneyLine[] } {
  const sorted = [...lines.filter((l) => l.due), ...lines.filter((l) => !l.due)];
  const at = Math.max(n, lines.filter((l) => l.due).length);
  return sorted.length <= at + 2 ? { first: sorted, older: [] } : { first: sorted.slice(0, at), older: sorted.slice(at) };
}
/** What is left on a partly paid invoice, null on any other line. */
export const leftOf = (l: MoneyLine): number | null => {
  const b = l.invoice?.balance_cents;
  return b !== undefined && b > 0 && b < l.cents && l.invoice!.kind !== 'credit_note' ? b : null;
};
