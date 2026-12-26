// Shapes of the owner portal reads (migration 0029). Money is integer cents from the database.
import { money, pct } from '../../lib/format.ts';
export interface ChecklistItem { code: string; label: string; status: 'done' | 'open' | 'not_applicable'; waits_on: string | null; next_action: string | null }
export interface OwnerVehicle {
  vehicle_id: string; name: string; plate: string | null; status: string; management_mode: string; onboarding_status: string | null;
  enrollment_date: string | null; exit_date: string | null; insurance_fee_cents: number | null; tracker_fee_cents: number | null;
  revenue_share_bps: number | null; listing_status: string | null; listing_path: string | null; estimate_cents: number | null;
  government_forms: string[] | null; next: { item: string; waits_on: string; action: string | null } | null; checklist: ChecklistItem[] | null;
}
export interface OwnerInvoiceRow {
  id: string; invoice_number: string; vehicle_id: string; vehicle_name: string; kind: 'upfront' | 'monthly' | 'adjustment' | 'tracker_install' | 'custom' | 'credit_note' | 'combined'; period_month: string | null;
  billing_date: string; retry_on: string | null; status: string; fees_cents: number; hst_cents: number; late_fee_cents: number; total_cents: number;
  balance_cents: number; paid_at: string | null; payment_method: string; pending: boolean; payable: boolean; partly_paid?: boolean;
  /** Taken from the revenue statement, not debited (0204). */
  from_statement?: boolean;
  /** The automatic pre-authorized debit of this invoice (migration 0037). */
  debit?: InvoiceDebit | null;
  /** Owner invoices made or corrected by hand (migration 0067). */
  title?: string | null; due_on?: string | null; kind_label?: string; void_reason?: string | null;
}
export interface InvoiceDebit {
  debit_on: string | null; paused: boolean; paused_reason: string | null; blocked: string | null; attempts: number;
  attempt: { attempt_no: number; status: 'scheduled' | 'submitting' | 'processing' | 'succeeded' | 'failed' | 'skipped' | 'canceled'; debit_on: string; amount_cents: number;
    bank_last4: string | null; failure_message: string | null; skip_reason: string | null; submitted_at: string | null; settled_at: string | null } | null;
}
/** The PAD agreement's values from Program settings (app.owner_debit_terms, 0037 and 0051). */
export interface DebitTerms {
  debit_day: number; retry_day: number; notice_days: number; max_attempts: number; retry_gap_days: number; late_fee_cents: number; late_fee: string;
  debit_day_text: string; retry_day_text: string; payout_day_text: string; interval_description: string;
  /** The one Late Fee rule (Enrollment Agreement 4.4), the same sentence in every owner text. */
  late_fee_rule: string;
  /** What a returned debit the owner started from an invoice page does (no Late Fee). */
  own_debit_rule: string;
  /** The payee: the company's legal name ("18122211 Canada Inc.", 0122), address, phone and the billing email (the legal review, 0053). */
  payee: { name: string; address: string; phone: string; email: string };
  /** The recurring pre-authorized debit agreement, one string per paragraph, for a personal and a business account (0053). */
  agreement?: { personal: string[]; business: string[] };
}
export interface AutoDebit {
  enabled: boolean; mandate: boolean; bank: string | null; bank_last4: string | null; pending_setup: boolean; paused: boolean; paused_reason: string | null;
  next_debit_on: string | null; next_debit_cents: number; next_debit_invoices: string[]; processing_cents: number; next_notice_on: string; next_cycle_on: string;
  notice_days: number; terms: DebitTerms;
  /** REQ-1152 (7675): Airwallex refused bank debit on our account and this owner has none set up: no set-up form, the reason instead. */
  setup_refused?: boolean;
}
export interface OwnerInvoice extends OwnerInvoiceRow {
  owner_id: string; plate: string | null; days_billed: number | null; days_in_month: number | null; paid_cents: number; deducted_cents: number; issued_at: string | null;
  owner_name: string; owner_email: string | null; company_hst_number: string | null;
  lines: Array<{ kind: string; description: string | null; amount_cents: number; hst_cents: number; quantity?: number; unit_amount_cents?: number; hst?: boolean; note?: string | null }>;
  notes?: string | null; replaced_by?: string | null; replaces?: string | null; credit_for?: string | null; voided_at?: string | null;
  payments: Array<{ id: string; method: string; status: string; amount_cents: number; card_brand: string | null; card_last4: string | null; decline: string | null; created_at: string; processed_at: string | null; reference: string | null }>;
  saved_methods: Array<{ kind: string; brand_or_bank: string | null; last4: string | null; is_default: boolean }>;
  /** Payments recorded by hand (migration 0044) and, when paid, "Paid by e-Transfer on <date>". */
  manual?: Array<{ id: string; payment_id: string | null; method: string; method_label: string; amount_cents: number; received_on: string; reference: string | null; voided_at: string | null }>;
  paid_by?: string | null;
  partly_paid?: boolean;
  /** REQ-1023 (6540): the issued combined invoice this invoice is a line of; on a combined invoice (kind combined) the lines are invoices */
  combined_into?: string | null;
  /** REQ-1023 (6541): a combined invoice this owner made and can split again */
  can_split?: boolean;
}
/** A line of a combined invoice (kind combined): one of the owner's invoices. */
export interface CombinedLine { invoice_number: string; what: string; vehicle_name: string | null; status: string; total_cents: number; balance_cents: number }
export interface OwnerProfile {
  id: string; owner_type: 'individual' | 'corporation'; legal_name: string; first_name: string; corporation_name: string | null; corporation_number: string | null;
  email: string | null; phone: string | null; hst_number: string | null; address_line1: string | null; address_line2: string | null; city: string | null;
  province: string | null; postal_code: string | null; country: string | null; signing_officer_name: string | null; signing_officer_title: string | null;
  balance_carried_forward_cents: number; missing: string[];
  /** 7455 (REQ-1262): a shareholder owner is never asked to sign or fill in anything on the home */ is_shareholder?: boolean;
}
export interface OwnerHome {
  owner: OwnerProfile;
  vehicles: OwnerVehicle[];
  invoices: OwnerInvoiceRow[];
  /** REQ-1023 (6541): how many open invoices the owner can combine into one now */
  combinable?: number;
  /** 6613: take open invoices off the payout (deduct) or pay them first (pay_first) */
  payout_choice?: PayoutChoice;
  /** 6740: each step the owner still has to do before a payout can be sent */
  payout_waiting_on?: PayoutStep[];
  statements: Array<{ id: string; statement_number: string; statement_month: string; payout_date: string; status: string; payout_cents: number; merged_into?: string | null }>;
  payouts: Array<{ id: string; kind: string; amount_cents: number; method: string; scheduled_for: string; status: string; merged_into?: string | null }>;
  /** 0046: program (an owner in the program), partner (a partner rental company), company (CarmaCars' own fleet). */
  kind?: 'program' | 'partner' | 'company';
  partner?: { id: string; business_name: string; partner_number: string; commission_effective_bps: number; agreement_status: 'not_sent' | 'sent' | 'signed' | string;
    agreement_signed_at: string | null; agreement_method: string | null; agreement_document_id: string | null; insurance_expiry: string | null;
    /** 7455: purchase: we buy each rental at an agreed cost, so there is no commission, statement or payout */ payout_basis?: 'renter_price' | 'partner_rate' | 'purchase' } | null;
  signing: { needed: boolean; enrollment: string | null; title_holding: string | null; unsigned_schedules: number; signed_schedules: number };
  payment_methods: Array<{ id: string; kind: string; status: string; brand_or_bank: string | null; last4: string | null; is_default: boolean; authorized_at: string | null }>;
  payout_accounts: Array<{ id: string; method: string; account_last4: string | null; institution_no: string | null; e_transfer_email: string | null; is_current: boolean; verified_at: string | null; submitted_at: string }>;
  exits: Array<{ id: string; vehicle_id: string; status: string; exit_date: string; notice_ends_on: string; retransfer_fees_paid_by: string }>;
  next_payout_date: string; next_billing_date: string;
  trackers_available: boolean; tracker_pending: string[];
  auto_debit: AutoDebit;
  /** 0710: the fleet supplier route: his cars are leased to CarmaCars at their tier; no fees, invoices or debits. */
  fleet_supplier?: boolean;
  /** 0710: his lease (also for a supplier Admin put on the fleet lease): the cars, tier, monthly lease, next payment date. */
  fleet_lease?: FleetLeaseView | null;
}
export interface FleetLeaseView {
  terms: { regular_cents: number; troubled_cents: number; effective_from: string; awaiting_signature: boolean } | null;
  cars: Array<{ vehicle_id: string; name: string; plate: string | null; tier: 'regular' | 'troubled' | null; monthly_cents: number | null; delivered_on: string | null;
    next_payment_on: string | null; status: 'waiting_approval' | 'on_lease'; registered_to?: 'corporation' | 'officer' | 'seller'; forms?: string[] }>;
  next_payment_on: string | null; route: string | null;
}
/** What the owner may see of a booking (0156): full; booked (the dates and status, no amount: shown on the statement once
 *  approved); unavailable (a booking with no owner revenue: only that the car is unavailable, no number). */
