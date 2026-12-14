// REQ-842 slice 2: the website's pure money words and rules, copied as they are (no imports) so the app writes the same
// text and makes the same small checks. Each block names its source file under web/src; the integrator may share the
// source files through src/shared.ts instead and delete this copy.

// ---------------------------------------------------------------- lib/format.ts (money)
export function money(cents: number | null | undefined, opts: { cents?: boolean } = {}): string {
  if (cents === null || cents === undefined) return '';
  const v = cents / 100;
  const show = opts.cents || cents % 100 !== 0;
  const s = Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: show ? 2 : 0, maximumFractionDigits: 2 });
  return (v < 0 ? '−$' : '$') + s;
}
/** The "fmt" of the money screens: always with cents. */
export const fmt = (c: number | null | undefined) => money(Number(c ?? 0), { cents: true });

// ---------------------------------------------------------------- lib/clock.ts (torontoAt, clockTo) and features/agreement/model.ts (when)
interface TorontoParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }
let tfmt: Intl.DateTimeFormat | undefined;
export function torontoAt(t: string | number | Date): TorontoParts | null {
  const d = t instanceof Date ? t : new Date(t);
  if (Number.isNaN(d.getTime())) return null;
  tfmt ??= new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const n: Record<string, number> = {};
  for (const p of tfmt.formatToParts(d)) if (p.type !== 'literal') n[p.type] = Number(p.value);
  const year = n.year ?? 1970, month = n.month ?? 1, day = n.day ?? 1;
  return { year, month, day, hour: (n.hour ?? 0) % 24, minute: n.minute ?? 0, second: n.second ?? 0, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}
const two = (n: number) => String(n).padStart(2, '0');
const hm = (p: TorontoParts) => `${((p.hour + 11) % 12) + 1}:${two(p.minute)} ${p.hour < 12 ? 'a.m.' : 'p.m.'}`;
export function clockTo(t: string | number | Date): string { const p = torontoAt(t); return p ? hm(p) : ''; }
const W_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const W_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Thu, Nov 12, 2026, 3:05 p.m." in Toronto time. */
export function when(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '';
  const p = torontoAt(iso);
  if (!p) return '';
  const date = `${W_DAY[p.weekday]}, ${W_MON[p.month - 1]} ${p.day}, ${p.year}`;
  return withTime ? `${date}, ${clockTo(iso)}` : date;
}

// ---------------------------------------------------------------- lib/dates.ts (torontoToday, torontoInputOf, instantOfTorontoInput)
/** Today's date in Toronto, "2026-12-07". */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** A date and time box's value ("YYYY-MM-DDTHH:MM") for an instant, in Toronto wall-clock time. */
export function torontoInputOf(instant: string | Date): string {
  const p = torontoAt(instant);
  return p ? `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}` : '';
}
/** The instant (ISO, UTC) of a box's value read as Toronto time; null when it is not a date and time. The offset is read
 *  from torontoAt (the phone's Intl has no longOffset name): the same instant lib/dates.ts torontoInstant gives. */
export function instantOfTorontoInput(v: unknown): string | null {
  const m = typeof v === 'string' ? v.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/) : null;
  if (!m) return null;
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  const off = (t: number) => { const p = torontoAt(t); return p ? Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - t : -300 * 60000; };
  let t = wall - off(wall);
  t = wall - off(t);
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// ---------------------------------------------------------------- features/money/money-panels.ts
export type DepositWord = 'Not collected' | 'Held' | 'Hold expired' | 'Charged' | 'Released' | 'Partly kept' | 'Waived' | 'No deposit';
export interface DepositRow { hold_expires_at?: string | null; method: string; paid_method?: string | null; status: string; amount_cents: number; captured_cents?: number; released_cents?: number; applied_cents?: number; held_back_cents?: number }
export interface PayRow { purpose: string; kind: string; method: string; amount_cents: number; status: string; covers: string | null; voided?: boolean }
export function depositWord(d: DepositRow | null, depositCents: number, waived = false, now = Date.now(), moneyIn: number | null = null): DepositWord {
  if (waived) return 'Waived';
  if (!d || ['pending', 'failed'].includes(d.status)) return depositCents > 0 ? 'Not collected' : 'No deposit';
  if (moneyIn !== null && moneyIn <= 0 && d.method !== 'card_hold' && d.status === 'captured') return depositCents > 0 ? 'Not collected' : 'No deposit';
  if (d.status === 'held' && d.method === 'card_hold' && d.hold_expires_at && new Date(d.hold_expires_at).getTime() <= now) return 'Hold expired';
  if (d.status === 'held') return 'Held';
  const kept = Number(d.applied_cents ?? 0) + Number(d.held_back_cents ?? 0) + (d.method === 'card_hold' ? Number(d.captured_cents ?? 0) : 0);
  if (d.status === 'settled' || Number(d.released_cents ?? 0) > 0) return kept > 0 ? 'Partly kept' : 'Released';
  if (d.status === 'captured') return d.method === 'card_hold' ? 'Partly kept' : 'Charged';
  if (d.status === 'carried_forward') return 'Charged';
  return 'Not collected';
}
export function depositNext(word: DepositWord, bookingStatus: string): 'collect' | 'settle' | 'held' | 'expired' | 'none' {
  if (word === 'Hold expired') return 'expired';
  if (word === 'Not collected') return ['pending_payment', 'confirmed', 'on_rent'].includes(bookingStatus) ? 'collect' : 'none';
  if (word === 'Held') return ['returned', 'closed'].includes(bookingStatus) ? 'settle' : 'held';
  if (word === 'Charged') return ['returned', 'closed'].includes(bookingStatus) ? 'settle' : 'none';
  return 'none';
}
export const isDeposit = (p: Pick<PayRow, 'purpose' | 'covers'>) => p.purpose === 'deposit' || p.covers === 'deposit';
const counted = (p: PayRow) => !p.voided && ['succeeded', 'partially_refunded', 'refunded'].includes(p.status);
export function paidTotals(rows: PayRow[]): { rental_cents: number; deposit_cents: number; total_cents: number } {
  let rental = 0, deposit = 0;
  for (const p of rows) {
    if (!counted(p) || p.purpose === 'tip') continue;
    const sign = p.kind === 'refund' || p.kind === 'release' ? -1 : p.kind === 'charge' || p.kind === 'capture' ? 1 : 0;
    if (!sign) continue;
    if (isDeposit(p)) deposit += sign * p.amount_cents; else rental += sign * p.amount_cents;
  }
  return { rental_cents: rental, deposit_cents: Math.max(0, deposit), total_cents: rental + Math.max(0, deposit) };
}
export function rentalDue(parts: Array<{ covers: string; open_cents: number }>): { due_cents: number; later_cents: number } {
  const open = (c: string) => Math.max(0, parts.find((p) => p.covers === c)?.open_cents ?? 0);
  return { due_cents: open('rental') + open('fees'), later_cents: open('later') };
}

// ---------------------------------------------------------------- features/money/charge-reasons.ts
export const CHARGE_REASONS = [
  ['mileage', 'Mileage overage'], ['fuel', 'Fuel'], ['cleaning', 'Cleaning'], ['smoking', 'Smoking'], ['late_return', 'Late return'],
  ['tolls', 'Tolls'], ['tickets', 'Tickets/fines'], ['damage', 'Damage'], ['missing_items', 'Missing items'], ['other', 'Other']
] as const;
export const reasonLabel = (code: string | null | undefined) => CHARGE_REASONS.find(([c]) => c === code)?.[1] ?? null;
export function reasonText(code: string, note: string): string | null {
  const label = reasonLabel(code);
  if (!label) return null;
  const n = note.trim();
  if (code === 'other' && !n) return null;
  return n ? `${label}: ${n}` : label;
}
export interface ChargeReasons {
  reasons: Array<{ payment_id: string; code: string; label: string; note: string | null }>;
  fees: Array<{ payment_id: string; fee_cents: number; status: string }>;
}

// ---------------------------------------------------------------- features/money/deposit-state.ts
export interface DepositState {
  card_cents: number; offline_cents: number; debit_cents: number; offline_on: boolean; multiplier: number; set_by_staff: boolean;
  method: string | null; required_cents: number; taken_cents: number; owed_cents: number; over_cents: number;
}
export function depositDue(s: DepositState | null, fallbackCents: number): (method: string) => number {
  return (method) => {
    if (!s) return fallbackCents;
    const need = ['cash', 'e_transfer'].includes(method) ? s.offline_cents : ['debit', 'prepaid'].includes(method) ? s.debit_cents : s.card_cents;
    return Math.max(0, need - s.taken_cents);
  };
}
export function depositStateLine(s: DepositState | null, f: (c: number) => string): string | null {
  if (!s || s.offline_cents === s.card_cents) return null;
  return `Credit card hold ${f(s.card_cents)}; e-Transfer or cash ${f(s.offline_cents)}${s.set_by_staff ? ' (set for this booking)' : ` (${Number(s.multiplier)}x)`}`
    + (s.debit_cents !== s.card_cents && s.debit_cents !== s.offline_cents ? `; debit or prepaid card ${f(s.debit_cents)}` : '');
}

// ---------------------------------------------------------------- features/money/deposit-auto-text.ts
export interface DepositAuto { status: 'off' | 'scheduled' | 'no_card' | 'running' | 'held' | 'failed'; due_at?: string | null; at?: string | null; error?: string | null; amount_cents?: number | null }
export function depositAutoText(a: DepositAuto | null | undefined, w: (iso: string) => string, m: (cents: number) => string): string | null {
  if (!a || a.status === 'off') return null;
  const amt = a.amount_cents ? ` of ${m(a.amount_cents)}` : '';
  switch (a.status) {
    case 'scheduled': return `Deposit hold${amt} placed automatically on the card on file${a.due_at ? ` ${w(a.due_at)}` : ' on the pickup day'}.`;
    case 'no_card': return `No usable card on file for the automatic deposit hold: the renter gets the deposit link; take it at the handover if still missing.`;
    case 'running': return `Deposit hold${amt} being placed on the card on file.`;
    case 'held': return `Deposit hold${amt} placed automatically on the card on file${a.at ? ` ${w(a.at)}` : ''}.`;
    case 'failed': return `Deposit not taken: the automatic hold did not go through (${a.error ?? 'declined'}). The renter was sent the deposit link; take it now if it is still missing.`;
  }
  return null;
}

// ---------------------------------------------------------------- features/money/card-pay.ts
export interface CardPayments { on: boolean; reason: 'setting' | 'processor' | null; e_transfer_email: string | null }
export const cardOn = (s: Pick<CardPayments, 'on'> | null | undefined): boolean => s?.on !== false;
export const CARD_PAUSED_TITLE = 'Card payments are paused';
export function cardPausedWhy(s: Pick<CardPayments, 'reason'> | null | undefined): string {
  return s?.reason === 'setting' ? 'An Admin turned card payments off in Program settings.'
    : 'The card processor is not taking payments right now.';
}
export function etransferMessage(x: { firstName?: string | null; bookingNumber: string; email: string | null; rentalCents: number; depositCents: number; fmt: (c: number) => string }): string {
  const lines = [
    `Hi${x.firstName ? ` ${x.firstName}` : ''}, card payments are paused for a short while, so please pay by Interac e-Transfer:`,
    `Send to: ${x.email ?? 'our e-Transfer email'}`,
    `Message: ${x.bookingNumber}`
  ];
  if (x.rentalCents > 0) lines.push(`Rental: ${x.fmt(x.rentalCents)}`);
  if (x.depositCents > 0) lines.push(`Refundable deposit: ${x.fmt(x.depositCents)} (given back by e-Transfer after the trip)`);
  if (x.rentalCents > 0 && x.depositCents > 0) lines.push(`Total: ${x.fmt(x.rentalCents + x.depositCents)}`);
  lines.push('Then upload the e-Transfer screenshot on your booking (Sign and pay), or reply with it. Thank you!');
  return lines.join('\n');
}

// ---------------------------------------------------------------- features/money/deposit-words.ts
const DEPOSIT_METHOD: Record<string, string> = { card_hold: 'Held on the card', charged: 'Charged to the card', offline: 'Cash or e-Transfer', carried_over: 'Carried over from the last period' };
const DEPOSIT_STATUS: Record<string, string> = { pending: 'Not taken yet', held: 'Held', captured: 'Collected', settled: 'Settled', failed: 'Not taken (declined or the hold lapsed)', carried_forward: 'Moved to the next period' };
export const depositMethod = (m: unknown) => (typeof m === 'string' ? DEPOSIT_METHOD[m] ?? m.replace(/_/g, ' ') : '');
export const depositStatus = (s: unknown) => (typeof s === 'string' ? DEPOSIT_STATUS[s] ?? s.replace(/_/g, ' ') : '');

// ---------------------------------------------------------------- features/money/tips.ts (tipShareWords)
export interface TipShare { staff_id: string | null; name: string; role: string; amount_cents: number }
export interface TipRow { id: string; amount_cents: number; method: string; source: string; status: string; paid_at: string | null; reference: string | null; split_by_admin: boolean; shares: TipShare[] | null }
const ROLE: Record<string, string> = { sales: 'the salesperson', handover: 'the handover', both: 'sold it and did the handover', company: 'CarmaCars', override: 'set by an Admin' };
export function tipShareWords(shares: TipShare[], f: (c: number) => string): string {
  if (!shares.length) return 'not split yet';
  return shares.map((s) => (s.staff_id ? `${s.name} ${f(s.amount_cents)} (${ROLE[s.role] ?? s.role})` : `CarmaCars ${f(s.amount_cents)}`)).join(', ');
}

// ---------------------------------------------------------------- features/money/owner-use.ts
export interface OwnerUseInvoice {
  id: string; invoice_number: string; status: string; total_cents: number; balance_cents: number;
  state: 'card' | 'debit' | 'pay_now' | 'deducting' | null; collect_by: string | null; issued_on: string | null;
  deduct_after: string | null; reminders: number;
  lines: Array<{ description: string; amount_cents: number; note: string | null }>;
}
export interface OwnerUse {
  owner_use: boolean; on: boolean;
  waiting: Array<{ id: string; description: string; amount_cents: number; evidence_status: string | null; missing: string[] | null }>;
  invoices: OwnerUseInvoice[];
}
export function ownerUseStateWords(i: Pick<OwnerUseInvoice, 'status' | 'state' | 'balance_cents' | 'deduct_after' | 'reminders'>, day: (d: string) => string): { word: string; text: string; warn: boolean } {
  if (i.status === 'paid' || i.balance_cents <= 0) return { word: 'Paid', text: 'Paid by the owner.', warn: false };
  const by = i.deduct_after ? day(i.deduct_after) : 'the next statement cut-off';
  switch (i.state) {
    case 'card': return { word: 'Charging the card', text: 'Charged to the owner\'s card on file; waiting for the card to settle.', warn: false };
    case 'debit': return { word: 'Bank debit', text: 'A bank debit from the owner\'s account was started the same day.', warn: false };
    case 'deducting': return { word: 'From the statement', text: 'Not paid in time: it is deducted from the owner\'s next statement as its own line.', warn: true };
    default: return {
      word: 'Waiting for the owner',
      text: `No card on file or the charge failed, so the owner was sent the invoice with a pay link${i.reminders ? ` (${i.reminders} reminder${i.reminders === 1 ? '' : 's'} sent)` : ''}. If it is not paid by ${by}, it is deducted from the next statement.`,
      warn: true
    };
  }
}

// ---------------------------------------------------------------- features/money/etransfer.ts
export type Covers = 'rental' | 'deposit' | 'both';
export interface EtransferReport {
  id: string; report_number: string; amount_cents: number; covers: Covers; sender_name: string | null; note: string | null; status: 'open' | 'confirmed' | 'declined';
  reported_at: string; reported_by_name: string | null; decided_at: string | null; decided_by_name: string | null; decline_reason: string | null;
  reference: string | null; proof_document_id: string | null;
}
export interface EtransferPlan { amount_cents: number; covers: Covers; rental_cents: number; deposit_cents: number; rental_open_cents: number; deposit_owed_cents: number; over_cents: number; problem: string | null }
export interface EtransferView { booking_id: string; booking_number: string; status: string; has_deposit: boolean; may_report: boolean; may_decide: boolean; own_report: boolean; plan: EtransferPlan | null; reports: EtransferReport[] }
export const MAX_ETRANSFER_CENTS = 10_000_000;
export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
export const PROOF_TYPES: Record<string, 'jpg' | 'png' | 'pdf'> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };
export const COVERS: Array<[Covers, string]> = [['rental', 'The rental and fees'], ['deposit', 'The deposit'], ['both', 'Both']];
export const coversWords = (c: string): string => ({ rental: 'the rental and fees', deposit: 'the deposit', both: 'the rental and the deposit' } as Record<string, string>)[c] ?? c;
export const statusWords = (s: string): string => ({ open: 'Waiting for Finance', confirmed: 'Confirmed received', declined: 'Not received' } as Record<string, string>)[s] ?? s;
export function etCents(s: string): number | null {
  const t = String(s ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export function reportProblem(f: { amount: string; covers: string; file: { size: number; type: string } | null; hasDeposit: boolean }): string {
  const c = etCents(f.amount);
  if (c === null || c <= 0) return 'Enter the amount the renter sent.';
  if (c > MAX_ETRANSFER_CENTS) return 'That amount is too large for one e-Transfer: check it.';
  if (!['rental', 'deposit', 'both'].includes(f.covers)) return 'Choose what it covers.';
  if (f.covers !== 'rental' && !f.hasDeposit) return 'This booking has no deposit: choose the rental and fees.';
  if (!f.file) return 'Add the screenshot or proof of the e-Transfer.';
  if (f.file.size > MAX_PROOF_BYTES) return 'The proof must be under 10 MB.';
  if (f.file.type && !PROOF_TYPES[f.file.type]) return 'Add a screenshot (JPG or PNG) or a PDF.';
  return '';
}
export function planWords(p: EtransferPlan, f: (c: number) => string): string {
  if (p.problem) return p.problem;
  const parts = [p.rental_cents > 0 ? `${f(p.rental_cents)} for the rental and fees (open ${f(p.rental_open_cents)})` : '',
    p.deposit_cents > 0 ? `${f(p.deposit_cents)} for the deposit (owed by e-Transfer ${f(p.deposit_owed_cents)})` : ''].filter(Boolean);
  const over = p.over_cents > 0 ? ` It is ${f(p.over_cents)} more than is owed: the extra is recorded as Record a payment does.` : '';
  return `Confirm received records ${parts.join(' and ')} by e-Transfer.${over}`;
}
export const waitingLine = (r: Pick<EtransferReport, 'amount_cents' | 'covers' | 'reported_by_name'>, f: (c: number) => string) =>
  `e-Transfer reported, waiting for Finance: ${f(r.amount_cents)} for ${coversWords(r.covers)}${r.reported_by_name ? `, by ${r.reported_by_name}` : ''}.`;

// ---------------------------------------------------------------- features/offers/model.ts (cents)
export const cents = (s: string): number | null => {
  const t = String(s ?? '').replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};

// ---------------------------------------------------------------- features/offers/help.ts (lineHelp)
export function lineHelp(code: string): string {
  if (code === 'rental_charge') return 'The car\'s rate for the whole trip, before fees and HST. From the rate sheet: 1 to 6 days at the daily or weekend rate (never more than the weekly rate), 7 to 29 days at the weekly rate a day (never more than the monthly rate), 30 days or more at the monthly rate for each 30 days. Type a total for the trip, or choose "a day" and type the rate a day.';
  if (code.startsWith('young_driver')) return 'Charged for a driver under 26: a rate a day up to a cap per rental (per 30 days on a long rental), from Settings, fees. Type the amount for the whole trip to change it; 0 removes it.';
  if (code === 'additional_driver') return 'Each driver besides the renter: a rate a day up to a cap per rental, from Settings, fees. Type the amount for the whole trip.';
  if (code === 'coverage_sold') return 'Option 3, the Protection Plan: covers damage to the car instead of the renter\'s own insurance or a credit card\'s. Priced from Settings, Protection Plan prices (a day or per rental). Type the amount for the whole trip.';
  if (code === 'delivery' || code === 'pickup') return 'Bringing the car to the renter, or collecting it: from the car\'s rate card or the distance. Type the amount to change it.';
  if (['vlf', 'ldw', 'tldw', 'pap_pec', 'waiver_saver'].includes(code)) return 'A charge to the insurer on an insurance replacement (VLF, LDW, T&LDW, PAP/PEC or Waiver Saver): the rate a day typed for this booking, times the days, plus HST. Insurer bookings only.';
  if (code === 'custom_fee') return 'A charge the list has not got. The renter sees what you type. Tick HST when tax applies.';
  if (code === 'hst') return '13% Ontario HST on each taxable line, worked out from the amounts above.';
  if (code === 'deposit') return 'Taken at pickup (a card hold, cash or e-Transfer) and given back after the return, less any charges. Not part of the total.';
  if (code === 'km') return 'Kilometres included a day, times the days. Extra kilometres are charged at the return at the car\'s rate per km.';
  if (['winter_tire', 'baby_seat', 'addon'].includes(code)) return 'An add-on: priced from the add-on list (a day up to a cap, or per trip). Type the amount for the whole trip to change it; 0 removes it.';
  return 'A line of this booking\'s price. Type a new amount (before HST) to change it.';
}

// ---------------------------------------------------------------- features/insurers/fees.ts
export type InsurerFeeCode = 'vlf' | 'ldw' | 'tldw' | 'pap_pec' | 'waiver_saver';
export const INSURER_FEES: ReadonlyArray<{ code: InsurerFeeCode; short: string; label: string; box: string }> = [
  { code: 'vlf', short: 'VLF', label: 'VLF (vehicle licence fee)', box: '43' },
  { code: 'ldw', short: 'LDW', label: 'LDW (loss damage waiver)', box: '45' },
  { code: 'tldw', short: 'T&LDW', label: 'T&LDW (theft and loss damage waiver)', box: '46' },
  { code: 'pap_pec', short: 'PAP/PEC', label: 'PAP/PEC (personal accident and effects coverage)', box: '47' },
  { code: 'waiver_saver', short: 'Waiver Saver', label: 'Waiver Saver', box: 'Waiver Saver' }
];
const INSURER_FEE_CODES: ReadonlySet<string> = new Set(INSURER_FEES.map((f) => f.code));
export const isInsurerFee = (code: string | null | undefined): boolean => !!code && INSURER_FEE_CODES.has(code);
export function rateCents(typed: string | null | undefined): number | null {
  const t = String(typed ?? '').replace(/[$,\s]/g, '');
  if (!t) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export function rateProblem(typed: string | null | undefined): string | null {
  return String(typed ?? '').trim() && rateCents(typed) === null ? 'Type the rate a day in dollars and cents, for example 12.50.' : null;
}
export function insurerFeesPayload(typed: Record<string, string>, before: Record<string, number> = {}): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const f of INSURER_FEES) {
    if (rateProblem(typed[f.code])) continue;
    const now = rateCents(typed[f.code]) || null;
    const was = before[f.code] ?? null;
    if (now !== was) out[f.code] = now;
  }
  return out;
}
export function feeForDays(rate: number | null, days: number, m: (c: number) => string): string {
  if (!rate || !(days > 0)) return '';
  return `= ${m(rate * days)} for ${days} day${days === 1 ? '' : 's'}`;
}
export function typedFrom(rates: Record<string, number> | null | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(rates ?? {}).filter(([k, v]) => INSURER_FEE_CODES.has(k) && v > 0).map(([k, v]) => [k, (v / 100).toFixed(2)]));
}

