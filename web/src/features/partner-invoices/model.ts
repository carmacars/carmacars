// Invoices to partners (migration 0547): the words and the line arithmetic the builder shows before saving (the database
// computes the same and is what counts). Pure: the builder and the unit test share it.
export const KINDS: ReadonlyArray<readonly [string, string]> = [['repair', 'Repair (claim)'], ['towing', 'Towing'], ['storage', 'Storage'], ['other', 'Other']];
export const DEFAULT_LINE: Record<string, string> = { repair: 'Outsourced repair services', towing: 'Outsourced towing services', storage: 'Outsourced storage services', other: 'Outsourced services' };
export const STATE_WORDS: Record<string, string> = { draft: 'Draft', sent: 'Sent', partly_paid: 'Partly paid', paid: 'Paid', overdue: 'Overdue', void: 'Void' };
export const METHODS: ReadonlyArray<readonly [string, string]> = [['cheque', 'Cheque'], ['e_transfer', 'e-Transfer'], ['cash', 'Cash'], ['bank_transfer', 'Bank transfer'], ['other', 'Another way']];

/** REQ-1528: what an invoice can take off a booking's deposit (app.invoice_deposit_state, 7949). */
export interface DepositOff { held_cents?: number; available_cents?: number; why?: string | null; over?: boolean; held_back_cents?: number; held_back_reason?: string | null }
/** The deposit typed in the editor, in cents; no booking, no deposit. */
export const depositCents = (typed: string, booking: string) => (booking.trim() ? Math.max(0, cents(typed) || 0) : 0);
const cad = (c: number) => (c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** What is said under the deposit field. */
export function depositNote(s: DepositOff | null, total: number, off: number): string {
  if (!s) return '';
  const room = s.available_cents ?? 0;
  if (off > room) return s.why ?? `Only $${cad(room)} is left to take off.`;
  if (off > total) return 'This is more than the invoice.';
  if (!room) return s.why ?? '';
  const kept = s.held_back_cents ? ` $${cad(s.held_back_cents)} of it is being kept${s.held_back_reason ? ` (${s.held_back_reason.replace(/\.$/, '')})` : ''}.` : '';
  return `$${cad(room)} can come off.${kept} ${s.over ? 'It comes off when you send the invoice.' : 'The car is not back yet: send the invoice after the return.'}`;
}

export interface DraftLine { description: string; quantity: string; unit: string; percent: string; base: string; hst: boolean }
const cents = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return t ? Math.round(Number(t) * 100) : 0; };

/** A line's amount and HST in cents, as the database computes them (a percentage of a base, or quantity x unit). */
export function lineCents(l: DraftLine, hstBps = 1300): { amount: number; hst: number } {
  const pct = l.percent.trim() ? Number(l.percent) : null;
  const amount = pct !== null && Number.isFinite(pct) ? Math.round((cents(l.base) * Math.round(pct * 100)) / 10000) : Math.round((Number(l.quantity) || 0) * cents(l.unit));
  return { amount, hst: l.hst ? Math.round((amount * hstBps) / 10000) : 0 };
}
export function totals(lines: DraftLine[], hstBps = 1300) {
  const each = lines.map((l) => lineCents(l, hstBps));
  const subtotal = each.reduce((t, x) => t + x.amount, 0); const hst = each.reduce((t, x) => t + x.hst, 0);
  return { subtotal, hst, total: subtotal + hst };
}
/** The line as the database takes it. */
export function linePayload(l: DraftLine) {
  const pct = l.percent.trim();
  return { description: l.description, quantity: l.quantity || '1', unit_cents: cents(l.unit), percent_bps: pct ? Math.round(Number(pct) * 100) : null, base_cents: pct ? cents(l.base) : null, hst: l.hst };
}
/** REQ-585 (Dec 19): the lines in a new order: line i moved up (-1) or down (+1); out of range leaves them as they are. */
export function moveLine<T>(lines: T[], i: number, by: -1 | 1): T[] {
  const j = i + by;
  if (i < 0 || i >= lines.length || j < 0 || j >= lines.length) return lines;
  const out = lines.slice(); [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** REQ-1346: the invoice builder opens with the booking's renter. Another name takes the renter's email and phone away (an
 *  insurer's invoice must not reach the renter); the renter's name again brings them back. What staff typed stays. */
export function billTo<T extends { to_name: string; to_email: string; to_phone: string }>(f: T, renter: { to_name?: string | null; to_email?: string | null; to_phone?: string | null }, name: string): T {
  const same = (n: string) => n.trim().toLowerCase() === (renter.to_name ?? '').trim().toLowerCase();
  const pick = (now: string, theirs: string | null | undefined) => (!theirs || (now && now !== theirs) ? now : same(name) ? theirs : '');
  return { ...f, to_name: name, to_email: pick(f.to_email, renter.to_email), to_phone: pick(f.to_phone, renter.to_phone) };
}
