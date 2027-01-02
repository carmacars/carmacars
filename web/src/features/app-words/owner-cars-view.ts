// What the mobile API's owner car routes answer (REQ-844 slice 4): each page of the owner portal as the server worked it
// out with the website's own rules (features/owner, owner-stages, onboarding, owner-path), in words, so the app only
// draws it. Types only, no imports: the app reads this file too.

export type Tone = 'live' | 'ready' | 'service' | 'accent' | 'muted';
export interface Pill { label: string; tone: Tone }
export interface PhotoView { url: string; alt: string | null }
export interface LinkView { label: string; href: string }
/** One node of the stepped tracker (components/portal-ui/Milestones). */
export interface StepView { key: string; label: string; state: 'done' | 'now' | 'later'; hint: string | null; skipped?: boolean; yours?: boolean }

export interface StageNow {
  kicker: string; label: string; mine: boolean; blockers: string[]; wait: string | null; bring: string | null; where: string | null; whereUrl: string | null; expected: string;
  action: { label: string; href: string | null; external: boolean; op: 'appointment' | 'visited' | null } | null;
  items: Array<{ label: string; done: boolean }>; feesPayer: string; finderUrl: string;
}
export interface StageCar { vehicle_id: string; name: string; plate: string | null; route: string; progress: string; now: StageNow | null; steps: StepView[] }
export interface StagesView { title: string; intro: string; cars: StageCar[] }
export interface PathView { kicker: string; label: string; note: string; action: LinkView | null; steps: StepView[] }
export interface CheckStep { code: string; label: string; state: 'done' | 'waiting' | 'blocked' | 'not_needed'; stateText: string; why: string | null; action: LinkView | null }
export interface ChecklistView { title: string; intro: string; me: CheckStep | null; none: string | null; cars: Array<{ vehicle_id: string; name: string; plate: string | null; progress: string; steps: CheckStep[] }> }
export interface AppTaskView { id: string; number: string; items: string[]; message: string | null; answered: boolean }

export interface CarCard {
  vehicle_id: string; name: string; photo: PhotoView | null; pill: Pill; badge: string | null; meta: string;
  month: { days: number; bookings: number; rental: string } | null; next: { lead: string; when: string } | null; noNext: boolean;
  km: string[]; step: { mine: boolean; title: string; action: string | null; waits: string } | null; everyStep: boolean;
}
export interface InvoiceView { number: string; title: string; meta: string[]; amount: string; status: string; tone: 'red' | 'muted' | 'dark'; payable: boolean; href: string }
export interface ComingView { id: string; date: string; title: string; amount: string | null; now: boolean; status: string; range: string; /** the car booked */ photo?: PhotoView | null }
export interface MonthCarView { vehicle_id: string; name: string; bookings: number; days: number; rental_cents: number; fees_cents: number }
export interface MonthView { key: string; label: string; short: string; current: boolean; rental_cents: number; days: number; bookings: number; fees_cents: number; held: number;
  payout_cents: number | null; statement_id: string | null; cars: MonthCarView[] }
export interface ForecastView { empty: string | null; intro: string; total: string | null; cars: Array<{ name: string; sum: string; basis: string; months: Array<{ label: string; pct: string; bps: number; revenue: string }> }> }
export interface FleetLeaseView { summary: string; cars: Array<{ vehicle_id: string; name: string; plate: string | null; tier: string; monthly: string; since: string; next: string }>; note: string }
export interface Stat { label: string; value: string; sub: string | null; testId: string }

export interface OwnerHomePage {
  kicker: string; hello: string; noCars: boolean;
  partner: { number: string; signed: boolean } | null;
  appTask: AppTaskView | null; path: PathView | null; showPathTop: boolean; stages: StagesView | null;
  next: { title: string; note: string; href: string; cta: string; review: boolean } | null;
  lead: string; stats: Stat[]; hero: Array<{ vehicle_id: string; name: string; plate: string; photo: PhotoView | null; pill: Pill }>; more: number;
  attention: Array<{ key: string; title: string; note: string; href: string; cta: string; urgent: boolean }>; attentionTitle: string;
  fleetLease: FleetLeaseView | null; coming: ComingView[]; trackerLater: string | null; months: MonthView[]; forecast: ForecastView | null;
  pending: InvoiceView[]; onboarding: ChecklistView | null; cars: CarCard[]; count: number; canAdd: boolean;
}