export type OwnerView = 'full' | 'booked' | 'unavailable';
export interface OwnerExpense { category: 'cleaning' | 'repair' | 'fuel' | 'platform_fee' | 'other'; amount_cents: number; reason: string; receipt: boolean }
export interface OwnerBooking {
  booking_id: string; booking_number: string | null; booking_type: string; status: string; vehicle_id: string; vehicle_name: string;
  pickup_at: string; return_at: string;
  /** null while the owner may not see the amount (owner_view booked or unavailable) */
  rental_charge_cents: number | null; renter_name: string | null; renter_mobile: string | null;
  owner_view?: OwnerView;
  /** the booking's documented owner deductions (0156), itemized once the owner sees the booking */
  owner_expenses?: OwnerExpense[]; booking_share_bps?: number | null;
  /** r50 (3810): stored values, the same at every view: the rental's days, and what the owner's approved statements
   *  carried for it so far (a long rental is paid over several statements) */
  rental_days?: number; on_statement_cents?: number; on_statement_days?: number; on_statement_partial?: boolean;
  /** r50 (3810): confirmed, its pickup time passed and no handover recorded: the car counts as out */
  presumed_out?: boolean;
}
export interface StatementLine {
  id: string; line_type: string; description?: string; booking_number?: string; invoice_number?: string; from_vehicle_name?: string;
  starts_on?: string; ends_on?: string; rental_charge_cents?: number; mileage_overage_cents?: number; refunds_cents?: number; chargebacks_cents?: number;
  kickback_cents?: number; staff_commission_cents?: number; owner_revenue_cents?: number; revenue_share_cents?: number; turo_gross_cents?: number; turo_fees_cents?: number;
  fee_cents?: number; late_fee_cents?: number; amount_cents: number;
  /** 0156: the booking's documented expenses taken off before Owner Revenue, and its own Revenue Share */
  owner_expense_cents?: number; booking_share_bps?: number | null;
  /** 0196: the flat monthly payment period of the line (a flat_payment line, or a rental CarmaCars keeps) */
  flat_arrangement_id?: string | null;
}
export interface OwnerStatement {
  statement: { id: string; statement_number: string; statement_month: string; payout_date: string; status: string; is_final: boolean;
    owner_revenue_cents: number; revenue_share_cents: number; net_earnings_cents: number; deductions_cents: number; vehicles_payable_cents: number;
    arrears_moved_cents: number; kickbacks_earned_cents: number; hst_on_payout_cents: number; balance_brought_forward_cents: number; invoices_owing_cents?: number;
    payout_cents: number; balance_carried_forward_cents: number; period_starts_on?: string | null; period_ends_on?: string | null };
  vehicles: Array<{ vehicle_id: string; name: string; plate: string | null; management_mode: string; totals: Record<string, number>; lines: StatementLine[] }>;
  owner_lines: StatementLine[];
  payout: { amount_cents: number; status: string; method: string; paid_at: string | null; reference: string | null; scheduled_for: string } | null;
  /** 1702: the part of the rentals not paid yet (revenue counts when earned), with the bookings behind it */
  not_collected?: NotCollected;
  /** r44 (2783): the period shorter than a full one, and the period itself */
  fee_waived?: { at: string } | null;
  partial_month?: boolean; period_starts_on?: string | null; period_ends_on?: string | null;
  /** r48 O (3081): next month projected against the statement's month (features/owner/forecast.ts) */
  forecast?: import('./forecast').StatementForecast | null;
}
export interface NotCollected {
  total_cents: number; line: string | null; by_vehicle: Record<string, number>;
  bookings: Array<{ booking_id: string; booking_number: string; vehicle_id: string; cents: number; reason: 'insurer' | 'past_trip' | 'balance'; reason_label: string }>;
}
export interface OwnerDoc { id: string; kind: string; title: string | null; vehicle_id: string | null; created_at: string }
export interface OwnerForm { id: string; form_code: string; title: string | null; vehicle_id: string; vehicle_name: string; mode: string; status: string; missing: string[]; data_sheet: Array<{ label: string; value: string | null; section?: string }>; has_pdf: boolean; generated_at: string; official?: boolean; signed_document_id?: string | null }

