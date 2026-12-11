// REQ-844 slice 1: what the renter's booking pages show, as the mobile API answers it (routes-renter.ts). The server builds
// each view from the same reads and the same word rules as the site's page (src/server/mobile/renter-views.ts), so the app
// draws the site's words without a second copy of a rule. No imports: the app reads this file as it is.

export interface Line { label: string; amount_cents: number }
export interface Price { lines: Line[]; hst_cents: number; total_cents: number; total_label: string; insurer_cents: number; deposit_cents: number | null }
export interface Action { key: string; label: string; href: string; primary?: boolean }
export interface NextActionView {
  kicker: string; headline: string; detail: string | null; urgent: boolean; actions: Action[];
  deadline: { label: string; at: string; late: boolean; soon: boolean } | null;
}
export interface StageView { key: string; label: string; state: 'done' | 'now' | 'later'; hint: string | null; href: string | null; yours: boolean }
export interface TodoView { key: string; label: string; state: string; tone: 'todo' | 'wait' | 'bad' | 'ok'; reason: string | null; href: string | null; cta: string | null }
export interface TrackView { summary: string; stages: StageView[]; todos: TodoView[]; details_missing: string[] }
export interface Tile { key: string; label: string; value: string; sub: string; href: string | null }
export interface StatusView { label: string; tone: 'red' | 'dark' | 'muted'; blurb: string }
export interface ClockView { label: string; until: string; before: string; after: string; initial: string }
export interface Hero { number: string; car: string; subtitle: string; photo: { url: string; alt: string } | null; status: StatusView; clock: ClockView | null; tiles: Tile[] }
export interface QuickTile { key: string; title: string; note: string; href: string; tone: 'neutral' | 'brand' | 'warn' }
export interface MoneyPart { key: string; label: string; amount: string; state: 'paid' | 'owing' | 'held' | 'refunded' | 'info'; note: string | null; href: string | null; cta: string | null }
export interface DocRow { key: string; title: string; meta: string; href: string; badge: string }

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

export interface TripRow { number: string; car: string; status: StatusView; meta: string; photo: { url: string; alt: string } | null; total: string; slug: string | null; past: boolean }
export interface HomeView {
  empty: boolean; next: NextActionView | null; phone: { display: string; tel: string } | null; incident: string | null;
  track: TrackView | null; checkin: string | null; sign_pay: Array<{ number: string; label: string; title: string; left: string; href: string; cta: string }>;
  hero: Hero | null; others_title: string; others: TripRow[]; past: TripRow[]; past_folded: boolean;
  driver_trips: Array<{ number: string; car: string; dates: string; note: string }>;
  linked: { bookings: string[]; drivers: number } | null;
}

export interface BookingView {
  number: string; status: string; hero: Hero; next: NextActionView; wallet: { apple: boolean; google: boolean }; phone: { display: string; tel: string } | null;
  pickup_countdown: { on: boolean; until: string; place: string; calendar: { car: string; pickup: string; ret: string; place: string } } | null;
  track: TrackView | null; still_needed: TodoView[] | null; request_notice: boolean; checkin: string | null;
  etransfer: Etransfer | null; deposit_owed: string | null; balance: { cents: number; card_off: boolean; e_transfer_email: string | null } | null;
  change_waiting: { title: string; note: string } | null; questions: Array<{ id: string; question: string; reply_by: string | null }>;
  walk: { done: number; total: number; stage: string; started: boolean } | null;
  actions: QuickTile[]; can_withdraw: boolean; request_notes: Array<{ id: string; at: string; body: string }> | null; tips: TipOptionsView | null;
  accident: { steps: string[]; coverage: CoverageView; incident: string } | null;
  return_receipt: { line: string; charges: Line[] } | null;
  addons: Array<{ name: string; amount: string }>;
  drivers: Array<{ id: string; name: string; role: string; line: string }>;
  changes: Array<{ id: string; text: string; status: string }>; extensions: Array<{ id: string; text: string; approved: boolean }>;
  more: { secondary: string | null; rideshare: boolean } | null;
  messages: number; documents: DocRow[];
  money: { paid_cents: number; owing_cents: number; parts: MoneyPart[]; pay: { href: string; label: string } | null; price_title: string; price_open: boolean; price: Price; receipts: DocRow[] };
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
}
/** What one tap on an extension offer did (the site's extendWithOption). */
export interface ExtendOutcome { state: 'paid' | 'approved' | 'requested' | 'link'; newReturnAt: string; totalCents: number; extensionId?: string; url?: string; message?: string }
export interface ExtendView {
  number: string; return_at: string; return_date: string; return_time: string; approved: { id: string; total_cents: number; new_return_at: string } | null; has_card: boolean; status: string;
  offers: ExtOffers | null; card_off: boolean; offline: { email: string | null; amount: string } | null; message: string | null; discount: string;
}

export interface CheckoutView {
  number: string; step: 'offer' | 'sign' | 'drivers' | 'pay' | 'none'; kicker: string; title: string; words: { title: string; left: string } | null;
  steps: Array<{ label: string; state: 'done' | 'now' | 'next' }>; no_pay: boolean; due: string; deposit_line: string; signed_at: string | null; agreement_doc: string | null; waiting: string[];
  before_pickup: string[]; card_off: boolean; paying: boolean; pushed_back: string | null; etransfer: Etransfer | null;
  offline: { text: string; deposit: string } | null; price: Price; tips: TipOptionsView | null;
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