export interface TermsRow { vehicle_id: string; name: string; state: string; insurance: string; tracker: string; share: string; since: string; coming: LinkView | string }
export interface Limits { min_daily_cents: number | null; max_daily_cents: number | null }
export interface ReferredView { vehicle_id: string; title: string; share: string; rows: Array<[string, string]>; booked: string[] }
export interface OwnerCarsPage {
  partner: boolean; tabs: Array<{ key: string; label: string }>; toSign: LinkView[]; cars: CarCard[]; terms: { rows: TermsRow[]; note: string } | null;
  limits: Limits | null; referred: ReferredView[];
}

export interface BookingCard { id: string; from: { d: string; m: string }; to: { d: string; m: string }; car: string | null; number: string | null; pill: Pill; range: string; days: string;
  lines: string[]; moneyLabel: string; amount: string; note: string; kind: 'amount' | 'statement' | 'own' | 'none' }
export interface BucketView { key: 'trip' | 'upcoming' | 'past'; label: string; count: number; totals: Array<[string, string]> | null; cards: BookingCard[]; older: string | null }
export interface TimelineView { title: string; weeks: Array<{ left: number; label: string }>; today: number | null; rows: Array<{ vehicle_id: string; name: string; bars: Array<{ id: string; left: number; width: number; kind: string; title: string }> }> }
export interface HistoryView { failed: boolean; totals: Array<[string, string]>; cars: Array<{ vehicle_id: string; label: string }>; showing: string | null; empty: string | null;
  rows: Array<{ id: string; booking: string; car: string; pickup: string; ret: string; days: number; status: string; earned: string }>; page: number; pages: number; newest: boolean; car: string | null }
export interface CalendarMonth { title: string; summary: string; lead: number; days: Array<{ d: number; booked: Array<{ id: string; label: string; own: boolean }> }> }
export interface OwnerBookingsPage {
  cars: Array<{ vehicle_id: string; name: string }>; car: string | null; first: 'trip' | 'upcoming' | 'past'; ahead: TimelineView | null; back: TimelineView | null;
  buckets: BucketView[]; history: HistoryView; calendar: CalendarMonth[]; bookable: Array<{ id: string; name: string }>;
}

export interface UploadTile { kind: string; title: string; hint: string; done: boolean }
export interface OwnerVehiclePage {
  vehicle_id: string; name: string; photo: PhotoView | null; pill: Pill; kicker: string; badge: string;
  /** the plate sits under the documents (REQ-474); older apps ignore it and ask first */
  plateLast: boolean;
  plateStep: boolean; stages: StagesView | null; onboarding: ChecklistView | null; uploads: UploadTile[] | null; photos: UploadTile[] | null; estimate: string | null;
  listing: string | null;
  /** the open listing (web ListingSteps and ListingCapture props), drawn by the shared counterparts */
  capture: { cap: unknown; steps: unknown; progress: unknown } | null;
  months: MonthView[] | null; coming: ComingView[];
  handoffs: Array<{ title: string; notes: string | null; photos: number }> | null;
  location: { line: string; at: string | null; map: string | null; trips: string[]; tripsTitle: string | null; note: string | null } | null;
  tracker: string[] | null; trackerNote: string | null;
  bookings: Array<{ id: string; title: string; amount: string; meta: string[] }>;
  service: { km: string[]; tires: string | null; due: string[]; records: Array<{ title: string; amount: string; meta: string[] }>; checkins: Array<{ title: string; meta: string[] }> } | null;
  invoices: InvoiceView[] | null;
  fleet: Array<[string, string]> | null; terms: Array<[string, string]> | null; listingPath: string | null; trackerLater: string | null; termsHistory: string[];
  limits: { car: Limits; owner: string | null } | null;
  leaving: { notice: string | null; buyout: string[] | null; canGive: boolean; canBuy: boolean; noticeText: string; buyText: string; confirmNotice: string; confirmBuy: string; stop: string | null; declined: string | null };
}
