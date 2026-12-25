// Per-car monthly earnings (REQ-974, the co-owner doc 2 edit 18; migration 7530). Pure: the Admin and Finance page, the owner page, the CSV
// and the PDF routes and the unit tests share it. The database gives the lines (app.car_money_lines): money in, money out and memos,
// each naming its booking, invoice, expense, repair, claim or ticket. This file names the lines, adds them up and writes the files.
import type { Block } from '../agreement/model';
import { FEE_BUCKETS } from '../app-words/owner-money';

export type Kind = 'in' | 'out' | 'memo';
export interface Line {
  kind: Kind; line: string; on_date: string; cents: number; booking_id: string | null; booking_number: string | null;
  source: 'booking' | 'owner_invoice' | 'owner_deduction' | 'partner_invoice' | 'claim' | 'company_claim' | 'expense' | 'repair' | 'toll'; source_id: string | null; ref: string | null; note: string | null;
}
export interface CarRef { vehicle_id: string; name: string; plate: string | null }
export interface CarMonth {
  month: string; month_end: string; added_on: string;
  car: CarRef & { fleet_number: string | null; supply_type: string | null; owner_id: string | null; owner_name: string | null };
  lines: Line[]; since: Array<{ kind: Kind; line: string; cents: number }>;
  bookings: Array<{ booking_id: string; booking_number: string; status: string; pickup_at: string; return_at: string; in_progress: boolean; insurer: boolean }>;
  cars: CarRef[];
}
export interface AllCarsRow {
  vehicle_id: string; name: string; plate: string | null; fleet_number: string | null; supply_type: string | null; owner_name: string | null; status: string;
  bookings: number; in_cents: number; owner_share_cents: number; other_costs_cents: number; out_cents: number; kept_cents: number; management_fee_cents: number;
}
export interface AllCars { month: string; month_end: string; cars: AllCarsRow[] }

/** Every line, in the order the page, the CSV and the PDF show them. The fee groups and their words are REQ-973's (6570 app.fee_bucket,
 *  app-words FEE_BUCKETS): one list for both views. */
export const LINES: Array<[string, Kind, string]> = [
  ...FEE_BUCKETS.map(([k, l]) => [k, 'in', l] as [string, Kind, string]), ['insurance_replacement', 'in', 'Insurance replacement income'], ['refunded', 'in', 'Refunded to the renter'],
  ['owner_fees', 'in', 'Billed to the owner'], ['owner_charges', 'in', "Taken from the owner's payouts"], ['partner_kickbacks', 'in', 'Partner kickbacks received'], ['claim_recovered', 'in', 'Claim money recovered'],
  ['owner_share', 'out', "Owner's share"], ['referral_kickback', 'out', 'Referral kickbacks'], ['partner_cost', 'out', 'Paid to the partner'],
  ['expenses', 'out', 'Expenses and receipts'], ['repairs', 'out', 'Repairs'], ['claim_costs', 'out', 'Claim costs'], ['claim_paid_out', 'out', 'Claim money paid out'],
  ['tolls_paid', 'out', 'Tolls and fines paid'],
  ['not_ended', 'memo', 'Rentals not ended yet, counted when they end'], ['management_fee', 'memo', 'Management fee (part of what CarmaCars kept)'], ['hst', 'memo', 'HST charged'], ['paid', 'memo', 'Paid by the renter'],
  ['deposit_applied', 'memo', 'Paid from the deposit'], ['owing', 'memo', 'Still owed by the renter']
];
const ORDER = new Map(LINES.map(([k], i) => [k, i]));
export const lineLabel = (k: string) => LINES.find(([x]) => x === k)?.[2] ?? k.replace(/_/g, ' ');
export const SOURCE_LABEL: Record<Line['source'], string> = {
  booking: 'Booking', owner_invoice: 'Owner invoice', owner_deduction: 'Owner charge', partner_invoice: 'Partner invoice', claim: 'Claim', company_claim: 'Our claim', expense: 'Expense', repair: 'Repair', toll: 'Toll or ticket'
};

