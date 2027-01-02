// REQ-844 slice 1: what the renter's booking pages show, as the mobile API answers it (routes-renter.ts). The server builds
// each view from the same reads and the same word rules as the site's page (src/server/mobile/renter-views.ts), so the app
// draws the site's words without a second copy of a rule. Type imports only: the app reads this file as it is.

import type { InstantPath } from '../booking/book-now.ts';

export interface Line { label: string; amount_cents: number }
export interface Price { lines: Line[]; hst_cents: number; total_cents: number; total_label: string; insurer_cents: number; deposit_cents: number | null }
export interface Action { key: string; label: string; href: string; primary?: boolean }
export interface NextActionView {
  kicker: string; headline: string; detail: string | null; urgent: boolean;
  /** shown first (the red one and at most two others), then the rest behind More: in_view says how many are shown */ actions: Action[]; in_view: number;
  deadline: { label: string; at: string; late: boolean; soon: boolean } | null;
}
export interface StageView { key: string; label: string; state: 'done' | 'now' | 'later'; hint: string | null; href: string | null; yours: boolean }
export interface TodoView { key: string; label: string; state: string; tone: 'todo' | 'wait' | 'bad' | 'ok'; reason: string | null; href: string | null; cta: string | null }
export interface TrackView { summary: string; stages: StageView[]; todos: TodoView[]; details: DetailsView | null }
/** "Complete your details" (0195): the agreement's blanks as the database lists them, and what the renter gave us before. */
export interface DetailsView { missing: Array<{ key: string; label: string; field: string; required?: boolean }>; known: Record<string, string> }
export interface Tile { key: string; label: string; value: string; sub: string; href: string | null }
export interface StatusView { label: string; tone: 'red' | 'dark' | 'muted'; blurb: string }
export interface ClockView { label: string; until: string; before: string; after: string; initial: string }
export interface Hero { number: string; car: string; subtitle: string; photo: { url: string; alt: string } | null; status: StatusView; clock: ClockView | null; tiles: Tile[] }
export interface QuickTile { key: string; title: string; note: string; href: string; tone: 'neutral' | 'brand' | 'warn' }
export interface MoneyPart { key: string; label: string; amount: string; state: 'paid' | 'owing' | 'held' | 'refunded' | 'info'; note: string | null; href: string | null; cta: string | null }
export interface DocRow { key: string; title: string; meta: string; href: string; badge: string }

/** REQ-1107 (6715): How you pay on Sign and pay (app.renter_pay_choice_state); the words are in features/money/pay-choice.ts. */
export type PayMethod = 'credit' | 'debit' | 'e_transfer';
export interface PayChoiceState {
  choice: PayMethod; chosen: boolean; may_choose: boolean; why: string | null; card_on: boolean; credit_only: boolean;
  debit_fee_cents: number; debit_fee_hst_cents: number; debit_fee_bps: number; debit_fee_fixed_cents: number;
  deposit_cents: number; deposit_debit_cents: number; deposit_etransfer_cents: number;
  /** REQ-1424 (7796): card coverage only: what moving to the Protection Plan adds, or why it cannot be offered. */
  plan_switch?: { add_cents: number | null; new_total_cents: number | null; problem: string | null } | null;
}
/** confirm: picking this way changes the coverage, so it is explained and agreed first. */
export interface PayOption { method: PayMethod; label: string; note: string; off: string | null; confirm?: { title: string; body: string; yes: string; total_cents: number } | null }
/** The renter's e-Transfer box (app.renter_etransfer_state), as the site's EtransferPay reads it. */
export interface DirectDeposit { account_name: string | null; bank: string | null; institution: string | null; transit: string | null; account: string }
export interface Etransfer {
  card: { on: boolean; direct_deposit?: DirectDeposit | null } | null;
  booking_number: string; status: string; e_transfer_email: string | null; rental_cents: number; rental_cash: boolean; deposit_cents: number; deposit_method: string; deposit_card_cents: number;
  may_report: boolean; tip_cents?: number;
  open: { report_number: string; amount_cents: number; covers: 'rental' | 'deposit' | 'both'; reported_at: string } | null;
  declined: { report_number: string; amount_cents: number; reason: string; decided_at: string } | null;
  request?: { total_cents: number; rental_cents: number; deposit_cents: number; sent_at: string } | null;
}
export interface TipOptionsView {
  on: boolean; base_cents: number; options: Array<{ percent_bps: number; cents: number }>; paid_cents: number;
  card?: boolean; method?: 'card' | 'e_transfer' | 'cash'; e_transfer_email?: string | null; pledged?: { id: string; amount_cents: number; method: 'e_transfer' | 'cash'; created_at: string } | null;
}
export interface CoverageView { title: string; lead: string; rows: Array<[string, string]>; waiting: boolean }