export const INVOICE_STATUS: Record<string, { label: string; badge: string }> = {
  issued: { label: 'Due', badge: 'badge--outline' },
  processing: { label: 'Processing', badge: 'badge--grey' },
  retry_processing: { label: 'Retrying', badge: 'badge--grey' },
  paid: { label: 'Paid', badge: '' },
  failed: { label: 'Payment failed', badge: 'badge--red' },
  in_arrears: { label: 'In arrears', badge: 'badge--red' },
  partially_deducted: { label: 'Part deducted from payout', badge: 'badge--outline' },
  deducted: { label: 'Deducted from payout', badge: '' },
  void: { label: 'Void', badge: '' },
  draft: { label: 'Draft', badge: '' }
};
/** The debit of an invoice in a few words, or null when there is nothing to say. */
export function debitLine(d: InvoiceDebit | null | undefined, day: (iso: string | null) => string, money: (c: number) => string): string | null {
  const a = d?.attempt;
  if (!a) return null;
  switch (a.status) {
    case 'scheduled': return `${money(a.amount_cents)} will be debited on ${day(a.debit_on)}${a.bank_last4 ? ` from the account ending ${a.bank_last4}` : ''}${a.attempt_no > 1 ? ' (retry)' : ''}`;
    case 'submitting': case 'processing': return `Debit of ${money(a.amount_cents)} sent on ${day(a.submitted_at ?? a.debit_on)}; it takes up to 5 business days to clear`;
    case 'succeeded': return `Paid by pre-authorized debit on ${day(a.settled_at ?? a.debit_on)}`;
    case 'failed': return `The debit of ${day(a.debit_on)} was returned${a.failure_message ? `: ${a.failure_message}` : ''}`;
    case 'skipped': return d?.paused ? 'Automatic debit paused' : null;
    default: return null;
  }
}
/** An invoice taken from the revenue statement (0204), in words. */
const FROM_STATEMENT: Record<string, { label: string; badge: string }> = {
  issued: { label: 'Taken from your next statement', badge: 'badge--outline' },
  partially_deducted: { label: 'Part paid from statement', badge: 'badge--outline' },
  deducted: { label: 'Paid from statement', badge: '' }
};
export const invoiceStatus = (i: Pick<OwnerInvoiceRow, 'status' | 'pending'> & { partly_paid?: boolean; from_statement?: boolean; total_cents?: number; balance_cents?: number }) => (i.pending && i.status !== 'paid' ? { label: 'Payment processing', badge: 'badge--grey' }
  : i.from_statement && FROM_STATEMENT[i.status] ? FROM_STATEMENT[i.status]!
  : i.status === 'issued' && (i.partly_paid || (i.balance_cents !== undefined && i.total_cents !== undefined && i.balance_cents > 0 && i.balance_cents < i.total_cents)) ? { label: 'Partly paid', badge: 'badge--outline' } : INVOICE_STATUS[i.status] ?? { label: i.status, badge: '' });

