// REQ-844 slice 1: the mobile API routes for the cars list, the car page and the request flow. Handlers:
// web/src/server/mobile/handlers-book.ts (each one runs the read or the server action the website page runs).
import { bag, num, obj, oneOf, opt, str } from './shape.ts';
import { get, send } from './route-def.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLUG = /^[a-z0-9-]{1,120}$/;
const when = { from: str({ re: DAY, what: 'the pickup date' }), to: str({ re: DAY, what: 'the return date' }), tf: opt(str({ re: TIME })), tt: opt(str({ re: TIME })) };

export const BOOK_ROUTES = {
  // /cars: every car as the fleet page's cards draw it, its filters' lists and the page's figures
  'book.fleet': get('/book/fleet', 'public'),
  // a car card's other photos (the card swipes through them), as the website's card fills its slides
  'book.photos': get('/book/cars/:slug/photos', 'public'),
  // /cars/[slug]: the whole car page (words, rates, calendar of free days, reviews, questions, similar cars)
  'book.car': get('/book/cars/:slug', 'public'),
  // the estimate for a car and dates (public.quote_booking), its lines in the website's words and the times' problem
  'book.quote': send('POST', '/book/quote', obj({ car: str({ re: SLUG, what: 'the car' }), ...when, options: opt(bag({ maxBytes: 4000 })) }), 'public'),
  // REQ-1515: the types a car can be booked by, or one type's car and price for the dates (public.car_type_prices)
  'book.types': send('POST', '/book/types', obj({ type: opt(str({ re: /^[a-z0-9_]{2,20}$/, what: 'the type' })), from: opt(str({ re: DAY })), to: opt(str({ re: DAY })), tf: opt(str({ re: TIME })), tt: opt(str({ re: TIME })), options: opt(bag({ maxBytes: 4000 })) }), 'public'),
  // the add-ons offered for a car (and what is left for the dates), with their price words
  'book.addons': send('POST', '/book/addons', obj({ car: str({ re: SLUG, what: 'the car' }), from: opt(str({ re: DAY })), to: opt(str({ re: DAY })), tf: opt(str({ re: TIME })), tt: opt(str({ re: TIME })) }), 'public'),
  // /book and /book/[slug]: what the request form opens with (?car=slug)
  'book.wizard': get('/book/wizard', 'public'),
  // one step of the request form checked with the website's own rules (schema.ts checkRequest)
  'book.check': send('POST', '/book/check', obj({ data: bag({ maxBytes: 60_000 }), step: num({ int: true, min: 1, max: 5 }) }), 'public'),
  // credit card coverage: the cards on our list, and whether one covers this car for these dates
  'book.cards': get('/book/coverage-cards', 'public'),
  'book.cardCheck': send('POST', '/book/coverage-cards/check', obj({ car: str({ re: SLUG }), from: str({ re: DAY }), to: str({ re: DAY }), card: str({ max: 40 }) }), 'public'),
  // the signed-in person's saved request (form_drafts), as the website keeps it between devices
  'book.draft': get('/book/draft'),
  'book.draftSave': send('POST', '/book/draft', obj({ data: bag({ maxBytes: 60_000 }), step: num({ int: true, min: 1, max: 5 }) })),
  // /book/sent/[number]: the confirmation page's figures (an enquiry on an example car says whether a real car matched)
  'book.sent': get('/book/sent/:number', 'public'),
  // the address field's suggestions (/api/address: our own address list first, then the maps search), ?q=&s=session
  'book.address': get('/book/address', 'public'),
  // "Who referred you?": team members and referral partners whose name starts with ?q= (3 letters or more)
  'book.referrers': get('/book/referrers', 'public'),
  // a signed-in renter's profile fills the empty fields of the form (profile-fill.ts), with what is out of date
  'book.prefill': send('POST', '/book/prefill', obj({ data: bag({ maxBytes: 60_000 }) })),
  // 1202: the Protection Plan's price from a RentalCover quote for this renter and these dates (checkoutCoverQuote): the
  // quote's id goes with book.quote's options (rentalcover_quote_id), null keeps the table price
  'book.coverQuote': send('POST', '/book/cover-quote', obj({ vehicleId: str({ re: /^[0-9a-f-]{36}$/i, what: 'the car' }), ...when, tf: str({ re: TIME }), tt: str({ re: TIME }),
    first: str({ max: 80 }), last: str({ max: 80 }), email: str({ max: 200 }), dobY: str({ re: /^\d{4}$/ }), dobM: str({ re: /^\d{1,2}$/ }), dobD: str({ re: /^\d{1,2}$/ }) }), 'public'),
  // 0081: the discount game of the request form, as the website plays it: the settings (game_cfg), then /api/games (start
  // with context booking, the pump, the points, the claim) and game_reveal. The database draws every prize and checks every claim.
  // 0280: the phone number box (the car page's "See full availability", the gallery's more photos): a code by text when
  // the code setting is on, then the number, as the website's box sends them (server/actions/phone-gate.ts)
  'book.gate': send('POST', '/book/gate', obj({ action: oneOf('code', 'save'), gate: oneOf('gallery', 'dates', 'request'), phone: str({ max: 40, what: 'the mobile number' }),
    vid: str({ re: /^[0-9a-f-]{36}$/, what: 'this phone' }), code: opt(str({ max: 10 })), page: opt(str({ max: 300 })) }), 'public'),
  'book.game': send('POST', '/book/game', obj({ action: oneOf('cfg', 'start', 'reveal', 'pump', 'points', 'claim'), p: bag({ maxBytes: 4000 }) }), 'public')
} as const;