export interface TripRow { number: string; car: string; status: StatusView; meta: string; photo: { url: string; alt: string } | null; total: string; slug: string | null; past: boolean; /** REQ-1336: the date the past trips sort by */ pickup_at: string }
/** One thing still to pay beside the booking's price (7526, REQ-1346). href null: renter.laterPay makes the pay link. */
export interface OweRow { key: string; title: string; note: string; cents: number; href: string | null; pay: string }

export interface HomeView {
  empty: boolean; next: NextActionView | null; phone: { display: string; tel: string } | null; incident: string | null;
  track: TrackView | null; checkin: string | null; sign_pay: Array<{ number: string; label: string; title: string; left: string; href: string; cta: string }>;
  /** 7526 (REQ-1346): what is still to pay after a trip (undefined from an older server) */
  owed?: OweRow[];
  hero: Hero | null; others_title: string; others: TripRow[]; past: TripRow[]; past_folded: boolean;
  driver_trips: Array<{ number: string; car: string; dates: string; note: string }>;
  linked: { bookings: string[]; drivers: number } | null;
  loyalty: LoyaltyView | null;
  discounts: unknown[];
  /** REQ-1420: the nearest trip's open request can become an offer by itself: what is left (undefined from an older server) */ book_now?: InstantPath | null;
}
/** The direct-booking loyalty card (features/loyalty/LoyaltyCard.tsx), worded on the server. */
export interface LoyaltyView {
  tier: string; points: string; ladder: { progress: number; line: string } | null; stamps: { on: number; of: number; line: string };
  wallet: { apple: boolean; google: boolean }; season: string | null; referral_url: string;
}

export interface BookingView {
  number: string; status: string; hero: Hero; next: NextActionView; wallet: { apple: boolean; google: boolean }; phone: { display: string; tel: string } | null;
  pickup_countdown: { on: boolean; until: string; place: string; calendar: { car: string; pickup: string; ret: string; place: string } } | null;
  track: TrackView | null; still_needed: TodoView[] | null; request_notice: boolean; checkin: string | null; /** REQ-1420 */ book_now?: InstantPath | null;
  etransfer: Etransfer | null; deposit_owed: string | null; balance: { cents: number; card_off: boolean; e_transfer_email: string | null } | null;
  owed?: { rows: OweRow[]; card_off: boolean; e_transfer_email: string | null }; credit?: string | null;
  change_waiting: { title: string; note: string } | null; questions: Array<{ id: string; question: string; reply_by: string | null }>;
  walk: { done: number; total: number; stage: string; started: boolean } | null;
  actions: QuickTile[]; can_withdraw: boolean; request_notes: Array<{ id: string; at: string; body: string }> | null; tips: TipOptionsView | null;
  accident: { steps: string[]; coverage: CoverageView; incident: string } | null;
  return_receipt: { line: string; charges: Line[] } | null;
  addons: Array<{ name: string; amount: string }>;
  drivers: Array<{ id: string; name: string; role: string; line: string }>;
  changes: Array<{ id: string; text: string; status: string }>; extensions: Array<{ id: string; text: string; approved: boolean }>;
  more: { secondary: string | null; rideshare: boolean } | null;
  messages: number; thread: Array<{ id: string; direction: 'inbound' | 'outbound'; body: string; at: string; from: string }>; documents: DocRow[];
  money: { /** said when nothing is owing */ none?: string; paid_cents: number; owing_cents: number; parts: MoneyPart[]; pay: { href: string; label: string } | null; price_title: string; price_open: boolean; price: Price; price_note: string | null; receipts: DocRow[] };
  /** the booking's id (the accident report's upload names it) */
  id: string;
  /** the panels and moments the site shows once: paid (?paid=1), confirmed, trip done, deposit back, the push invite */
  moments: { paid: string | null; paid_live: string | null; confirmed: boolean; done: boolean; vault: boolean; push: boolean };
  protection: ProtectionView | null;
  addon_box: AddonBox | null;
  driver_links: Array<{ driver_id: string; signer_id: string; name: string; url: string | null; expired: boolean; expires: string; sent: string | null }>;
  secondary: { name: string; relationship: string; phone: string | null; email: string | null } | null;
  accident_report: { on: boolean; phone: string | null } | null;
}