export interface Summary { rows: Array<{ kind: Kind; line: string; label: string; cents: number }>; in_cents: number; out_cents: number; kept_cents: number }
/** The lines added up by line, in page order; kept = money in less money out (memos never add). */
export function summarize(lines: Array<{ kind: Kind; line: string; cents: number }>): Summary {
  const m = new Map<string, { kind: Kind; line: string; cents: number }>();
  for (const l of lines) {
    const k = `${l.kind}:${l.line}`;
    const x = m.get(k) ?? { kind: l.kind, line: l.line, cents: 0 };
    x.cents += Number(l.cents) || 0;
    m.set(k, x);
  }
  const rows = [...m.values()].filter((r) => r.cents !== 0)
    .sort((a, b) => (ORDER.get(a.line) ?? 999) - (ORDER.get(b.line) ?? 999) || a.line.localeCompare(b.line)).map((r) => ({ ...r, label: lineLabel(r.line) }));
  const sum = (k: Kind) => rows.filter((r) => r.kind === k).reduce((s, r) => s + r.cents, 0);
  return { rows, in_cents: sum('in'), out_cents: sum('out'), kept_cents: sum('in') - sum('out') };
}

/** The month of ?month= (YYYY-MM), or this month in Toronto. */
export function monthOf(v: string | undefined, today: string): string {
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : today.slice(0, 7);
}
export const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
export const monthName = (m: string) => new Date(`${m.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-CA', { timeZone: 'UTC', year: 'numeric', month: 'long' });

// a text that a spreadsheet would run as a formula starts with a quote (amounts like -12.50 stay numbers)
const cell = (v: unknown) => { const r = String(v ?? ''); const s = /^[=+@\t]|^-(?![\d.])/.test(r) ? `'${r}` : r; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** a timestamp's date in Toronto (the date a booking is counted by) */
export const torontoDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Toronto' });
const money = (c: unknown) => (Number(c ?? 0) / 100).toFixed(2);
const csv = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

/** One car's month: every line with what it ties to, then the totals for the month and since the car was added. */
export function carCsv(x: CarMonth): string {
  const rows: unknown[][] = [['Section', 'Date', 'Line', 'Amount', 'Booking', 'Tied to', 'Reference', 'Note']];
  for (const l of [...x.lines].sort((a, b) => (ORDER.get(a.line) ?? 999) - (ORDER.get(b.line) ?? 999) || a.on_date.localeCompare(b.on_date))) {
    rows.push([l.kind === 'in' ? 'Money in' : l.kind === 'out' ? 'Money out' : 'Memo', l.on_date, lineLabel(l.line), money(l.cents), l.booking_number ?? '', SOURCE_LABEL[l.source] ?? l.source, l.ref ?? '', l.note ?? '']);
  }
  const m = summarize(x.lines), s = summarize(x.since);
  for (const [k, v] of [['Month', m], [`Since ${x.added_on}`, s]] as const) {
    for (const r of v.rows) rows.push([`Total, ${k}`, '', r.label, money(r.cents), '', '', '', r.kind === 'memo' ? 'memo, not added' : '']);
    rows.push([`Total, ${k}`, '', 'What CarmaCars kept', money(v.kept_cents), '', '', '', 'money in less money out']);
  }
  return csv(rows);
}

/** Every car for the month, sorted by what CarmaCars kept. */
export function allCarsCsv(x: AllCars): string {
  const rows: unknown[][] = [['Car', 'Plate', 'Fleet number', 'Owner', 'Bookings', 'Money in', "Owner's share", 'Other costs', 'What CarmaCars kept', 'Management fee']];
  for (const c of x.cars) rows.push([c.name, c.plate ?? '', c.fleet_number ?? '', c.owner_name ?? (c.supply_type === 'company' ? 'Company fleet' : ''), c.bookings,
    money(c.in_cents), money(c.owner_share_cents), money(c.other_costs_cents), money(c.kept_cents), money(c.management_fee_cents)]);
  const t = totals(x.cars);
  rows.push(['All cars', '', '', '', t.bookings, money(t.in_cents), money(t.owner_share_cents), money(t.other_costs_cents), money(t.kept_cents), money(t.management_fee_cents)]);
  return csv(rows);
}
export function totals(cars: AllCarsRow[]) {
  const s = (k: keyof AllCarsRow) => cars.reduce((a, c) => a + (Number(c[k]) || 0), 0);
  return { bookings: s('bookings'), in_cents: s('in_cents'), owner_share_cents: s('owner_share_cents'), other_costs_cents: s('other_costs_cents'), kept_cents: s('kept_cents'), management_fee_cents: s('management_fee_cents') };
}

const $ = (c: unknown) => { const v = Number(c ?? 0) / 100; return `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
/** The one line under the title; the files carry the whole rule. */
export const RULE_SHORT = 'Before HST. A booking counts in the month it ends.';
export const RULE = 'A booking counts in the month it ends (its return date); one not ended yet is marked. Amounts are before HST. Each line names the booking, invoice, expense, repair, claim or ticket it comes from.';

/** The PDF of one car's month (rendered with the agreement renderer). */
export function carBlocks(x: CarMonth): Block[] {
  const m = summarize(x.lines), s = summarize(x.since);
  const keys = [...new Set([...m.rows, ...s.rows].map((r) => `${r.kind}:${r.line}`))]
    .sort((a, b) => (ORDER.get(a.split(':')[1]!) ?? 999) - (ORDER.get(b.split(':')[1]!) ?? 999));
  const val = (v: Summary, k: string) => $(v.rows.find((r) => `${r.kind}:${r.line}` === k)?.cents ?? 0);
  const blocks: Block[] = [
    { t: 'title', text: `Earnings: ${x.car.name}${x.car.plate ? ` (${x.car.plate})` : ''}, ${monthName(x.month)}` },
    { t: 'p', text: `${x.car.owner_name ? `Owner: ${x.car.owner_name}. ` : ''}${RULE}` },
    { t: 'table', head: ['Line', monthName(x.month), `Since ${x.added_on}`], rows: [
      ...keys.filter((k) => !k.startsWith('memo:')).map((k) => [`${k.startsWith('in:') ? 'In' : 'Out'}: ${lineLabel(k.split(':')[1]!)}`, val(m, k), val(s, k)]),
      ['Money in', $(m.in_cents), $(s.in_cents)], ['Money out', $(m.out_cents), $(s.out_cents)], ['What CarmaCars kept', $(m.kept_cents), $(s.kept_cents)],
      ...keys.filter((k) => k.startsWith('memo:')).map((k) => [`Memo: ${lineLabel(k.split(':')[1]!)}`, val(m, k), val(s, k)])] },
    { t: 'h2', text: 'Every line this month' },
    { t: 'table', head: ['Date', 'Line', 'Amount', 'Tied to'], rows: [...x.lines].sort((a, b) => a.on_date.localeCompare(b.on_date))
      .map((l) => [l.on_date, `${l.kind === 'memo' ? 'Memo: ' : l.kind === 'out' ? 'Out: ' : 'In: '}${lineLabel(l.line)}`, $(l.cents),
        [l.booking_number ? `Booking ${l.booking_number}` : '', l.source !== 'booking' ? `${SOURCE_LABEL[l.source]} ${l.ref ?? ''}`.trim() : ''].filter(Boolean).join(', ')]) }
  ];
  return blocks;
}

/** The PDF of every car for the month. */
export function allCarsBlocks(x: AllCars): Block[] {
  const t = totals(x.cars);
  return [
    { t: 'title', text: `Earnings by car, ${monthName(x.month)}` },
    { t: 'p', text: RULE },
    { t: 'table', head: ['Car', 'Bookings', 'Money in', "Owner's share", 'Other costs', 'Kept'], rows: [
      ...x.cars.map((c) => [`${c.name}${c.plate ? ` (${c.plate})` : ''}`, String(c.bookings), $(c.in_cents), $(c.owner_share_cents), $(c.other_costs_cents), $(c.kept_cents)]),
      ['All cars', String(t.bookings), $(t.in_cents), $(t.owner_share_cents), $(t.other_costs_cents), $(t.kept_cents)]] }
  ];
}

// ---------------------------------------------------------------- the owner's view (public.owner_portal_car_earnings)
export interface OwnerBookingRow {
  booking_id: string; booking_number: string; pickup_at: string; return_at: string; in_progress: boolean; groups: Record<string, number>;
  owner_revenue_cents?: number; management_fee_cents?: number; owner_payout_cents?: number; statement_number?: string;
  /** a shareholder owner only (REQ-973) */ charged_cents?: number; hst_cents?: number; paid_cents?: number; owing_cents?: number;
}
export interface OwnerTotals { bookings: number; owner_revenue_cents: number; management_fee_cents: number; owner_payout_cents: number; charged_cents?: number | null }
export interface OwnerCar {
  vehicle_id: string; name: string; plate: string | null; added_on: string; bookings: OwnerBookingRow[]; month: OwnerTotals; since: OwnerTotals;
  invoices: Array<{ invoice_number: string; billing_date: string; kind: string; title: string | null; fees_cents: number; status: string }>;
}
export interface OwnerEarnings { month: string; month_end: string; shareholder: boolean; owner_name: string; cars: OwnerCar[] }
export const OWNER_RULE = 'A booking counts in the month it ends. Your statement runs to the 7th of the next month, so a statement can show a booking in a different month.';

export function ownerCsv(x: OwnerEarnings): string {
  const groups = [...new Set(x.cars.flatMap((c) => c.bookings.flatMap((b) => Object.keys(b.groups ?? {}))))].sort((a, b) => (ORDER.get(a) ?? 999) - (ORDER.get(b) ?? 999));
  const head = ['Car', 'Plate', 'Booking', 'Pickup', 'Return', 'Status', ...groups.map(lineLabel), ...(x.shareholder ? ['Charged before HST', 'HST', 'Paid', 'Still owed'] : []),
    'Your revenue', 'Management fee', 'Your share', 'Statement'];
  const rows: unknown[][] = [head];
  for (const c of x.cars) {
    for (const b of c.bookings) rows.push([c.name, c.plate ?? '', b.booking_number, torontoDay(b.pickup_at), torontoDay(b.return_at), b.in_progress ? 'Not ended yet' : 'Ended',
      ...groups.map((g) => money(b.groups?.[g] ?? 0)), ...(x.shareholder ? [money(b.charged_cents), money(b.hst_cents), money(b.paid_cents), money(b.owing_cents)] : []),
      money(b.owner_revenue_cents), money(b.management_fee_cents), money(b.owner_payout_cents), b.statement_number ?? '']);
    rows.push([c.name, c.plate ?? '', `Month total (${c.month.bookings} bookings)`, '', '', '', ...groups.map(() => ''), ...(x.shareholder ? [money(c.month.charged_cents), '', '', ''] : []),
      money(c.month.owner_revenue_cents), money(c.month.management_fee_cents), money(c.month.owner_payout_cents), '']);
    rows.push([c.name, c.plate ?? '', `Since ${c.added_on} (${c.since.bookings} bookings)`, '', '', '', ...groups.map(() => ''), ...(x.shareholder ? [money(c.since.charged_cents), '', '', ''] : []),
      money(c.since.owner_revenue_cents), money(c.since.management_fee_cents), money(c.since.owner_payout_cents), '']);
    for (const i of c.invoices) rows.push([c.name, c.plate ?? '', `Invoice ${i.invoice_number} billed to you: ${money(i.fees_cents)}`, i.billing_date, '', i.status, ...groups.map(() => ''),
      ...(x.shareholder ? ['', '', '', ''] : []), '', '', '', i.title ?? i.kind.replace(/_/g, ' ')]);
  }
  return csv(rows);
}

export function ownerBlocks(x: OwnerEarnings): Block[] {
  const blocks: Block[] = [{ t: 'title', text: `Your earnings by car, ${monthName(x.month)}` }, { t: 'p', text: `${x.owner_name}. ${OWNER_RULE} Amounts are before HST.` }];
  for (const c of x.cars) {
    blocks.push({ t: 'h2', text: `${c.name}${c.plate ? ` (${c.plate})` : ''}` });
    blocks.push({ t: 'table', head: ['', monthName(x.month), `Since ${c.added_on}`], rows: [
      ['Bookings', String(c.month.bookings), String(c.since.bookings)],
      ...(x.shareholder ? [['Charged to renters', $(c.month.charged_cents), $(c.since.charged_cents)]] : []),
      ['Your revenue', $(c.month.owner_revenue_cents), $(c.since.owner_revenue_cents)], ['Management fee', $(c.month.management_fee_cents), $(c.since.management_fee_cents)],
      ['Your share', $(c.month.owner_payout_cents), $(c.since.owner_payout_cents)]] });
    if (c.bookings.length) blocks.push({ t: 'table', head: ['Booking', 'Dates', ...(x.shareholder ? ['Charged'] : []), 'Your revenue', 'Fee', 'Your share'],
      rows: c.bookings.map((b) => [b.booking_number, `${torontoDay(b.pickup_at)} to ${torontoDay(b.return_at)}${b.in_progress ? ' (not ended yet)' : ''}`,
        ...(x.shareholder ? [$(b.charged_cents)] : []), $(b.owner_revenue_cents), $(b.management_fee_cents), $(b.owner_payout_cents)]) });
    if (c.invoices.length) blocks.push({ t: 'table', head: ['Invoice', 'Date', 'For', 'Amount'], rows: c.invoices.map((i) => [i.invoice_number, i.billing_date, i.title ?? i.kind.replace(/_/g, ' '), $(i.fees_cents)]) });
  }
  return blocks;
}
