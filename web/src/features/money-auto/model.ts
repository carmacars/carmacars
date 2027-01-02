// REQ-1446: what the Admin's page shows for money that releases itself.
export type Mode = 'off' | 'report' | 'on';
export interface Check { k: string; label: string; ok: boolean; wait: boolean }
export interface AutoRow {
  kind: 'deposit' | 'refund' | 'payout'; id: string; at: string; amount_cents: number; rail: string; passed: boolean; outcome: string;
  checks: Check[]; booking_number: string | null; payee: string | null;
}
export interface MoneyAutoView {
  mode: Mode; on_since: string | null; set_by: string | null; set_at: string | null;
  renter_item_cap_cents: number; renter_day_cap_cents: number; payout_item_cap_cents: number; payout_day_cap_cents: number;
  items: AutoRow[];
}
export const KIND = { deposit: 'Deposit', refund: 'Refund', payout: 'Payout' } as const;
export const RAIL: Record<string, string> = { card_hold: 'releases the hold', card_refund: 'back to the card', interac: 'e-Transfer', payout: 'bank transfer', person: 'a person sends it' };

// REQ-1554: our 407 ETR bill paid from the Airwallex wallet.
export interface BillPayView {
  on: boolean; set_by: string | null; set_at: string | null; item_cap_cents: number; month_cap_cents: number; account_last4: string | null;
  bill: { id: string; amount_cents: number | null; statement_date: string; due_on: string | null; account_last4: string | null; checks: Check[]; status: 'claimed' | 'sent' | 'done' | 'failed' | null } | null;
}
export const BILL_STATUS = { claimed: 'being sent', sent: 'on its way', done: 'paid', failed: 'not paid, see the To do' } as const;
/** The two limits as typed in dollars; null until both are amounts and the month covers at least one bill. */
export function billLimits(item: string, month: string): { item_cap_cents: number; month_cap_cents: number } | null {
  const [i, m] = [item, month].map((x) => (/^\d+(\.\d{1,2})?$/.test(x.trim()) ? Math.round(Number(x) * 100) : 0)) as [number, number];
  return i > 0 && m >= i ? { item_cap_cents: i, month_cap_cents: m } : null;
}
/** Where the newest bill stands, in a few words. A check is worded as what must be true, so a failed one is named as missing. */
export function billSays(v: BillPayView): string {
  if (!v.bill) return '';
  if (v.bill.status) return BILL_STATUS[v.bill.status];
  if (!v.on) return 'not sent';
  const failed = v.bill.checks.filter((c) => !c.ok);
  if (!failed.length) return 'goes next';
  return failed.length === 1 && failed[0]!.k === 'new' ? 'it may have been paid by hand before, so it waits for you' : `held, not met: ${failed[0]!.label}`;
}

// REQ-1552: city tickets paid by a cheque that PostGrid prints and mails.
export interface CityTicket { id: string; notice: string | null; amount_cents: number; due_on: string | null; status: 'claimed' | 'sent' | 'mailed' | 'failed' | null; why: string | null; stuck: boolean }
export interface CityPayView { on: boolean; item_cap_cents: number; week_cap_cents: number; bank_last4: string | null; tickets: CityTicket[] }
export const CHEQUE_STATUS = { claimed: 'being sent', sent: 'cheque being printed', mailed: 'cheque mailed', failed: 'cheque not sent, see the To do' } as const;
export const citySays = (v: CityPayView, x: CityTicket): string => (x.status ? CHEQUE_STATUS[x.status] : !v.on ? 'a person pays it' : x.why ? `a person pays it, not met: ${x.why.split('; ')[0]}` : 'goes next');