// ---------------------------------------------------------------- features/booking-page/car-change.ts
export type PriceChoice = 'keep' | 'adjust';
export interface CarOption { vehicle_id: string; name: string; plate: string | null; total_cents: number; difference_cents: number }
export interface CarOptions { refusal: string | null; total_cents: number; rental_cents?: number; cars: CarOption[] }
export interface CarPreview { old_total_cents: number; total_cents: number; difference_cents: number; refund_cents: number; open_cents: number }
const dollars = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (c: number) => (c === 0 ? 'same price' : `${c > 0 ? '+' : '-'}${dollars(Math.abs(c))}`);
export const carLabel = (v: CarOption) => `${v.name}${v.plate ? `, ${v.plate}` : ''}: its rate sheet ${dollars(v.total_cents)} (${signed(v.difference_cents)})`;
export function typedRental(s: string): number | null {
  const t = String(s ?? '').replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : Number.NaN;
}
export function carChangePayload(f: { booking: string; vehicle: string; price: PriceChoice; rental: string; reason: string }): Record<string, unknown> {
  const p: Record<string, unknown> = { booking: f.booking, vehicle: f.vehicle, price: f.price, reason: f.reason.trim() };
  const r = f.price === 'adjust' ? typedRental(f.rental) : null;
  if (r !== null && !Number.isNaN(r)) p.rental_charge_cents = r;
  return p;
}
export function previewLine(x: CarPreview, price: PriceChoice): string {
  if (price === 'keep') return `Same price: the total stays ${dollars(x.old_total_cents)}.`;
  const base = `New total ${dollars(x.total_cents)} (${signed(x.difference_cents)}, was ${dollars(x.old_total_cents)}).`;
  if (x.refund_cents > 0) return `${base} ${dollars(x.refund_cents)} back to the renter goes to To do for approval; nothing is refunded by itself.`;
  if (x.difference_cents > 0) return `${base} ${dollars(x.difference_cents)} more is left open for the renter to pay.`;
  return base;
}