/** Change my protection (2540, 2541), worded on the server by the site's own model (features/protection/model.ts). */
export interface ProtectionView {
  now: string; may: boolean; why_not: string | null;
  request: { status: string; title: string; text: string; tone: 'bad' | 'warn' | 'ok' } | null; waiting: boolean;
  options: Array<{ option: 1 | 2 | 3; title: string; change: string; body: string; disabled: boolean; review: boolean; preview: string; change_cents: number }>;
  card: string; cards: Array<{ id: string; label: string }>;
}
/** The add-ons on the booking and adding one after booking (0066), as the site's PortalAddons. */
export interface AddonBox {
  items: Array<{ id: string; name: string; note: string; amount: string }>; can_add: boolean; until: string; cutoff_hours: number; card_last4: string | null; pay_due: boolean;
  options: Array<{ code: string; name: string; description: string | null; photo: string | null; price: string; notes: string; can: boolean; max: number; available: number | null; per_hour: boolean; min_hours: number | null;
    hst: boolean; confirm: boolean }>;
}

export interface OfferView {
  number: string; open: boolean;
  closed: { title: string; text: string; reopen: boolean } | null;
  version: number; expires_at: string | null; title: string; message: string | null;
  changes: { title: string; rows: Array<{ label: string; before: string; after: string }>; substituted: boolean } | null;
  licence_missing: string[] | null; trip: Array<[string, string]>; cancel: { non_refundable: boolean; tiers: string[] }; price: Price;
}

export interface CancelView {
  number: string; mode: 'withdraw' | 'cancelled' | 'preview' | 'none';
  cancelled_text: string | null;
  rows: Array<[string, string]>; tier: string | null; non_refundable: boolean; no_refund: boolean; can_cancel: boolean; message: string | null;
}

export interface ChangeView {
  number: string; mode: 'answer' | 'ask' | 'asked' | 'none';
  answer: { kicker: string; reason: string | null; accept_by: string | null; open: boolean; rows: Array<{ label: string; before: string; after: string }>; money: string;
    blocks: Array<{ t: string; text?: string; items?: string[]; head?: string[]; rows?: unknown[] }>; pay_line: string; legal_name: string; signed_unpaid: boolean; request_id: string; stamp: string; statement: string; consents: Record<string, string> } | null;
  ask: { pickup_date: string; pickup_time: string; return_date: string; return_time: string } | null;
}

