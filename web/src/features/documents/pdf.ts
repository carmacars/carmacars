import 'server-only';
import { companyParty } from '@/lib/format';
import { agreementPdf } from '@/features/agreement/pdf';
import type { Block } from '@/features/agreement/model';
import { hoursText } from '@/features/field-pay/model';
import { partialMonthNotice, periodOf } from '@/features/owner/period';
import { partyLines, type BookingParties } from '@/features/partner-portal/rules';
import { bucketsUsed, moneyLines, pctOf, type FeeBreakdown } from '@/features/owner-fees/model';
import { FEES } from '@/features/app-words/owner-money';
import { insurerInvoiceBlocks, invoiceFooter, issuerBlock, payBlocks, type Pay } from './invoice-blocks';

// The generated documents (docs/blueprint/11-statements-and-reports.md sections 2, 4 and 7): owner
// statements, renter statements and receipts, insurer invoices, investor statements and the yearly
// summary. The facts come from the database (app.pdf_facts, migration 0032); this lays them out with the
// same pdf-lib renderer as the agreements, with the CarmaCars wordmark on every page. Deterministic: the
// same facts give the same bytes, so a stored copy is identified by its SHA-256.
export type DocKind = 'owner_statement' | 'renter_statement' | 'receipt' | 'insurer_invoice' | 'investor_statement' | 'investor_year'
  | 'company_statement' | 'company_owners' | 'company_vehicles' | 'owner_invoice' | 'terms_notice' | 'pay_statement' | 'owner_fee_breakdown';
export const DOC_KINDS: readonly DocKind[] = ['owner_statement', 'renter_statement', 'receipt', 'insurer_invoice', 'investor_statement', 'investor_year',
  'company_statement', 'company_owners', 'company_vehicles', 'owner_invoice', 'terms_notice', 'pay_statement', 'owner_fee_breakdown'];

type F = Record<string, unknown> & { title: string; file_name: string; final: boolean; company: Company };
interface Company { brand: string; legal_name: string; address: string; hst_number: string | null; phone: string; email: string; site: string; logo_key?: string | null }
type Row = Record<string, unknown>;