/** REQ-1425: the transform that puts a photo's car at the sample car's place (lib/car-fit.ts): the scale, a mirror, and the shift in fractions of the photo */
export interface PhotoFit { s: number; mirror: boolean; tx: number; ty: number }
export interface CardCar {
  vehicle_id: string; slug: string; year: number | null; make: string; model: string; trim: string | null; colour: string | null; fuel: string; fuel_label: string;
  classes: string[]; class_text: string; body_style: string | null; seats: number | null; transmission: string | null; daily_rate_cents: number;
  instant_book: boolean; is_sample: boolean; hot: boolean;
  /** REQ-1017: an Admin's pin, and a studio (edited) first photo: both lead the list (features/fleet/fleet-filter.ts) */
  pinned?: boolean; edited?: boolean;
  /** REQ-849 which-car quiz (features/fleet/quiz.ts): the 18 to 20 rule and the featured nudge */
  allows_18_to_20: boolean; is_featured: boolean; popular: boolean; insurance_included: boolean; no_credit_card: boolean; car_code: string | null;
  /** the filters' make and model family (features/vin/car-identity) and colour, as the website's filters read them */
  make_name: string; family: string; colour_name: string;
  /** the Deposit, lowest first sort */ deposit_cents?: number;
  cover: { url: string; alt: string; sample: boolean; placeholder: boolean; /** absent from an older website */ fit?: PhotoFit | null; facing: 'left' | 'right' | null;
    /** REQ-1032: the car's matte (alpha = the car, in the render's frame) and the empty studio behind it: the app moves only the car */
    matte?: { url: string; plate: string } | null } | null;
  /** how many photos the card may swipe through, the cover included */
  photos: number;
  /** r48 (3040): over a sample cover, real cars' studio covers shown in turn (Picture.tsx StudioTurn): the photo, the room under
   *  it, and the fit that puts the car at the sample car's size and place (lib/car-fit.ts: fractions of the photo) */
  studio: Array<{ url: string; plate: string | null; fit: PhotoFit | null }>;
}
export interface Line { k: string; note?: string; amount: string }
export interface DayInfo { full?: boolean; freeFrom?: number; freeUntil?: number; text?: string }
export interface Review { rating: number; score: string; body: string | null; by: string; source: string; rewarded: string | null; reply: string | null }