/** The extension offers (public.my_extension_offers), as the site's ExtendOffers reads them. */
export interface ExtOption {
  code: string; label: string; new_return_at: string; available: boolean; reason: string | null; pricing: string | null; fallback_to: string | null;
  total_cents: number | null; regular_total_cents: number | null; save_cents: number | null; save_pct: number; late_cost_cents: number | null; hours: number; days: number;
}
export interface ExtOffers {
  booking_number: string; return_at: string; offers: boolean; message: string | null; options: ExtOption[];
  discount_bps: number; short_discount_bps: number; available_until: string | null; available_until_text: string | null;
  late: { minutes: number; owed_cents: number } | null; card: { brand: string; last4: string } | null;
  /** 1201: the booking's all-in price a day (fees and HST included), what each added day costs */
  per_day_cents?: number | null;
  /** REQ-1518: a request that still waits: why, and what the renter can do */
  open?: { waits?: string | null } | null;
}
/** What one tap on an extension offer did (the site's extendWithOption). */
/** The offers of app.extension_offers by their code; the same list as the check on booking_extensions.option_code (model of 7952). */
export const EXTEND_OPTIONS = ['1h', '3h', '6h', '1d', '2d', '3d', '1w', '1m'] as const;
export interface ExtendOutcome { state: 'paid' | 'approved' | 'requested' | 'link'; newReturnAt: string; totalCents: number; extensionId?: string; url?: string; message?: string }
export interface ExtendView {
  number: string; return_at: string; return_date: string; return_time: string; approved: { id: string; total_cents: number; new_return_at: string; rolling?: boolean } | null; has_card: boolean; status: string;
  offers: ExtOffers | null; card_off: boolean; offline: { email: string | null; amount: string } | null; message: string | null; discount: string; waits?: string | null;
}

export interface CheckoutView {
  number: string; step: 'offer' | 'sign' | 'drivers' | 'pay' | 'none'; kicker: string; title: string; words: { title: string; left: string } | null;
  steps: Array<{ label: string; state: 'done' | 'now' | 'next' }>; no_pay: boolean; due: string; deposit_line: string; signed_at: string | null; agreement_doc: string | null; waiting: string[];
  before_pickup: string[]; card_off: boolean; card_closed?: boolean; paying: boolean; pushed_back: string | null; etransfer: Etransfer | null;
  offline: { text: string; deposit: string } | null; price: Price; tips: TipOptionsView | null;
  /** 3600: the renter's gift cards on this booking (the site's GiftPay) */
  gift: GiftState | null; deposit_cents: number;
  /** REQ-1107: How you pay (credit card, debit card, e-Transfer), the site's PayChoice; null when the renter cannot choose */
  pay_choice: { state: PayChoiceState; options: PayOption[]; fee: string | null } | null;
  /** the signing part's words (the site's checkout #sign): the summary strip, the charge note, the button and the countersign line */
  sign: { rows: Array<[string, string]>; charge_note: string | null; button: string; countersign: string; companion: string | null } | null;
  /** the site's StepHeader; the sign step's summary strip; "Complete your details" while a blank stops the signature */
  head: VerifyView['head']; summary: Array<[string, string]> | null; details: DetailsView | null;
  /** the agreement is not made yet: "Prepare my agreement" */ prepare?: boolean;
  /** what the account needs before a payment: an email for the receipt (an account made by phone), or to be confirmed */ account?: 'email' | 'unconfirmed' | null;
}
/** The self check-in page (REQ-844, REQ-955): the Admin's guided steps and whether the licence and the selfie are on file. */
export interface PickupPageView { steps: Array<{ key: string; label: string; how: string; outline: string }>; identity_known: boolean; identity: import('../pickup-identity/model.ts').LastCheck | null }
/** What the reader saw on a photo of the dashboard; an answer that is not ok is typed by the person. */
export interface DashReadAnswer { odometer_km: number | null; fuel_eighths: number | null; model: string | null }
export interface GiftState {
  due_cents: number; applied_cents: number; card_due_cents: number; has_saved_card: boolean; min_card_cents: number; room_cents: number;
  blocked: null | 'off' | 'not_payable' | 'nothing_due' | 'card_coverage'; deposit_cents: number;
  applications: Array<{ id: string; gift_card_id: string; code_last4: string; amount_cents: number }>;
  cards: Array<{ id: string; code_last4: string; kind_label: string; balance_cents: number; rental_text: string | null }>;
}