export const invoiceTitle = (i: { kind: string; period_month: string | null; title?: string | null }, month: (iso: string | null) => string) =>
  i.title ? i.title : i.kind === 'upfront' ? 'First and last month\'s insurance' : i.kind === 'tracker_install' ? 'Tracker install' : i.kind === 'adjustment' ? 'Adjustment'
    : i.kind === 'custom' ? 'Invoice' : i.kind === 'credit_note' ? 'Credit note' : `Fees for ${month(i.period_month)}`;
export const TRACKER_LATER = 'A Tracker Install Fee applies when trackers become available. We bill it then, on its own invoice.';
export const ONBOARDING_STATUS: Record<string, string> = {
  intake: 'Application with our team', declined: 'Declined', withdrawn: 'Withdrawn', terms_set: 'Terms ready to sign',
  documents_sent: 'Agreements to sign', documents_signed: 'Agreements signed', upfront_paid: 'Upfront invoice paid',
  registry_booked: 'Registry visit booked', registered: 'Registered', tracker_installed: 'Tracker installed',
  on_fleet_policy: 'On the fleet policy', enrolled: 'Enrolled'
};
export const MODE_LABEL: Record<string, string> = { managed: 'Managed', self_managed: 'Self-Managed', turo_only: 'Turo-Only' };
/** The line under a car's name: plate, mode and what the car costs. A car with no monthly insurance and no Revenue Share (a partner's) shows neither, not "$0". */
export function carMeta(v: Pick<OwnerVehicle, 'plate' | 'management_mode' | 'insurance_fee_cents' | 'tracker_fee_cents' | 'revenue_share_bps'>, trackers: boolean): string {
  const none = !v.insurance_fee_cents && !v.revenue_share_bps && !(trackers && v.tracker_fee_cents);
  return [v.plate, MODE_LABEL[v.management_mode] ?? v.management_mode,
    none || v.insurance_fee_cents === null ? null : `${money(v.insurance_fee_cents)} insurance${trackers ? `, ${money(v.tracker_fee_cents)} tracker` : ''} a month`,
    none || v.revenue_share_bps === null || v.management_mode === 'self_managed' ? null : `${pct(v.revenue_share_bps)} Revenue Share`].filter(Boolean).join(' · ');
}
export const METHOD_LABEL: Record<string, string> = {
  lease_existing_corporation: 'Lease, existing corporation', lease_new_owner_corporation: 'Lease, new Owner Corporation',
  co_registrant: 'Co-Registrant', transfer: 'Transfer', none: 'None (Turo-Only)'
};
export const PAY_METHOD_LABEL: Record<string, string> = { card: 'Card', pre_authorized_debit: 'Pre-authorized debit', e_transfer: 'e-Transfer', cheque: 'Cheque', bank_transfer: 'Bank transfer', cash: 'Cash', other: 'Other' };