/** What each route of this file answers with. */
export interface BookResponses {
  'book.fleet': { cars: CardCar[]; classes: Array<{ code: string; label: string }>; used: string[]; maxDays: number; minP: number; maxP: number; city: string; makes: Array<{ name: string; path: string }>; carma: string };
  'book.photos': Array<{ url: string; alt: string; fit?: PhotoFit | null }>;
  'book.car': {
    car: CardCar & { canonical_path: string; taking_requests: boolean; allows_18_to_20: boolean; vehicle_id: string; daily_rate_cents: number; weekend_rate_cents: number; weekly_rate_cents: number;
      monthly_rate_cents: number; multi_day_rate_cents: number | null; delivery_fee_cents: number; pickup_fee_cents: number; deposit_cents: number; km_allowance_per_day: number; model_hub_path: string };
    photos: Array<{ url: string; alt: string; label: string; generated: boolean; real: boolean }>;
    words: {
      name: string; heading: { make: string; rest: string }; lead: string; perks: string[]; description: string[]; keySpecs: Array<[string, string]>; from: string; guideline: string | null; code: string | null;
      clarity: string[]; trust: string[]; popular: { lead: string; body: string; link: string; after: string } | null; note: string; example: boolean; cta: { check: string; direct: string; bookedUp: string; similarReady: string };
      nav: Array<[string, string]>;
      rates: { rows: Array<[string, string, string]>; note: string; guideline: string | null };
      specs: { vehicle: Array<[string, string]>; driving: Array<[string, string]>; features: string[]; featuresTitle: string; photosNote: string };
      included: { title: string; km: { n: string; h: string; body: string }; deposit: { n: string; h: string; body: string } };
      need: Array<[string, string]>; needLink: string;
      coverage: { included: string | null; intro: string; options: Array<{ n: string; title: string; body: string }>; damage: string; more: string };
      delivery: { title: string; rows: Array<[string, string]>; note: string; more: string };
      cancelling: { title: string; rows: Array<[string, string]>; note: string; more: string };
      reviews: { title: string; line: string; items: Review[] } | null;
      questions: { title: string; items: Array<{ question: string; answer: string }> };
      similar: { title: string; more: string; morePath: string; all: string };
      landing: Array<{ label: string; path: string }>; places: Array<{ label: string; path: string }>;
      estimate: { words: Record<string, string>; rates: Array<[string, string]> };
    };
    tokens: { notice: string; offerHours: string; fullAge: string; youngA: string; youngB: string; hst: string };
    days: Record<string, DayInfo>; maxDays: number; similar: CardCar[]; addons: boolean;
    /** the figures board (features/seo/Depth.tsx) and More from CarmaCars (ServicePromo), as page blocks */
    depth: import('./contract.ts').PageBlock[]; promo: import('./contract.ts').PageBlock[];
    /** 0280: the phone number box settings (site_facts().phone_gate), null when there are none */
    gate: { gallery: boolean; free_photos: number; dates: boolean; verify: boolean; allow_unverified: boolean } | null;
  };
  'book.quote': {
    quote: { total_cents: number; billable_days: number; deposit_cents: number; available: boolean; problems: Array<{ code: string; message: string }>; promo?: { code: string; applied: boolean; problem: string | null } | null } | null;
    lines: Line[]; hst: string; total: string; deposit: string | null; depositHow: string | null; km: string | null; kmAfter: string | null; plan: string | null; promoOff: string | null; nudge: { text: string; button: string; addDays: number } | null;
    dates: { from: string; tf: string; to: string; tt: string; days: number | null; unit?: string | null }; problem: string; error: string;
    match: { slug: string; name: string; title: string; body: string } | null;
  };
  'book.types': import('../booking/category.ts').TypePrice[];
  'book.addons': Array<{ code: string; name: string; description: string | null; photo: string | null; price: string; notes: string; can: boolean; max: number; available: number | null; per_hour: boolean; min_hours: number | null }>;
  'book.wizard': {
    /** REQ-1515: absent from an older website */ types?: import('../booking/category.ts').TypePrice[];
    options: Array<{ slug: string; label: string; from: number; yearConfirmed: boolean; isSample: boolean; instantOk?: boolean }>;
    car: null | { slug: string; vehicleId: string; name: string; year: number | null; trim: string | null; cover: string | null; insuranceIncluded: boolean; noCreditCard: boolean; delivery: string; ownerLocation: boolean; allowsYoung: boolean; isSample: boolean; planOffered: boolean; from: number };
    rules: { minAge: number; maxDays: number; maxAdditional: number; licenceClasses: string[]; otherLicence: boolean; noticeMinutes: number; nonRefMinDays?: number; noteMax: number };
    airports: Array<{ code: string; name: string }>; tokens: Record<string, string>; agreeLine: string; ourAddress: string | null; phone: { tel: string; display: string } | null;
    heard: Array<[string, string]>; days: Record<string, DayInfo>; nonRefOk: boolean; today: string;
    acks: { card: string; opcf: string }; textLater: string; estimate: { words: Record<string, string>; rates: Array<[string, string]> } | null;
  };
  'book.check': { errors: Record<string, string> };
  'book.cards': Array<{ id: string; label: string }>;
  'book.cardCheck': { result: 'covered' | 'not_covered' | 'review'; message: string; /** 7527 (REQ-1344): how much the card covers */ lines?: string[] } | null;
  'book.draft': { data: Record<string, unknown>; step: number } | null;
  'book.draftSave': { savedAt: string };
  'book.address': { items: Array<{ id: string; label: string }>; limited: boolean };
  'book.referrers': Array<{ key: string; kind: 'staff' | 'partner'; label: string; note: string }>;
  'book.prefill': { data: Record<string, unknown>; filled: string[]; notes: Array<{ key: 'licence' | 'address'; message: string }>; onFile: Array<{ label: string; row: Record<string, string> }>;
    licence: string | null; address: string | null; email: string | null; phone: string | null; emailOptional: boolean; channel: 'email' | 'text' | 'both'; channelHint: string;
    discounts: Array<{ code: string; what: string; days_left: number | null }>; canBookNow: boolean; cardsOn: boolean } | null;
  'book.coverQuote': { id: string | null };
  /** the answer of /api/games (or game_cfg) as the website reads it, its own ok and reason included */
  'book.game': Record<string, unknown> | null;
  'book.gate': { phone: string; display?: string; noTexts?: boolean; verified?: boolean };
  'book.sent': { enquiry: boolean; hasMatch: boolean; tokens: { brand: string; reply: string; offerHours: string; verifyHours: string; depLead: string; depWhen: string }; bookings: string | null; phone: string | null; phoneDisplay: string | null };
}