/** The licence, selfie and coverage page's parts the trip read does not carry: the licence read to confirm, the
 *  Before pickup list and the coverage (src/app/account/bookings/[number]/verify/page.tsx). */
export interface VerifyView {
  /** the line on the identity check, by whether the agreement is signed */ consent?: string;
  number: string; early: boolean; swap: boolean;
  /** the site's StepHeader: the car's photo and "car (car code) · pickup to return" */ head: { meta: string; photo: { url: string; alt: string } | null };
  /** REQ-1291: what the licence check asked for */ asks: Array<{ title: string; text: string }>;
  confirm: Array<{ driver_id: string; title: string; rows: Array<[string, string]>; mine: boolean }>;
  licence: { number: string; class: string; issuer: string; expiry: string; ask: boolean; hint: string; complete: boolean } | null;
  ready: { done: number; total: number; steps: Array<{ key: string; text: string; done: boolean }> } | null;
  coverage: unknown | null; cards: unknown[]; return_text: string; switched: string | null;
  /** REQ-1420: this page is the final step of an open request, with the contact details still missing */ book_now?: InstantPath | null;
  contact?: { mobile: string; address_line1: string; address_line2: string; city: string; province: string; postal_code: string; country: string } | null;
}

export interface TipView { number: string; tips: TipOptionsView | null }
export interface AccidentView { number: string; company: string; car: string; plate: string; steps: string[]; coverage: CoverageView; renter: string | null; vin: string | null }
export interface ReviewView {
  number: string; can_review: boolean; google: string | null; phone: string | null;
  review: { rating: number; title: string | null; body: string | null; status: string; staff_reply: string | null } | null;
  helper: { first_name: string; vehicle: string | null; days: number | null; delivered: boolean; staff: string[]; reviewed: boolean } | null;
}
export interface RideshareView {
  number: string; open: boolean; shown: boolean; agreement_doc: string | null;
  /** REQ-1024: each request's state: waiting for our team (the insurance slip and safety certificate) or ready with its files. */
  requests: Array<{ id: string; labels: string; ready: boolean; files: Array<{ id: string; label: string; document_id: string }> }>;
  waitNote: string;
  letters: Array<{ kind: 'coverage' | 'vehicle'; head: string[]; greeting: string; title: string; paragraphs: string[]; rows: Array<[string, string]>; signoff: string[] }>;
}
export interface WalkView { number: string; walk: import('../walkthrough/model.ts').Walk; facts: import('../walkthrough/model.ts').Facts; car: string; dates: string }
export interface ReportPhoto { url: string | null; caption: string; where: string | null }
export interface ReportView {
  number: string; car: string; dates: string; title: string; facts: Array<[string, string]>; late: boolean;
  readings: { cells: Array<{ label: string; url: string | null; caption: string }>; line: string | null; charges: Line[] } | null;
  charges: Line[];
  sides: Array<{ id: string; title: string; rows: Array<[string, string]>; damages: string[]; photos: ReportPhoto[] }>;
}
export interface CheckinVisitView {
  number: string; on: boolean; line: string | null; open: boolean;
  booked: { text: string } | null; place: 'office' | 'request'; note: string; days: Array<{ day: string; title: string; slots: Array<{ at: string; label: string }> }>;
}
export interface AddonPayView {
  number: string; car: string; dates: string; total_cents: number; items: Array<{ id: string; name: string; total_cents: number }>;
  card_on: boolean; offline: { email: string | null; direct_deposit: DirectDeposit | null } | null;
}