/** The owner's month to date (0151): the statement the month would give today, provisional; or the approved one, final. */
export interface OwnerMonthToDate {
  month: string; final: boolean; provisional?: boolean; as_of?: string; unavailable?: boolean;
  statement_id?: string; statement_number?: string; payout_cents?: number; payout_date?: string;
  totals?: { owner_revenue_cents: number; revenue_share_cents: number; net_earnings_cents: number; deductions_cents: number; kickbacks_earned_cents: number;
    hst_on_payout_cents: number; balance_brought_forward_cents: number; payout_cents: number; balance_carried_forward_cents: number } | null;
  vehicles?: Array<{ vehicle_id: string; name: string; plate: string | null; owner_revenue_cents: number; revenue_share_cents: number; fees_cents: number; net_earnings_cents: number;
    lines: Array<{ line_type: string; description: string; booking_number?: string; starts_on?: string; ends_on?: string; amount_cents?: number; owner_revenue_cents?: number }> }>;
  in_progress: Array<{ booking_number: string | null; vehicle_name: string; status: string; pickup_at: string; return_at: string; days: number }>;
  /** 0156: rentals finished this month that are on the statement but not shown yet */
  held_back?: number;
}

/** 6613 (app.owner_payout_choice_json): the owner's choice for open invoices against the payout */
export interface PayoutChoice { choice: 'deduct' | 'pay_first'; chosen_at: string | null; chosen_by_owner: boolean; open_count: number; open_cents: number; open_invoices: string[];
  waiting: Array<{ statement_number: string; payout_cents: number }> }

/** 6740 (app.owner_payout_waiting_on): one step before a payout can be sent: profile, a document to sign, bank, invoice option */
export interface PayoutStep { code: 'profile' | 'agreement' | 'bank' | 'invoice_choice'; label: string; href: string }