// ---------------------------------------------------------------- features/bookings-now/billing-change.ts and model.ts (PLAN)
export interface BillingNow { plan: string; rolling: boolean; checkins: boolean; fixed: number | null }
export type BillingWant = BillingNow;
export interface BillingMay { plan: boolean; rolling: boolean; checkins: boolean; fixed: boolean }
const PLAN_WORDS: Record<string, string> = { auto: 'automatic', whole: 'the whole rental at once', weekly: 'every week', biweekly: 'every 2 weeks', monthly: 'every month' };
export function billingChanges(now: BillingNow, want: BillingWant, may: BillingMay): Array<{ part: 'plan' | 'rolling' | 'checkins'; text: string }> {
  const out: Array<{ part: 'plan' | 'rolling' | 'checkins'; text: string }> = [];
  if (may.plan && (want.plan !== now.plan || (may.fixed && want.fixed !== now.fixed))) {
    const fixed = may.fixed && want.fixed ? `, ${(want.fixed / 100).toFixed(2)} dollars a payment` : '';
    out.push({ part: 'plan', text: `Payment plan: from ${PLAN_WORDS[now.plan] ?? now.plan} to ${PLAN_WORDS[want.plan] ?? want.plan}${fixed}. The total and the payments already made do not change.` });
  }
  if (may.rolling && want.rolling !== now.rolling) out.push({ part: 'rolling', text: want.rolling ? 'Long-term, paid weekly: turns on. The car stays out until the renter gives notice.' : 'Long-term, paid weekly: turns off. The car shows free after the current return.' });
  if (may.checkins && want.checkins !== now.checkins) out.push({ part: 'checkins', text: want.checkins ? 'Monthly check-in visits: turn on.' : 'Monthly check-in visits: turn off. No more visits or reminders.' });
  return out;
}
export const PLAN: Record<string, string> = { whole: 'Paid in full', weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly', insurer: 'Insurer billed', owner: 'Owner trip' };

// ---------------------------------------------------------------- features/booking-page/readiness.ts (openToShow)
export const openToShow = (c: number) => (c >= 100 ? c : 0);

// ---------------------------------------------------------------- features/protection/model.ts
export type Opt = 1 | 2 | 3;
export interface ProtectionOption {
  option: Opt; label: string; current: boolean; available: boolean; problem: string | null; rule?: string | null;
  applies: 'now' | 'review' | 'ask'; change_cents: number | null; new_total_cents: number; deposit_change_cents: number; needs: string;
}
export interface ProtectionRequest {
  id: string; status: 'pending' | 'approved' | 'declined' | 'withdrawn' | 'superseded'; to_option: 1 | 2; to_label: string; reason: string | null;
  decision_note: string | null; created_at: string; decided_at: string | null; insurer_name: string | null; policy_number: string | null; policy_expiry: string | null;
}
export interface ProtectionOptions {
  booking_number: string; status: string; option: number | null; option_label: string; side: 'staff' | 'renter'; may: boolean; why_not: string | null;
  days: number; plan_cents: number | null; plan_hst_cents: number | null; plan_daily_cents: number | null; deposit_cents: number; total_cents: number; open_cents: number;
  options: ProtectionOption[]; request: ProtectionRequest | null; may_review?: boolean;
  card: { id: string; label: string; check: { result: string; message: string } } | null; card_ack: boolean; opcf27_ack: boolean;
  history: Array<{ id: string; from_label: string; to_label: string; total_before_cents: number; total_after_cents: number; note: string | null; side: 'staff' | 'renter'; by: string | null; at: string }>;
}
export interface ProtectionResult {
  applied?: boolean; asked?: boolean; status?: string; was?: string; to_label?: string; total_before_cents?: number; total_after_cents?: number;
  difference_cents?: number; open_cents?: number; refund_id?: string | null; offer_version?: number | null; override?: boolean; request_id?: string;
}
export const TITLE: Record<Opt, string> = { 1: 'Own insurance (OPCF 27)', 2: 'Credit card coverage', 3: 'Protection Plan' };
export const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export function changeText(o: Pick<ProtectionOption, 'change_cents' | 'current'>): string {
  if (o.current) return 'Current';
  if (o.change_cents === null) return 'Price not set';
  if (o.change_cents === 0) return 'No price change';
  return `${o.change_cents > 0 ? '+' : '-'}${fmt(Math.abs(o.change_cents))}`;
}
export function planText(x: Pick<ProtectionOptions, 'plan_daily_cents' | 'plan_cents' | 'plan_hst_cents' | 'days'>): string {
  if (x.plan_cents === null || x.plan_daily_cents === null) return '';
  const tax = Number(x.plan_hst_cents ?? 0);
  return `${fmt(x.plan_daily_cents)} a day x ${x.days} ${x.days === 1 ? 'day' : 'days'} = ${fmt(x.plan_cents)}${tax ? ` plus ${fmt(tax)} HST` : ''}`;
}
export function totalText(x: Pick<ProtectionOptions, 'total_cents'>, o: Pick<ProtectionOption, 'new_total_cents'>): string {
  return `Total ${fmt(x.total_cents)} now, ${fmt(o.new_total_cents)} after the change.`;
}
export function whatHappens(o: ProtectionOption, x: Pick<ProtectionOptions, 'status' | 'side'>): string {
  const offer = ['requested', 'offered', 'pending_payment'].includes(x.status);
  if (o.applies === 'review') return 'Send your proof: our team checks it, usually within 2 hours, and the change takes effect once approved. The Protection Plan stays until then.';
  if (o.applies === 'ask') return 'Your offer is waiting for payment: we send it again with the Protection Plan for you to approve.';
  const money_ = (o.change_cents ?? 0) > 0
    ? (x.side === 'renter' ? `You pay ${fmt(o.change_cents)} more on this page.` : `${fmt(o.change_cents)} becomes a balance to collect (Money > Collect); nothing is charged by itself.`)
    : (o.change_cents ?? 0) < 0 ? (x.side === 'renter' ? `${fmt(-Number(o.change_cents))} comes off; if it was paid, we refund it.` : `${fmt(-Number(o.change_cents))} comes off; a paid plan becomes a refund for an Admin to approve.`)
    : 'The price stays the same.';
  const doc = offer ? (x.side === 'staff' ? ' The offer is sent again for the renter to approve.' : '') : ' The agreement shows the change; sign the new version if asked.';
  return `${money_}${doc}`;
}
export function resultText(r: ProtectionResult): string {
  if (r.asked) return 'We have your choice: we send the offer again with the Protection Plan.';
  if (r.applied === false) return 'Sent for review. We let you know as soon as it is checked.';
  const total = r.total_before_cents !== undefined ? ` Total ${fmt(r.total_before_cents)} to ${fmt(r.total_after_cents)}.` : '';
  const open = (r.open_cents ?? 0) > 0 ? ` ${fmt(r.open_cents)} open to pay.` : '';
  const refund = r.refund_id ? ' A refund waits for approval.' : '';
  return `Changed to ${r.to_label ?? 'the new option'}.${total}${open}${refund}${r.override ? ' (Admin override recorded.)' : ''}`;
}
export const CARD_ACK = 'I will pay for this rental with this credit card. I understand its coverage counts only on the card that paid.';
export const OPCF_ACK = 'I will upload my auto policy: the pink slip and the OPCF 27 endorsement page. The car is not handed over until it is approved.';

// ---------------------------------------------------------------- features/addons/model.ts (BookingAddon)
export interface BookingAddon {
  id: string; addon_id: string; code: string; name: string; quantity: number; hours: number | null; pricing_unit: string; unit_price_cents: number;
  status: 'pending' | 'confirmed'; added_via: string; after_booking: boolean; paid: boolean; amount_cents: number | null; hst_cents: number | null;
  needs_prep: boolean; needs_confirmation: boolean; prepaid_fuel: boolean; handover_note: string | null; kept_on_cancel?: boolean; line_item_id?: string | null;
}

// ---------------------------------------------------------------- features/money/fee-remove.ts (REQ-1146)
export interface WaiveInput {
  lines: Record<string, number>; reason: string; admin: boolean; extending: boolean;
  shortNotice: boolean; waive: boolean; waiveReason: string;
}
export type WaiveOut = { error: string } | { lines: Record<string, number>; reason: string; waive_short_notice?: true; short_notice_waive_reason?: string };
export const mayWaiveHere = (shortNotice: boolean, extending: boolean, admin: boolean) => shortNotice && (extending || admin);
export function feeEditPayload(x: WaiveInput): WaiveOut {
  const lines = { ...x.lines };
  let reason = x.reason.trim();
  const waiving = x.waive && mayWaiveHere(x.shortNotice, x.extending, x.admin);
  if (waiving && x.waiveReason.trim().length < 3) return { error: 'Type why the short-notice upcharge is waived, or switch it off.' };
  if (waiving && !x.extending) {
    lines.lead_time = 0;
    reason = reason || x.waiveReason.trim();
  }
  if (Object.values(lines).some((c) => c === 0) && reason.length < 3) return { error: 'Type why the fee is removed (kept with the booking).' };
  return { lines, reason, ...(waiving && x.extending ? { waive_short_notice: true as const, short_notice_waive_reason: x.waiveReason.trim() } : {}) };
}
