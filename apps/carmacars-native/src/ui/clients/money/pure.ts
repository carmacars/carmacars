// REQ-842 slice 2: the money words and rules, read from the website's own files. What stays here differs from the website's.
export { type DepositWord, type DepositRow, type PayRow, depositWord, depositNext, isDeposit, paidTotals, rentalDue } from '../../../../../../web/src/features/money/money-panels.ts';
import { reasonLabel } from '../../../../../../web/src/features/money/charge-reasons.ts';
export { CHARGE_REASONS } from '../../../../../../web/src/features/money/charge-reasons.ts';
export { reasonLabel };
import { type DepositState } from '../../../../../../web/src/features/money/deposit-state.ts';
export { depositDue } from '../../../../../../web/src/features/money/deposit-state.ts';
export { type DepositState };
import { type DepositAuto } from '../../../../../../web/src/features/money/deposit-auto-text.ts';
export { type DepositAuto };
export { CARD_PAUSED_TITLE } from '../../../../../../web/src/features/money/card-pay.ts';
export { depositMethod, depositStatus } from '../../../../../../web/src/features/money/deposit-words.ts';
import { type TipShare } from '../../../../../../web/src/features/money/tips.ts';
export { type TipRow } from '../../../../../../web/src/features/money/tips.ts';
export { type TipShare };
import { type OwnerUseInvoice } from '../../../../../../web/src/features/money/owner-use.ts';
export { type OwnerUse } from '../../../../../../web/src/features/money/owner-use.ts';
export { type OwnerUseInvoice };
import { type Covers, type EtransferPlan, MAX_ETRANSFER_CENTS, MAX_PROOF_BYTES, PROOF_TYPES, coversWords } from '../../../../../../web/src/features/money/etransfer.ts';
export { COVERS, statusWords } from '../../../../../../web/src/features/money/etransfer.ts';
export { type Covers, type EtransferPlan, MAX_ETRANSFER_CENTS, MAX_PROOF_BYTES, PROOF_TYPES, coversWords };
import { cents } from '../../../../../../web/src/features/offers/model.ts';
export { cents };
export { lineHelp } from '../../../../../../web/src/features/offers/help.ts';
import { type InsurerFeeCode, rateCents, rateProblem } from '../../../../../../web/src/features/insurers/fees.ts';
export { type InsurerFeeCode, rateCents, rateProblem };
export { type PriceChoice, type CarOption, type CarOptions, type CarPreview, carLabel, typedRental, carChangePayload, previewLine } from '../../../../../../web/src/features/booking-page/car-change.ts';
export { type BillingNow, type BillingWant, type BillingMay, billingChanges } from '../../../../../../web/src/features/bookings-now/billing-change.ts';
import { type Opt, type ProtectionResult } from '../../../../../../web/src/features/protection/model.ts';
export { type Opt, type ProtectionResult };
export { CARD_ACK, OPCF_ACK } from '../../../../../../web/src/features/protection/rules.ts';
export { type BookingAddon } from '../../../../../../web/src/features/addons/model.ts';
export { type WaiveInput, type WaiveOut, mayWaiveHere, feeEditPayload } from '../../../../../../web/src/features/money/fee-remove.ts';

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

// ---------------------------------------------------------------- features/money/charge-reasons.ts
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
export function depositStateLine(s: DepositState | null, f: (c: number) => string): string | null {
  if (!s || s.offline_cents === s.card_cents) return null;
  return `Credit card hold ${f(s.card_cents)}; e-Transfer or cash ${f(s.offline_cents)}${s.set_by_staff ? ' (set for this booking)' : ` (${Number(s.multiplier)}x)`}`
    + (s.debit_cents !== s.card_cents && s.debit_cents !== s.offline_cents ? `; debit or prepaid card ${f(s.debit_cents)}` : '');
}

// ---------------------------------------------------------------- features/money/deposit-auto-text.ts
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

// ---------------------------------------------------------------- features/money/tips.ts (tipShareWords)
const ROLE: Record<string, string> = { sales: 'the salesperson', handover: 'the handover', both: 'sold it and did the handover', company: 'CarmaCars', override: 'set by an Admin' };
export function tipShareWords(shares: TipShare[], f: (c: number) => string): string {
  if (!shares.length) return 'not split yet';
  return shares.map((s) => (s.staff_id ? `${s.name} ${f(s.amount_cents)} (${ROLE[s.role] ?? s.role})` : `CarmaCars ${f(s.amount_cents)}`)).join(', ');
}

// ---------------------------------------------------------------- features/money/owner-use.ts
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
export interface EtransferReport {
  id: string; report_number: string; amount_cents: number; covers: Covers; sender_name: string | null; note: string | null; status: 'open' | 'confirmed' | 'declined';
  reported_at: string; reported_by_name: string | null; decided_at: string | null; decided_by_name: string | null; decline_reason: string | null;
  reference: string | null; proof_document_id: string | null;
}
export interface EtransferView { booking_id: string; booking_number: string; status: string; has_deposit: boolean; may_report: boolean; may_decide: boolean; own_report: boolean; plan: EtransferPlan | null; reports: EtransferReport[] }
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

// ---------------------------------------------------------------- features/insurers/fees.ts
export const INSURER_FEES: ReadonlyArray<{ code: InsurerFeeCode; short: string; label: string; box: string }> = [
  { code: 'vlf', short: 'VLF', label: 'VLF (vehicle licence fee)', box: '43' },
  { code: 'ldw', short: 'LDW', label: 'LDW (loss damage waiver)', box: '45' },
  { code: 'tldw', short: 'T&LDW', label: 'T&LDW (theft and loss damage waiver)', box: '46' },
  { code: 'pap_pec', short: 'PAP/PEC', label: 'PAP/PEC (personal accident and effects coverage)', box: '47' },
  { code: 'waiver_saver', short: 'Waiver Saver', label: 'Waiver Saver', box: 'Waiver Saver' }
];
const INSURER_FEE_CODES: ReadonlySet<string> = new Set(INSURER_FEES.map((f) => f.code));
export const isInsurerFee = (code: string | null | undefined): boolean => !!code && INSURER_FEE_CODES.has(code);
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

// ---------------------------------------------------------------- features/bookings-now/billing-change.ts and model.ts (PLAN)
export const PLAN: Record<string, string> = { whole: 'Paid in full', weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly', insurer: 'Insurer billed', owner: 'Owner trip' };

// ---------------------------------------------------------------- features/booking-page/readiness.ts (openToShow)
export const openToShow = (c: number) => (c >= 100 ? c : 0);

// ---------------------------------------------------------------- features/protection/model.ts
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