const n = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : 0);
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
export const dollars = (c: unknown) => {
  const v = n(c) / 100;
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const TZ = 'America/Toronto';
const day = (v: unknown) => {
  if (!v) return '';
  const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? 'UTC' : TZ, year: 'numeric', month: 'short', day: 'numeric' });
};
const month = (v: unknown) => (v ? new Date(`${String(v).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { timeZone: 'UTC', year: 'numeric', month: 'long' }) : '');
const label = (v: unknown) => s(v).replace(/_/g, ' ');
const pct = (bps: unknown) => `${(n(bps) / 100).toLocaleString('en-CA', { maximumFractionDigits: 2 })}%`;

function header(f: F, to: Array<[string, string]>, ref: Array<[string, string]>): Block[] {
  // r35 UX (1108): one issuer block (the trade name, the legal entity, the address, HST, phone and email), then who it is
  // for and its reference, each a two-column table with the values right-aligned
  return [
    { t: 'title', text: f.title },
    issuerBlock(f.company),
    ...(to.length ? [{ t: 'table' as const, head: ['Bill to', ''], kv: true, rows: to }] : []),
    { t: 'table', head: ['Details', ''], kv: true, rows: ref }
  ];
}

const takenOff = (v: Row) => n(v.fees_deducted_cents) + n(v.late_fees_deducted_cents) + n(v.owner_costs_deducted_cents) + n(v.refund_chargeback_deducted_cents);

function ownerStatement(f: F): Block[] {
  const o = (f.owner ?? {}) as Row;
  const t = (f.totals ?? {}) as Row;
  const paid = f.paid as Row | null;
  const blocks = header(f, [['Owner', s(o.legal_name)], ...(s(o.address) ? [['Address', s(o.address)] as [string, string]] : []), ...(o.hst_number ? [['HST number', s(o.hst_number)] as [string, string]] : [])],
    [['Statement', s(f.statement_number)], ['Month', month(f.statement_month)],
      // r44 (2783): the period, and a notice when it is shorter than a full one
      ...(f.period_ends_on ? [['Period', periodOf({ statement_month: s(f.statement_month), period_starts_on: f.period_starts_on ? s(f.period_starts_on) : null, period_ends_on: s(f.period_ends_on) })] as [string, string]] : []),
      // REQ-1061 (6690): a payout past its date goes out once the owner is ready, never on a date already gone
      ['Payout date', !paid && s(f.payout_date) < new Date().toISOString().slice(0, 10) ? 'Once your account is ready' : day(f.payout_date)], ['Status', label(f.status)], ...(f.is_final ? [['Final statement', 'Yes'] as [string, string]] : [])]);
  const partial = partialMonthNotice({ statement_month: f.statement_month ? s(f.statement_month) : null, period_starts_on: f.period_starts_on ? s(f.period_starts_on) : null,
    period_ends_on: f.period_ends_on ? s(f.period_ends_on) : null, partial_month: typeof f.partial_month === 'boolean' ? f.partial_month : null });
  if (partial) blocks.push({ t: 'p', text: `**${partial}**` });
  // REQ-649 (5612): the management fee was waived on this statement (the Admin's note stays inside)
  if (f.fee_waived) blocks.push({ t: 'p', text: '**The management fee is waived on this statement. The next statement takes it again.**' });
  // r48 O (3081): next month projected against this month, by how much and why (the season)
  const fc = f.forecast as Row | null | undefined;
  if (fc && typeof fc.text === 'string' && fc.text) blocks.push({ t: 'p', text: fc.text });
  for (const v of (f.vehicles ?? []) as Row[]) {
    blocks.push({ t: 'h2', text: `${s(v.vehicle)}${v.plate ? `, ${s(v.plate)}` : ''}` });
    const lines = (v.lines ?? []) as Row[];
    const rentals = lines.filter((l) => l.line_type === 'rental' || l.line_type === 'turo_trip');
    // Abbas Dec 12: owners do not see the kickbacks and staff commissions taken before Owner Revenue (expenses stay)
    if (rentals.length) blocks.push({ t: 'table', head: ['Rental', 'Dates', 'Rental Charge', 'Booking expenses', 'Owner Revenue'],
      rows: rentals.map((l) => [s(l.booking_number) || label(l.line_type), `${day(l.starts_on)} to ${day(l.ends_on)}`, dollars(n(l.rental_charge_cents) + n(l.mileage_overage_cents)),
        dollars(-n(l.owner_expense_cents)), dollars(l.owner_revenue_cents)]) });
    // 0156: every documented deduction on a booking, with its reason (an expense line, a Revenue Share for the booking)
    const itemized = rentals.filter((l) => n(l.owner_expense_cents) > 0 || (l.booking_share_bps !== null && l.booking_share_bps !== undefined));
    if (itemized.length) blocks.push({ t: 'table', head: ['Booking', 'Deductions on the booking'], rows: itemized.map((l) => [s(l.booking_number), s(l.description).split('; ').slice(1).join('; ')]) });
    const others = lines.filter((l) => !['rental', 'turo_trip'].includes(String(l.line_type)));
    if (others.length) blocks.push({ t: 'table', head: ['Item', 'Detail', 'Amount'], rows: others.map((l) => [label(l.line_type), s(l.description) || s(l.booking_number), dollars(l.line_type === 'invoice_owing' ? -n(l.fee_cents) : n(l.amount_cents) || n(l.fee_cents) + n(l.late_fee_cents))]) });
    blocks.push({ t: 'table', head: ['Vehicle totals', ''], kv: true, rows: [
      // 0196: a car paid a flat monthly payment
      ...(n(v.flat_payment_cents) > 0 ? [['Flat monthly payment', dollars(v.flat_payment_cents)] as [string, string]] : []),
      ['Owner Revenue', dollars(v.owner_revenue_cents)], ['Revenue Share kept by CarmaCars', dollars(-n(v.revenue_share_cents))], ['Net earnings', dollars(v.net_earnings_cents)],
      // one plain line, shown only when something was taken (Abbas Dec 12: "I don't understand what the deductions thing is")
      ...(takenOff(v) ? [['Taken off your payout: invoices, fees and costs we paid for your car', dollars(-takenOff(v))] as [string, string]] : []),
      ['Vehicle payable', dollars(v.payable_cents)]] });
  }
  const ol = (f.owner_lines ?? []) as Row[];
  if (ol.length) { blocks.push({ t: 'h2', text: 'Owner lines' }); blocks.push({ t: 'table', head: ['Item', 'Detail', 'Amount'], rows: ol.map((l) => [label(l.line_type), s(l.description) || s(l.booking_number), dollars(l.amount_cents)]) }); }
  blocks.push({ t: 'h2', text: n(t.payout_cents) > 0 ? 'Payout' : 'Balance' });
  blocks.push({ t: 'table', head: ['Totals', ''], kv: true, rows: [
    ['Vehicles payable', dollars(t.vehicles_payable_cents)],
    ...([['Arrears moved between vehicles', t.arrears_moved_cents], ['Referral Kickbacks earned', t.kickbacks_earned_cents], ['HST on payout', t.hst_on_payout_cents],
      ['Balance brought forward', t.balance_brought_forward_cents]] as [string, unknown][]).filter(([, v]) => n(v) !== 0).map(([k, v]) => [k, dollars(v)] as [string, string]),
    ...(n(t.invoices_owing_cents) > 0 ? [['Still owed on invoices, taken from the next statement', dollars(-n(t.invoices_owing_cents))] as [string, string]] : []),
    [n(t.payout_cents) > 0 ? '**Payout**' : '**Balance owing**', `**${dollars(n(t.payout_cents) > 0 ? t.payout_cents : -n(t.balance_carried_forward_cents))}**`],
    ...(paid ? [['Paid', `${day(paid.paid_at)}, ${label(paid.method)}, reference ${s(paid.reference)}`] as [string, string]] : [])] });
  // 1702: revenue counts when earned; the part not paid yet, with the bookings behind it
  const nc = (f.not_collected ?? null) as Row | null;
  if (nc && n(nc.total_cents) > 0) {
    blocks.push({ t: 'p', text: `**${s(nc.line)}**. Revenue counts when it is earned; we collect these bookings and nothing more is asked of you.` });
    blocks.push({ t: 'table', head: ['Booking', 'Why', 'Not yet collected'], rows: ((nc.bookings ?? []) as Row[]).map((b) => [s(b.booking_number), s(b.reason_label), dollars(b.cents)]) });
  }
  blocks.push({ t: 'p', text: 'Fees are billed separately, on your monthly invoices. Questions: reply to the statement email or use Statements in your owner portal.' });
  return blocks;
}

function renterStatement(f: F): Block[] {
  const r = (f.renter ?? {}) as Row;
  const lines = (f.lines ?? []) as Row[];
  const blocks = header(f, [['Renter', s(r.legal_name)]], [['Statement', s(f.statement_number)], ['Kind', label(f.kind)], ['Issued', day(f.issued_at)], ['Booking', s(f.booking_number)], ['Vehicle', s(f.vehicle)],
    ['Rental', `${day(f.handed_over_at ?? f.pickup_at)} to ${day(f.checked_in_at ?? f.return_at)}`], ...partyLines(f.parties as BookingParties | undefined)]);
  blocks.push({ t: 'h2', text: 'Charges' });
  blocks.push({ t: 'table', head: ['Charge', 'Amount', 'HST'], rows: lines.length ? lines.map((l) => [s(l.label), dollars(l.amount_cents), dollars(l.hst_cents)]) : [['No charges', dollars(0), dollars(0)]] });
  blocks.push({ t: 'table', head: ['Settlement', ''], kv: true, rows: [
    ['Charges', dollars(f.charges_cents)], ['HST', dollars(f.hst_cents)], ['**Total**', `**${dollars(n(f.charges_cents) + n(f.hst_cents))}**`],
    ['Paid from the Deposit', dollars(f.deposit_applied_cents)], ['Held back from the Deposit', dollars(f.held_back_cents)], ['Deposit returned', dollars(f.deposit_returned_cents)],
    ['Charged to your card', dollars(f.charged_to_card_cents)], ...(f.paid_at ? [['Paid', day(f.paid_at)] as [string, string]] : f.interest_starts_on ? [['Interest from', day(f.interest_starts_on)] as [string, string]] : [])] });
  blocks.push({ t: 'p', text: 'Questions about a charge: reply to the email that brought this statement, or message us from your booking page.' });
  return blocks;
}

function receipt(f: F): Block[] {
  const lines = (f.lines ?? []) as Row[];
  const payer = (f.payer ?? {}) as Row;
  const blocks = header(f, [['Paid by', s(payer.legal_name)]], [['Receipt', s(f.receipt_number)], ['Date', day(f.paid_at)],
    ...(f.booking_number ? [['Booking', s(f.booking_number)] as [string, string]] : []), ...(f.invoice_number ? [['Invoice', s(f.invoice_number)] as [string, string]] : []),
    ...(f.vehicle ? [['Vehicle', s(f.vehicle)] as [string, string]] : []), ...partyLines(f.parties as BookingParties | undefined), ['For', label(f.purpose)],
    // r33 (0750): why it was charged (the reason chosen from the list, with its note)
    ...(f.reason ? [['Reason', s(f.reason)] as [string, string]] : []),
    ['Paid with', f.card_brand ? `${label(f.card_brand)} ending ${s(f.card_last4)}` : label(f.method)]]);
  if (lines.length) blocks.push({ t: 'table', head: ['Item', 'Amount', 'HST'], rows: lines.map((l) => [s(l.label), dollars(l.amount_cents), dollars(l.hst_cents)]) });
  blocks.push({ t: 'table', head: ['Amount paid', ''], kv: true, rows: [['**Total paid**', `**${dollars(f.amount_cents)}**`]] });
  blocks.push({ t: 'p', text: 'Thank you. Keep this receipt for your records.' });
  return blocks;
}

// r35 UX (1108): issued as Blind Spot Car Rental with every fee by name and how to pay (invoice-blocks.ts)
function insurerInvoice(f: F): Block[] {
  return insurerInvoiceBlocks(f);
}

// An invoice to a partner (migration 0547): from the company's legal name alone, to the partner, the claim
// it is for, every line (a fixed amount or a percentage of the partner's total) with its HST, the totals, what was paid,
// and how to pay (cheque payable to the company, e-Transfer).
export function partnerInvoiceBlocks(f: Row): Block[] {
  const c = (f.company ?? {}) as Row; const pt = (f.partner ?? {}) as Row;
  const lines = (f.lines ?? []) as Row[]; const pays = ((f.payments ?? []) as Row[]).filter((p) => !p.voided_at);
  const blocks: Block[] = [
    { t: 'title', text: `Invoice ${s(f.invoice_number) || '(draft)'}` },
    { t: 'table', head: ['From', ''], kv: true, rows: [['Company', s(c.payee)], ...(c.address ? [['Address', s(c.address)] as [string, string]] : []),
      ...(c.hst_number ? [['HST number', s(c.hst_number)] as [string, string]] : []), ...(c.email || c.phone ? [['Contact', [s(c.email), s(c.phone)].filter(Boolean).join(', ')] as [string, string]] : [])] },
    // REQ-978 (6461): an invoice to anyone names its own To (to_name, to_address) and shows a claim only when it has one
    f.general ? { t: 'table', head: ['Bill to', ''], kv: true, rows: [['Name', s(f.to_name)], ...(s(f.to_address) ? [['Address', s(f.to_address)] as [string, string]] : [])] }
      : { t: 'table', head: ['To', ''], kv: true, rows: [['Partner', s(pt.business_name)], ...(pt.contact_name ? [['Attention', s(pt.contact_name)] as [string, string]] : []), ...(s(pt.address) ? [['Address', s(pt.address)] as [string, string]] : [])] },
    { t: 'table', head: ['Reference', ''], kv: true, rows: [['Invoice', s(f.invoice_number) || 'Draft'], ['Date', day(f.issued_on) || day(f.created_at)], ...(f.due_on ? [['Due', day(f.due_on)] as [string, string]] : []),
      ...(f.general ? (f.company_claim_number ? [['Claim', s(f.company_claim_number)] as [string, string]] : []) : [['Claim number', s(f.claim_number) || 'Not given'] as [string, string]]), ...(f.insurer_name ? [['Insurer', s(f.insurer_name)] as [string, string]] : []), ...(f.vehicle ? [['Vehicle', s(f.vehicle)] as [string, string]] : []),
      ...(f.renter_name ? [['Customer', s(f.renter_name)] as [string, string]] : []), ...(f.booking_number ? [['Booking', s(f.booking_number)] as [string, string]] : []),
      ...(f.state === 'void' ? [['Status', 'Void']] as Array<[string, string]> : [])] },
    { t: 'table', head: ['Description', 'Qty', 'Amount', 'HST'], rows: lines.map((l) => [
      s(l.description) + (l.percent_bps != null && l.base_cents != null ? ` (${pct(l.percent_bps)} of ${dollars(l.base_cents)})` : ''),
      l.percent_bps != null ? '1' : String(n(l.quantity)), dollars(l.amount_cents), l.hst ? dollars(l.hst_cents) : 'No HST']) },
    { t: 'table', head: ['Totals', ''], kv: true, rows: [['Before HST', dollars(f.subtotal_cents)], ['HST (13%)', dollars(f.hst_cents)], ['**Total**', `**${dollars(f.total_cents)}**`],
      ...pays.map((p) => [`Received by ${label(p.method)} on ${day(p.received_on)}`, dollars(-n(p.amount_cents))] as [string, string]),
      ['**Balance due**', `**${dollars(f.state === 'void' ? 0 : Math.max(0, n(f.balance_cents)))}**`]] }
  ];
  if (f.notes) blocks.push({ t: 'p', text: s(f.notes) });
  // r35 UX (1108): direct deposit and e-Transfer from Program settings, each left out when empty
  blocks.push(...payBlocks(f.pay as Pay | undefined, s(f.invoice_number)));
  blocks.push({ t: 'p', text: `A cheque is payable to ${s(c.payee)}${c.etransfer ? `; an e-Transfer may also go to ${s(c.etransfer)}` : ''}. Please quote invoice ${s(f.invoice_number)}.` });
  return blocks;
}

export async function renderPartnerInvoice(f: Row, logo: Uint8Array | null = null): Promise<Uint8Array> {
  const created = new Date(String(f.issued_on ? `${s(f.issued_on)}T12:00:00Z` : f.created_at));
  const title = `Invoice ${s(f.invoice_number) || 'draft'}`;
  return agreementPdf(partnerInvoiceBlocks(f), { title, createdAt: Number.isNaN(created.getTime()) ? new Date(0) : created, brand: true, logo, valuesRight: true,
    footer: `${s((f.company as Row | undefined)?.payee)}. ${title}.` });
}

// An owner invoice (migration 0067): every line with its quantity, unit amount and HST, the totals, what was paid, a void.
function ownerInvoice(f: F): Block[] {
  const o = (f.owner ?? {}) as Row;
  const lines = (f.lines ?? []) as Row[];
  const pays = (f.payments ?? []) as Row[];
  const blocks = header(f, [['Owner', s(o.legal_name)], ...(s(o.address) ? [['Address', s(o.address)] as [string, string]] : []), ...(o.hst_number ? [['HST number', s(o.hst_number)] as [string, string]] : [])],
    [['Invoice', s(f.invoice_number)], ['For', s(f.subject) || s(f.kind_label)], ['Date', day(f.issued_at)], ...(f.due_on ? [['Due', day(f.due_on)] as [string, string]] : []),
     ['Vehicle', `${s(f.vehicle)}${f.plate ? `, ${s(f.plate)}` : ''}`], ...(f.period_month ? [['Period', month(f.period_month)] as [string, string]] : []),
     ['Status', f.status === 'void' ? `Void: ${s(f.void_reason)}` : label(f.status)], ...(f.replaces ? [['Replaces', s(f.replaces)] as [string, string]] : []),
     ...(f.credit_for ? [['Credit for invoice', s(f.credit_for)] as [string, string]] : []), ['Payee', s(f.payee)]]);
  blocks.push({ t: 'table', head: ['Description', 'Qty', 'Unit', 'Amount', 'HST'],
    rows: lines.map((l) => [s(l.description) + (l.note ? ` (${s(l.note)})` : ''), String(n(l.quantity)), dollars(l.unit_amount_cents), dollars(l.amount_cents), l.hst ? dollars(l.hst_cents) : 'No HST']) });
  blocks.push({ t: 'table', head: ['Totals', ''], kv: true, rows: [['Before HST', dollars(f.fees_cents)], ['HST', dollars(f.hst_cents)],
    ...(n(f.late_fee_cents) ? [['Late Fee', dollars(f.late_fee_cents)] as [string, string]] : []), ['**Total**', `**${dollars(f.total_cents)}**`],
    ...pays.map((p) => [`Paid by ${s(p.method)} on ${day(p.on)}`, dollars(-n(p.amount_cents))] as [string, string]),
    ...(n(f.deducted_cents) ? [['Deducted from payout', dollars(-n(f.deducted_cents))] as [string, string]] : []),
    ['**Balance**', `**${dollars(f.status === 'void' ? 0 : Math.max(0, n(f.balance_cents)))}**`]] });
  if (f.notes) blocks.push({ t: 'p', text: s(f.notes) });
  blocks.push(...payBlocks(f.pay as Pay | undefined, s(f.invoice_number)));
  blocks.push({ t: 'p', text: `Amounts in Canadian dollars. Pay from the invoice page in your owner portal by card, pre-authorized debit or e-Transfer. Questions: ${f.company.email}.` });
  return blocks;
}

// The written notice of a change to an owner's terms for one car (migration 0135): lower amounts, higher Fees by notice,
// or a higher Revenue Share for the owner to sign.
function termsNotice(f: F): Block[] {
  const o = (f.owner ?? {}) as Row;
  const lines = (f.lines ?? []) as Row[];
  const blocks = header(f, [['Owner', s(o.legal_name)], ...(s(o.address) ? [['Address', s(o.address)] as [string, string]] : [])],
    [['Date of notice', day(f.notice_on)], ['Effective', day(f.effective_from)], ['Vehicle', `${s(f.vehicle)}${f.plate ? `, ${s(f.plate)}` : ''}, VIN ${s(f.vin)}`],
     ...(f.schedule_number ? [['Vehicle Schedule', s(f.schedule_number)] as [string, string]] : []),
     ...(f.status === 'cancelled' ? [['Status', `Cancelled${f.cancelled_reason ? `: ${s(f.cancelled_reason)}` : ''}`] as [string, string]] : [])]);
  blocks.push({ t: 'table', head: ['Term', 'Before', 'From the effective date'], rows: lines.length ? lines.map((l) => [s(l.label), s(l.before), s(l.after)]) : [['No amount changes', '', '']] });
  for (const p of (f.paragraphs ?? []) as string[]) blocks.push({ t: 'p', text: p });
  if (f.reason) blocks.push({ t: 'p', text: `Reason: ${s(f.reason)}` });
  blocks.push({ t: 'p', text: s(f.signature) });
  if (f.owner_signed) blocks.push({ t: 'p', text: s(f.owner_signed) });
  blocks.push({ t: 'p', text: `HST is extra on the Fees. Questions: ${f.company.email}.` });
  return blocks;
}

const clock = (v: unknown) => (v ? new Date(String(v)).toLocaleTimeString('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: false }) : '');

// A staff member's pay statement (0165, monthly since 6503): the hours worked in the pay period, the amounts, the commissions paid with
// them and how it was paid. Vacation pay and statutory deductions are not computed here (docs/changes/2026-10-25-field-pay-class-rules-mode.md).
function payStatement(f: F): Block[] {
  const p = (f.person ?? {}) as Row;
  const blocks = header(f, [['Staff member', s(p.name)], ...(s(p.address) ? [['Address', s(p.address)] as [string, string]] : [])],
    [['Statement', s(f.statement_number)], ['Pay period', `${day(f.period_start)} to ${day(f.period_end)}`], ['Status', f.status === 'paid' ? `Paid ${day(f.paid_on)}` : 'Approved, payment to follow'],
     ...(f.status === 'paid' ? [['How it was paid', `${s(f.method) === 'e_transfer' ? 'e-Transfer' : s(f.method) === 'bank_transfer' ? 'Bank transfer' : label(f.method)}${f.reference ? `, reference ${s(f.reference)}` : ''}`] as [string, string]] : [])]);
  const reg = n(f.minutes_regular);
  const ot = n(f.minutes_overtime);
  // 1503: a salaried office staff member's stub (monthly x 12 / 26), bonuses and deductions, and the line's currency
  const cur = s(f.currency) === 'USD' ? 'USD' : 'CAD';
  const money = (x: unknown) => `${cur === 'USD' ? 'US' : ''}${dollars(x)}`;
  const salaried = n(f.salary_cents) > 0 || f.monthly_salary_cents !== null && f.monthly_salary_cents !== undefined;
  const rows: string[][] = [];
  // 1503 two-week stubs keep their x 12 / 26 wording; monthly stubs (6503) show the month's salary
  const twoWeeks = s(f.period_start) !== '' && s(f.period_end) !== '' && (Date.parse(s(f.period_end)) - Date.parse(s(f.period_start))) / 86400000 === 13;
  if (salaried) rows.push([twoWeeks ? `Salary for the two weeks: ${money(f.monthly_salary_cents)} a month x 12 / 26${n(f.salary_days) && n(f.salary_days) < 14 ? `, ${n(f.salary_days)} of 14 days` : ''}`
    : `Salary: ${money(f.monthly_salary_cents)} a month${n(f.salary_cents) < n(f.monthly_salary_cents) ? `, ${n(f.salary_days)} days worked` : ''}`, money(f.salary_cents)]);
  if (n(f.wage_cents) > 0 || (!salaried && n(f.minutes_total) > 0)) rows.push([`Hours: ${hoursText(reg)} at ${money(f.rate_cents)} an hour`, money(f.wage_cents)]);
  if (ot > 0) rows.push([`Overtime: ${hoursText(ot)} at ${pct(f.overtime_bps)} of the hourly rate`, money(f.overtime_cents)]);
  if (n(f.commission_cents) !== 0) rows.push(['Commissions and referral fees (listed below)', money(f.commission_cents)]);
  for (const x of ((f.reimbursements ?? []) as Row[])) rows.push([`Reimbursement: ${s(x.description)}`, money(x.amount_cents)]);
  if (n(f.vacation_cents) > 0) rows.push([`Vacation pay, ${pct(f.vacation_pay_bps)}`, money(f.vacation_cents)]);
  for (const a of ((f.adjustments ?? []) as Row[])) rows.push([`${n(a.amount_cents) < 0 ? 'Deduction' : 'Bonus'}: ${s(a.reason)}`, money(a.amount_cents)]);
  rows.push([`**Total paid${cur === 'USD' ? ' (US dollars)' : ''}**`, `**${money(f.gross_cents)}**`]);
  blocks.push({ t: 'table', head: ['This pay', 'Amount'], rows });
  const shifts = (f.shifts ?? []) as Row[];
  blocks.push({ t: 'h2', text: `Hours worked: ${hoursText(f.minutes_total)}${salaried ? ' (clocked, for the record)' : ''}` });
  blocks.push({ t: 'table', head: ['Day', 'From', 'To', 'Hours', 'Note'], rows: shifts.length ? shifts.map((x) => [day(x.day), clock(x.from), clock(x.to), hoursText(x.minutes), s(x.note)]) : [['No hours in this period', '', '', '', '']] });
  const cs = (f.commissions ?? []) as Row[];
  if (cs.length) {
    blocks.push({ t: 'h2', text: 'Commissions and referral fees' });
    blocks.push({ t: 'table', head: ['Booking', 'Month', 'Kind', 'Amount'], rows: cs.map((c) => [s(c.booking), month(c.month), c.kind === 'commission' ? 'Commission' : label(c.kind), dollars(c.amount_cents)]) });
  }
  blocks.push({ t: 'p', text: 'Amounts are before any deduction: this statement does not show income tax, CPP or EI, which are not worked out here. Questions: ' + f.company.email + '.' });
  return blocks;
}

function investorStatement(f: F): Block[] {
  const inv = (f.investor ?? {}) as Row;
  const blocks = header(f, [['Investor', s(inv.legal_name)], ...(inv.address ? [['Address', s(inv.address)] as [string, string]] : [])],
    [['Statement', s(f.statement_number)], ['Return Month', month(f.return_month)], ['Investment Agreement', s(f.agreement_number)]]);
  blocks.push({ t: 'table', head: ['This month', ''], kv: true, rows: [
    ['Invested Amount at the start of the month', dollars(f.opening_invested_cents)], ['Yearly rate', pct(f.yearly_bps)], ['Days earning', `${n(f.days_earning)} of ${n(f.days_in_month)}`],
    ['**Return**', `**${dollars(f.return_cents)}**`], ...(n(f.withheld_tax_cents) ? [['Tax withheld', dollars(-n(f.withheld_tax_cents))] as [string, string]] : []),
    ['Treatment', f.disposition === 'reinvest' ? 'Reinvested' : 'Paid to your bank account'], ['Payment date', day(f.payment_date)], ['Status', label(f.status)],
    ['Invested Amount at the end of the month', dollars(f.closing_invested_cents)]] });
  blocks.push({ t: 'p', text: 'This statement is issued under your Investment Agreement. Questions: reply to the statement email.' });
  return blocks;
}

function investorYear(f: F): Block[] {
  const inv = (f.investor ?? {}) as Row;
  const t = (f.totals ?? {}) as Row;
  const blocks = header(f, [['Investor', s(inv.legal_name)], ...(inv.address ? [['Address', s(inv.address)] as [string, string]] : [])], [['Year', s(f.year)], ['Status', f.final ? 'Complete year' : 'Year to date']]);
  blocks.push({ t: 'h2', text: 'Months' });
  const ms = (f.months ?? []) as Row[];
  blocks.push({ t: 'table', head: ['Month', 'Invested at start', 'Return', 'Treatment', 'Status'],
    rows: ms.length ? ms.map((m) => [month(m.return_month), dollars(m.opening_invested_cents), dollars(m.return_cents), m.disposition === 'reinvest' ? 'Reinvested' : 'Paid', label(m.status)]) : [['No returns this year', '', '', '', '']] });
  blocks.push({ t: 'table', head: ['Year totals', ''], kv: true, rows: [['**Returns**', `**${dollars(t.return_cents)}**`], ['Reinvested', dollars(t.reinvested_cents)], ['Paid out', dollars(t.paid_cents)], ['Tax withheld', dollars(t.withheld_tax_cents)]] });
  const xs = (f.investments ?? []) as Row[];
  if (xs.length) { blocks.push({ t: 'h2', text: 'Investments' }); blocks.push({ t: 'table', head: ['Date', 'Principal', 'Invested Amount', 'Yearly rate', 'Status'], rows: xs.map((x) => [day(x.investment_date), dollars(x.principal_cents), dollars(x.invested_amount_cents), pct(x.yearly_bps), label(x.status)]) }); }
  blocks.push({ t: 'p', text: 'A summary for your records; tax slips, where required, are sent separately.' });
  return blocks;
}

// ---------------------------------------------------------------- CarmaCars' own monthly statements (migration 0037)
type SectionRow = { label: string; cents?: number; count?: number; unit?: string; bps?: number; text?: string; account?: string; strong?: boolean };
const sectionValue = (r: SectionRow) => r.text ?? (r.cents !== undefined ? dollars(r.cents) : r.bps !== undefined ? pct(r.bps) : r.count !== undefined ? `${n(r.count).toLocaleString('en-CA')}${r.unit ? ` ${r.unit}` : ''}` : '');
const bold = (v: string, on?: boolean) => (on ? `**${v}**` : v);
const nice = (k: string) => { const t = k.replace(/_cents$/, '').replace(/_bps$/, '').replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
function companyHead(f: F, extra: Array<[string, string]> = []): Block[] {
  const c = f.company;
  return [
    { t: 'title', text: f.title },
    { t: 'table', head: ['Statement', ''], kv: true, rows: [
      ['Month', month(f.statement_month)], ['Status', !f.draft ? 'Final' : `Draft, version ${s(f.version)}`],
      ['Built', day(f.built_at)], ...(f.finalized_at ? [['Finalized', day(f.finalized_at)] as [string, string]] : []),
      ['Checks', f.ties_ok ? 'Every check ties' : `Not every check ties${f.tie_problems ? `: ${s(f.tie_problems)}` : ''}`], ...extra,
      ['Company', companyParty(c.legal_name, c.brand)], ...(c.hst_number ? [['HST number', c.hst_number] as [string, string]] : [])] }
  ];
}
const MONEY_COLS = ['rental_revenue_cents', 'mileage_cents', 'kickbacks_cents', 'owner_revenue_cents', 'revenue_share_cents', 'owner_share_out_cents',
  'discounts_cents', 'company_fees_cents', 'turo_gross_cents', 'turo_revenue_share_cents', 'turo_extras_cents', 'insurance_fees_cents', 'tracker_fees_cents',
  'install_fees_cents', 'other_owner_fees_cents', 'late_fees_cents', 'owner_fees_hst_cents', 'owner_fees_collected_cents', 'owner_fees_outstanding_cents',
  'insurer_billed_cents', 'refunds_cents', 'chargebacks_cents', 'pass_through_in_cents', 'pass_through_out_cents', 'claim_surplus_cents', 'hst_collected_cents',
  'processing_fees_cents', 'expenses_cents', 'owner_payout_cents', 'owner_deductions_cents', 'kickbacks_earned_cents', 'cash_collected_cents', 'company_net_cents'];
function companyStatement(f: F): Block[] {
  const t = (f.total ?? {}) as Row;
  const blocks = companyHead(f);
  blocks.push({ t: 'h2', text: 'The month at a glance' });
  blocks.push({ t: 'table', head: ['Measure', 'Amount'], kv: true, rows: [
    ['Rental revenue', dollars(t.rental_revenue_cents)], ['Revenue Share kept', dollars(n(t.revenue_share_cents) + n(t.turo_revenue_share_cents))],
    ['Renter fees kept', dollars(t.company_fees_cents)], ['Owner fees billed', dollars(n(t.insurance_fees_cents) + n(t.tracker_fees_cents) + n(t.install_fees_cents) + n(t.other_owner_fees_cents))],
    ['Utilization', pct(t.utilization_bps)], ['Rentals ended', s(n(t.rentals_ended))],
    ['**Contribution before costs not in the platform**', `**${dollars(t.company_net_cents)}**`]] });
  for (const sec of (f.sections ?? []) as Array<{ key: string; title: string; note?: string | null; rows: SectionRow[] }>) {
    blocks.push({ t: 'h2', text: sec.title });
    const withAccount = sec.rows.some((r) => r.account);
    blocks.push(sec.rows.length
      ? (withAccount
        ? { t: 'table', head: ['Line', 'Account', 'Amount'], rows: sec.rows.map((r) => [bold(r.label, r.strong), r.account ?? '', bold(sectionValue(r), r.strong)]) }
        : { t: 'table', head: ['Line', 'Value'], kv: true, rows: sec.rows.map((r) => [bold(r.label, r.strong), bold(sectionValue(r), r.strong)]) })
      : { t: 'p', text: 'Nothing this month.' });
    if (sec.note) blocks.push({ t: 'p', text: sec.note });
  }
  blocks.push({ t: 'p', text: 'Earned basis: rentals count in the month they end and owner fees in the month they cover; cash lines count by the day the money moved. The statement by owner and by vehicle are separate PDFs.' });
  return blocks;
}
function companyOwners(f: F): Block[] {
  const os = (f.owners ?? []) as Row[];
  const blocks = companyHead(f, [['Owners', s(os.length)]]);
  blocks.push({ t: 'h2', text: 'All owners' });
  blocks.push({ t: 'table', head: ['Owner', 'Owner Revenue', 'Revenue Share', 'Owner fees', 'Payout', 'Contribution'],
    rows: os.length ? [...os.map((o) => [s(o.owner_name), dollars(o.owner_revenue_cents), dollars(o.revenue_share_cents),
      dollars(n(o.insurance_fees_cents) + n(o.tracker_fees_cents) + n(o.install_fees_cents) + n(o.other_owner_fees_cents)), dollars(o.owner_payout_cents), dollars(o.company_net_cents)]),
      ['**Total**', `**${dollars(os.reduce((a, o) => a + n(o.owner_revenue_cents), 0))}**`, `**${dollars(os.reduce((a, o) => a + n(o.revenue_share_cents), 0))}**`,
       `**${dollars(os.reduce((a, o) => a + n(o.insurance_fees_cents) + n(o.tracker_fees_cents) + n(o.install_fees_cents) + n(o.other_owner_fees_cents), 0))}**`,
       `**${dollars(os.reduce((a, o) => a + n(o.owner_payout_cents), 0))}**`, `**${dollars(os.reduce((a, o) => a + n(o.company_net_cents), 0))}**`]]
      : [['No owner this month', '', '', '', '', '']] });
  for (const o of os) {
    blocks.push({ t: 'h2', text: s(o.owner_name) });
    const rows = MONEY_COLS.filter((k) => n(o[k]) !== 0).map((k) => [nice(k), dollars(o[k])] as [string, string]);
    blocks.push({ t: 'table', head: ['Line', 'Amount'], kv: true, rows: rows.length ? rows : [['Nothing this month', dollars(0)]] });
  }
  return blocks;
}
function companyVehicles(f: F): Block[] {
  const vs = (f.vehicles ?? []) as Row[];
  const blocks = companyHead(f, [['Vehicles', s(vs.length)]]);
  for (const v of vs) {
    blocks.push({ t: 'h2', text: `${s(v.vehicle_name)}${v.plate ? `, ${s(v.plate)}` : ''}` });
    blocks.push({ t: 'table', head: ['Fleet', 'Value'], kv: true, rows: [
      ['Owner', s(v.owner_name)], ['Mode', label(v.management_mode)], ['Days in the program', s(n(v.days_in_program))], ['Days available', s(n(v.days_available))],
      ['Days rented', s(n(v.days_rented))], ['Utilization', pct(v.utilization_bps)], ['Rentals ended', s(n(v.rentals_ended))],
      ['Average daily rate', dollars(v.avg_daily_rate_cents)], ['Revenue per available day', dollars(v.revpad_cents)]] });
    const rows = MONEY_COLS.filter((k) => n(v[k]) !== 0).map((k) => [k === 'company_net_cents' ? '**Contribution from this vehicle**' : nice(k), k === 'company_net_cents' ? `**${dollars(v[k])}**` : dollars(v[k])] as [string, string]);
    blocks.push({ t: 'table', head: ['Money', 'Amount'], kv: true, rows: rows.length ? rows : [['Nothing this month', dollars(0)]] });
  }
  if (!vs.length) blocks.push({ t: 'p', text: 'No vehicle this month.' });
  return blocks;
}

// REQ-973 (6570): every fee of a statement, per car and per booking, with the payments behind each booking (same read as the screens)
function ownerFeeBreakdown(f: F): Block[] {
  const b = (f.breakdown ?? { cars: [], totals: { bookings: 0, buckets: {} } }) as FeeBreakdown;
  const o = (f.owner ?? {}) as Row;
  const used = bucketsUsed(b);
  const blocks = header(f, [['Owner', s(o.legal_name)]], [['Statement', s(f.statement_number)], ['Month', month(f.statement_month)], ['Status', label(f.status)]]);
  blocks.push({ t: 'p', text: FEES.pdfLead });
  if (!b.cars.length) blocks.push({ t: 'p', text: FEES.none });
  for (const c of b.cars) {
    blocks.push({ t: 'h2', text: `${c.vehicle_name}${c.plate ? `, ${c.plate}` : ''}` });
    blocks.push({ t: 'table', head: ['Booking', 'Dates', FEES.fees, FEES.total, FEES.paid, FEES.ownerShare],
      rows: c.bookings.map((r) => [r.booking_number, `${day(r.pickup_at)} to ${day(r.return_at)}`, r.fees.map((x) => `${x.label} ${dollars(x.amount_cents)}`).join('; '),
        dollars(r.total_cents), dollars(r.paid_cents + r.deposit_applied_cents), r.has_split ? dollars(r.on_statement_cents ?? r.owner_payout_cents) : FEES.noSplit]) });
    const pays = c.bookings.flatMap((r) => r.payments.map((p) => [r.booking_number, day(p.at), p.kind === 'refund' ? FEES.refund : label(p.method), s(p.reference), dollars(p.amount_cents)]));
    if (pays.length) blocks.push({ t: 'table', head: ['Booking', 'Date', FEES.payments, 'Reference', 'Amount'], rows: pays });
    const pct = [...new Set(c.bookings.map((r) => r.company_share_bps).filter((x) => x !== null))];
    blocks.push({ t: 'table', head: [FEES.carTotals, ''], kv: true, rows: [
      ...used.filter(([k]) => (c.totals.buckets?.[k] ?? 0) !== 0).map(([k, l]) => [l, dollars(c.totals.buckets[k])] as [string, string]),
      ...moneyLines(c.totals, { split: c.bookings.some((r) => r.has_split), pct: pct.length === 1 ? pctOf(pct[0]) : '' }).map(([l, v]) => [l, dollars(v)] as [string, string])] });
  }
  if (b.cars.length > 1) blocks.push({ t: 'table', head: [FEES.allTotals, ''], kv: true, rows: [
    ...used.filter(([k]) => (b.totals.buckets?.[k] ?? 0) !== 0).map(([k, l]) => [l, dollars(b.totals.buckets[k])] as [string, string]),
    ...moneyLines(b.totals).map(([l, v]) => [l, dollars(v)] as [string, string])] });
  return blocks;
}

export function documentBlocks(kind: DocKind, f: F): Block[] {
  switch (kind) {
    case 'owner_statement': return ownerStatement(f);
    case 'renter_statement': return renterStatement(f);
    case 'receipt': return receipt(f);
    case 'insurer_invoice': return insurerInvoice(f);
    case 'investor_statement': return investorStatement(f);
    case 'investor_year': return investorYear(f);
    case 'company_statement': return companyStatement(f);
    case 'company_owners': return companyOwners(f);
    case 'company_vehicles': return companyVehicles(f);
    case 'owner_invoice': return ownerInvoice(f);
    case 'terms_notice': return termsNotice(f);
    case 'pay_statement': return payStatement(f);
    case 'owner_fee_breakdown': return ownerFeeBreakdown(f);
  }
}

export async function renderDocument(kind: DocKind, facts: Record<string, unknown>, logo: Uint8Array | null = null): Promise<Uint8Array> {
  const f = facts as F;
  const stamp = String(f.issued_at ?? f.paid_at ?? f.sent_at ?? f.created_at ?? f.statement_month ?? f.return_month ?? `${s(f.year)}-12-31`);
  const created = new Date(/^\d{4}-\d{2}-\d{2}$/.test(stamp) ? `${stamp}T12:00:00Z` : stamp);
  // r35 UX (1108): an insurer invoice is Blind Spot Car Rental's: its name as the wordmark and the author, no CarmaCars logo
  const insurer = kind === 'insurer_invoice';
  return agreementPdf(documentBlocks(kind, f), {
    title: f.title, createdAt: Number.isNaN(created.getTime()) ? new Date(0) : created, brand: true, logo: insurer ? null : logo, valuesRight: true,
    ...(insurer ? { wordmark: f.company.brand, author: f.company.brand } : {}),
    footer: insurer ? invoiceFooter(f) : `${f.company.brand}. ${f.title}.${f.final && !f.draft ? '' : f.draft ? ' Draft: this statement can still change until it is finalized.' : ' Preview: this record can still change.'}`
  });
}
