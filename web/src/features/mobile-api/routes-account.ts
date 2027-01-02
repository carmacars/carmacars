// REQ-844 slice 1: the mobile API routes for the renter's account pages and link pages. Handlers: web/src/server/mobile/handlers-account.ts.
// The link pages (pay, review, returned, the three signing links, the gift card, the call page, unsubscribe) are public:
// the token in the path is the key, exactly as on the website's page.
import { arr, bag, bool, num, obj, oneOf, opt, str } from './shape.ts';
import { bare, get, photo, send, type RouteDef } from './route-def.ts';
void [arr, bag, bool, num, obj, oneOf, opt, str, bare, get, photo, send];

/** A photo sent by a public link (the token is the key). */
const linkPhoto = (path: string): RouteDef => ({ method: 'POST', path, auth: 'public', multipart: true });
const esignStep = obj({
  kind: oneOf('viewed', 'document_opened', 'initial', 'initial_clear', 'consent', 'geolocation', 'signature', 'full_name'),
  title: opt(str({ max: 160 })), code: opt(str({ max: 60 })), png: opt(str({ max: 600_000, trim: false })), typed: opt(str({ max: 120 })), fullName: opt(str({ max: 120 })),
  lat: opt(num({ min: -90, max: 90 })), lng: opt(num({ min: -180, max: 180 })), accuracy: opt(num({ min: 0, max: 100_000 }))
});
export const PROFILE_ACTIONS = ['details', 'secondary', 'birthday', 'display_name', 'name_change', 'identity', 'phone_code', 'phone_verify', 'contact_phone',
  'sign_in_with', 'add_email', 'channel'] as const;
export const REWARDS_ACTIONS = ['redeem', 'cancel_code', 'google', 'birthday', 'play', 'follow'] as const;
export const ESIGN_LINKS = ['version', 'driver', 'cosigner'] as const;

export const ACCOUNT_ROUTES = {
  // ---- the renter's account pages (signed in)
  // the portal frame above every account page (app/account/layout.tsx): "Signed in as" and the guide's first-visit banner
  'account.shell': get('/account/shell'),
  'account.guideDismiss': bare('POST', '/account/guide/dismiss'),
  'account.documents': get('/account/documents'),
  'account.document': get('/account/documents/:id'),
  'account.giftCards': get('/account/gift-cards'),
  'account.giftClaim': send('POST', '/account/gift-cards', obj({ code: str({ min: 1, max: 40, what: 'The code' }) })),
  'account.guide': get('/account/guide'),
  'account.guidePdf': get('/account/guide/pdf'),
  'account.incident': get('/account/incident'),
  'account.incidentDoc': get('/account/incident/doc/:id'),
  'account.accidentMedia': photo('/account/incident/:booking/media'),
  'account.accidentReport': send('POST', '/account/incident/report', obj({ number: str({ min: 3, max: 20 }), booking: str({ min: 30, max: 40 }), draft: bag({ maxBytes: 20_000 }), save_key: opt(str({ max: 60 })) })),
  'account.accidentMore': send('POST', '/account/incident/more', obj({ number: str({ min: 3, max: 20 }), incident: str({ min: 30, max: 40 }),
    media: arr(obj({ bucket: str({ max: 60 }), path: str({ max: 300 }) }), { max: 20 }), save_key: opt(str({ max: 60 })) })),
  'account.profile': get('/account/profile'),
  'account.profileAct': send('POST', '/account/profile', obj({ action: oneOf(...PROFILE_ACTIONS), p: bag({ maxBytes: 8000 }) })),
  'account.address': get('/account/address'),
  'account.addressPlace': get('/account/address/place'),
  'account.rewards': get('/account/rewards'),
  'account.rewardsAct': send('POST', '/account/rewards', obj({ action: oneOf(...REWARDS_ACTIONS), p: bag({ maxBytes: 4000 }) })),
  'account.notifications': get('/account/notifications'),
  'account.marketing': send('POST', '/account/notifications/marketing', obj({ on: bool })),
  // ---- the link pages (public: the token is the key)
  'link.pay': get('/links/pay/:token', 'public'),
  'link.invoice': get('/links/invoice/:token', 'public'),
  'link.review': get('/links/review/:token', 'public'),
  'link.reviewAct': send('POST', '/links/review/:token', obj({ act: oneOf('opened', 'copied', 'google', 'unhappy', 'reviewed') }), 'public'),
  'link.returned': get('/links/returned/:token', 'public'),
  'link.returnedPhoto': linkPhoto('/links/returned/:token/photo'),
  'link.returnedDash': linkPhoto('/links/returned/:token/dash-read'),
  // REQ-1552: a parking ticket on the car, photographed at the return
  'link.returnedTicket': linkPhoto('/links/returned/:token/ticket'),
  'link.returnedSend': send('POST', '/links/returned/:token', obj({ returned_at: opt(str({ max: 40 })), odometer_km: opt(str({ max: 12 })), fuel_pct: opt(str({ max: 6 })), note: opt(str({ max: 1000 })),
    photos: arr(obj({ bucket: str({ max: 60 }), path: str({ max: 300 }), angle: opt(str({ max: 40 })) }), { max: 30 }), reading: opt(bag({ maxBytes: 8000 })) }), 'public'),
  'link.version': get('/links/sign/agreement/:token', 'public'),
  'link.versionSign': send('POST', '/links/sign/agreement/:token', obj({ session: str({ min: 30, max: 40 }), method: oneOf('drawn', 'typed'), drawnPath: opt(str({ max: 300 })), typedName: opt(str({ max: 120 })),
    carmacarsSha: str({ re: /^[0-9a-f]{64}$/i, what: 'the agreement' }), blindspotSha: opt(str({ re: /^[0-9a-f]{64}$/i })) }), 'public'),
  // REQ-1339 (7552): a PDF sent for signature, read and signed from its link
  'link.pdfSign': get('/links/sign/document/:token', 'public'),
  'link.pdfSignSign': send('POST', '/links/sign/document/:token', obj({ typedName: str({ min: 3, max: 80, what: 'Your full legal name' }), drawn: str({ min: 200, max: 600_000, trim: false, what: 'Your signature' }), agreed: oneOf('yes'),
    answers: opt(bag({ maxBytes: 20_000 })) }), 'public'),
  'link.driver': get('/links/sign/driver/:token', 'public'),
  'link.driverSign': send('POST', '/links/sign/driver/:token', obj({ consents: arr(str({ max: 60 }), { max: 10 }), sha: str({ re: /^[0-9a-f]{64}$/i, what: 'the agreement' }),
    session: str({ min: 30, max: 40 }), drawnPath: opt(str({ max: 300 })), typedName: opt(str({ max: 120 })) }), 'public'),
  'link.driverLicence': send('POST', '/links/sign/driver/:token/licence', obj({ licence_number: str({ min: 1, max: 40, what: 'The licence number' }), licence_issuer: str({ min: 2, max: 10 }),
    licence_expiry: str({ max: 10, what: 'The expiry date' }) }), 'public'),
  'link.driverPhoto': linkPhoto('/links/sign/driver/:token/photo'),
  // REQ-886: the licence read of a stored photo, after the upload answered (never waited on)
  'link.driverCheck': send('POST', '/links/sign/driver/:token/check', obj({ check: str({ min: 20, max: 1000 }) }), 'public'),
  'link.owner': get('/links/sign/owner/:token', 'public'),
  'link.ownerSign': send('POST', '/links/sign/owner/:token', obj({ session: str({ min: 30, max: 40 }), method: oneOf('drawn', 'typed'), drawnPath: opt(str({ max: 300 })), typedName: opt(str({ max: 120 })),
    secondsToSign: num({ int: true, min: 0, max: 10_000_000 }) }), 'public'),
  'link.esign': send('POST', '/links/esign', obj({ kind: oneOf(...ESIGN_LINKS), token: str({ min: 20, max: 200 }), op: oneOf('start', 'send_code', 'check_code', 'step'), session: opt(str({ max: 40 })),
    channel: opt(oneOf('sms', 'email')), code: opt(str({ max: 12 })), step: opt(esignStep), inPerson: opt(bool) }), 'public'),
  'link.giftCard': get('/links/gift-card/:token', 'public'),
  'link.meet': get('/links/meet/:token', 'public'),
  'link.meetAct': send('POST', '/links/meet/:token', obj({ action: oneOf('book', 'cancel'), starts_at: opt(str({ max: 40 })), mode: opt(oneOf('video', 'phone')), phone: opt(str({ max: 40 })),
    reason: opt(str({ max: 300 })) }), 'public'),
  'link.unsubscribe': get('/links/unsubscribe/:token', 'public'),
  'link.unsubscribeDo': bare('POST', '/links/unsubscribe/:token', 'public'),
  // a referral partner's own page (/partners/portal/[id]/[key]): no sign-in, the id and key in the link are the key
  'link.partner': get('/links/partner/:id/:key', 'public'),
  'link.partnerNotify': send('PUT', '/links/partner/:id/:key/notifications', obj({ type: opt(str({ re: /^[a-z][a-z0-9_]{2,40}$/, what: 'the kind of notification' })),
    channel: opt(oneOf('push', 'email', 'text')), on: opt(bool), quiet_on: opt(bool), quiet_from: opt(num({ int: true, min: 0, max: 1439 })), quiet_until: opt(num({ int: true, min: 0, max: 1439 })),
    cadence: opt(oneOf('instant', 'daily', 'weekly')), all_off: opt(bool), app_instead: opt(bool) }), 'public'),
  'link.partnerBank': send('POST', '/links/partner/:id/:key/bank', obj({ holder: str({ max: 120 }), institution_no: str({ max: 10 }), transit_no: str({ max: 10 }), account_no: str({ max: 40 }) }), 'public'),
  // REQ-473 (7021): the partner's contact name, mobile and email (a new email waits for its link)
  'link.partnerContact': send('POST', '/links/partner/:id/:key/contact', obj({ contact_name: str({ max: 120 }), phone: str({ max: 40 }), email: str({ max: 254 }) }), 'public')
} as const;

// ---------------------------------------------------------------- what comes back
export interface AccDoc { id: string; kind: string; title: string | null; booking_number: string | null; created_at: string; purge_after: string | null; purged: boolean }
export interface AccGiftCard { id: string; code_last4: string; kind: string; kind_label: string; status: 'pending_payment' | 'active' | 'voided' | 'cancelled'; initial_cents: number; balance_cents: number;
  expires_at: string | null; usable: boolean; recipient_name: string; buyer_name: string | null; message: string | null; send_on: string | null; sent_at: string | null; rental_text: string | null;
  history?: Array<{ kind: 'issue' | 'redeem' | 'release' | 'refund' | 'void' | 'adjust'; amount_cents: number; balance_after_cents: number; at: string; booking_number?: string | null }> }
export interface AccGuide {
  title: string; promise: string | null; signin_url: string; lands_on: string | null; version: number; published_at: string | null;
  sections: Array<{ id: string; slug: string; kind: 'start' | 'chapter' | 'reference'; title: string; blurb: string | null; html: string }>;
  pdf: { generated_at: string; stale: boolean } | null;
  site: string; public_email: string | null; phone_display: string | null; phone: string | null;
}
export interface AccSignIn { email: string | null; email_verified: boolean; phone: string | null; phone_verified: boolean; phone_on_file: string | null; preferred: 'email' | 'phone'; us_allowed: boolean; enabled: boolean }
export interface AccReach { chosen: string | null; wanted: 'email' | 'text' | 'both'; channel: 'email' | 'text' | 'both'; email: string | null; why_not: 'no_verified_phone' | 'opted_out' | 'us_waiting' | 'not_canada' | 'off' | null;
  our_number?: string | null; quiet_from?: number; quiet_until?: number; enabled?: boolean }
export interface AccSelf { display_name: string | null; legal_name: string; renter?: boolean; date_of_birth?: string | null; identity_locked?: boolean;
  pending: { requested_name: string; requested_dob?: string | null } | null }
export interface AccProfile {
  email: string;
  /** REQ-1106 (7531): which profile details are missing (web/src/features/portal/profile-missing.ts) */
  missing: { complete: boolean; items: Array<{ key: string; label: string; done: boolean; state?: string }>; requests: Array<{ booking_number: string }> } | null;
  renter: { legal_name: string | null; identity_status: string; mobile: string | null; address_line1: string | null; address_line2: string | null; city: string | null; province: string | null; postal_code: string | null; country: string | null } | null;
  user: { full_name: string | null; email: string | null; phone: string | null } | null;
  cards: Array<{ brand: string; last4: string; exp_month: number; exp_year: number }>;
  drivers: Array<{ full_name: string; is_account_holder: boolean; identity_status: string; licence_expiry: string | null }>;
  sign_in: AccSignIn | null; reach: AccReach | null; self: AccSelf | null;
  secondary: { name: string; relationship: string; phone: string | null; email: string | null } | null;
  birthday: { month: number | null; day: number | null; year: number | null; from_licence: boolean; label: string | null } | null;
}
export interface AccNotice { id: string; title: string; body: string | null; url: string | null; created_at: string; read_at: string | null }
/** An e-sign session as the link pages see it (a wider view than the trip's: the code's email hold and the licence on file). */
export interface AccEsign { id: string; signer_name: string; channels: Array<{ channel: 'sms' | 'email'; to: string }>; code_sent_to: string | null; verified: boolean; viewed: boolean; code_required: boolean;
  required_initials: string[]; required_consents: string[]; initials: string[]; consents: string[]; signature: 'drawn' | 'typed' | null; signed: boolean; ready: boolean;
  default_channel?: 'sms' | 'email' | null; email_held?: boolean; devCode?: string; path?: string;
  licence?: { licence_front?: string | null; licence_back?: string | null; selfie?: string | null; verified?: boolean } | null }
export interface AccTerm { code: string; title: string; text: string }
export interface AccBlock { t: string; text?: string; items?: string[]; head?: string[]; rows?: unknown[]; kv?: boolean }

export interface AccountResponses {
  'account.shell': { email: string; guide: { href: string; name: string } | null };
  'account.documents': { docs: AccDoc[]; reports: string[] };
  'account.document': { url: string };
  'account.giftCards': { cards: AccGiftCard[]; sent: AccGiftCard[]; balance_cents: number };
  'account.giftClaim': { card: AccGiftCard; already?: boolean };
  'account.guide': AccGuide;
  'account.guidePdf': { url: string };
  'account.incident': { digital: unknown; site: string };
  'account.incidentDoc': { url: string };
  'account.accidentMedia': { bucket: string; path: string; video: boolean };
  'account.accidentReport': { incident_id: string; incident_number: string; media: number; phone: string | null; roadside_phone: string | null; report_hours: number; drivable: boolean; anyone_hurt: boolean };
  'account.accidentMore': { added: number };
  'account.profile': AccProfile;
  'account.address': { items: Array<{ id: string; label: string }>; limited?: boolean };
  'account.addressPlace': { place: { id: string; label: string; parts: Record<string, string | null> | null } | null };
  'account.rewards': { rewards: unknown; discounts: unknown[]; game: unknown | null };
  'account.notifications': { items: AccNotice[]; marketing: boolean; marketing_text: string };
  /** REQ-978: an invoice to anyone behind its private link (/pay/invoice/[token]); null: not open */
  'link.invoice': { invoice: null | { number: string; to_name: string; due_on: string | null; lines: { text: string; amount_cents: number }[]; subtotal_cents: number; hst_cents: number; total_cents: number;
    deposit_cents: number; received_cents: number; balance_cents: number; card: boolean; etransfer: string | null; payee: string } };
  'link.pay': {
    state: 'closed' | 'paid' | 'card_off' | 'open'; booking_number?: string; kind?: 'charge' | 'hold' | 'setup'; amount_cents?: number; vehicle_name?: string; pickup_at?: string; return_at?: string;
    what?: string; e_transfer?: { email: string | null; booking_number: string; rental: number; deposit: number; total: number; deposit_card_cents: number; paused: boolean;
      direct_deposit: { account_name: string | null; bank: string | null; institution: string | null; transit: string | null; account: string } | null } | null;
  };
  'link.review': { ok: boolean; first_name?: string; booking_number?: string; vehicle?: string | null; days?: number | null; delivered?: boolean; staff?: string[]; google_url?: string | null; reviewed?: boolean;
    brand: string; public_email: string | null; phone_display: string | null };
  'link.returned': { claim: { number: string; car: string | null; return_at: string; return_place: string | null; status: string; return_state: string | null; can_report: boolean; done: boolean; ticket_line?: boolean;
    claim: { status: 'pending' | 'confirmed' | 'denied'; claimed_at: string; decision_note: string | null } | null } | null; phone_display: string | null };
  'link.returnedPhoto': { bucket: string; path: string };
  'link.returnedDash': import('./renter-views.ts').DashReadAnswer;
  'link.returnedTicket': { ok: boolean };
  'link.version': { found: boolean; open?: boolean; booking_number?: string; name?: string; status?: string; signed_at?: string | null; version_no?: number;
    changes?: Array<{ label: string; before: string; after: string }>; carmacars_sha256?: string; blindspot_sha256?: string | null; terms?: AccTerm[]; consents?: Record<string, string>; statement?: string };
  'link.versionSign': { version_signed: boolean };
  'link.pdfSign': { found: boolean; title?: string; sender?: string; name?: string; expires_at?: string; consent?: string; texts?: Array<{ key: string; label: string }> };
  'link.pdfSignSign': { complete: boolean };
  'link.driver': { valid: boolean; booking_number?: string; signer_name?: string; signed_at?: string | null; open?: boolean; sha?: string; blocks?: AccBlock[];
    statements?: Array<{ code: string; n: number; title: string; text: string }>; terms?: AccTerm[]; consents?: Record<string, string>;
    licence?: { licence: { complete: boolean; missing: string[]; expiry: string | null; expiry_ok: boolean; licence_front?: string | null; licence_back?: string | null; selfie?: string | null }; selfie_required: boolean } | null };
  'link.driverPhoto': { check: string | null };
  'link.driverCheck': { retake: string | null };
  'link.owner': { valid: boolean; legal_name?: string; signer_name?: string; status?: string; docs?: Array<{ key: string; title: string; blocks: AccBlock[] }>; statements?: Array<{ code: string; text: string }>;
    terms?: AccTerm[]; consents?: Record<string, string>; consent?: string; button?: string };
  'link.ownerSign': { next?: string; signed: number; message?: string };
  'link.esign': AccEsign;
  'link.giftCard': { code: string; initial_cents: number; balance_cents: number; kind_label: string; recipient_name: string; from_name: string; message: string | null; rental_text: string | null; expires_at: string | null };
  'link.meet': { state: 'open' | 'not_found' | 'replaced' | 'closed' | 'busy'; first_name?: string; host_first?: string; minutes?: number; has_phone?: boolean; slots?: string[];
    meeting?: { id: string; mode: 'video' | 'phone'; starts_at: string; ends_at: string; join_open: boolean; opens_at: string } | null; media: boolean };
  'link.meetAct': { ok: boolean; error?: string };
  'link.unsubscribe': { valid: boolean; masked_email: string | null; already_unsubscribed: boolean; brand: string; public_email: string | null };
  'link.partner': AccPartner;
  'link.partnerNotify': unknown;
  'link.partnerBank': { last4: string };
  'link.partnerContact': AccPartner['contact'];
}
/** A referral partner's own page: what server_referral_partner_portal returns, the short link, the invoices sent to them, their notification choices and the bank account (last 4 digits only). */
export interface AccPartner {
  partner: { business_name: string; kind: string; status: string; referral_code: string; rate_text: string };
  totals: { referrals: number; accruing_cents: number; pending_cents: number; paid_cents: number };
  rows: Array<{ first_name: string; month: string; status: string; amount_cents: number; paid_on: string | null }>;
  link: string; site: string;
  invoices: Array<{ invoice_number: string; state: string; issued_on: string; due_on: string | null; claim_number: string | null; total_cents: number; balance_cents: number; view_token: string }>;
  notify: unknown;
  bank: { current: { last4: string; holder: string } | null; pending: { last4: string } | null };
  /** REQ-473 (7021) */ contact: { contact_name: string | null; phone: string | null; email: string | null; pending_email: string | null };
}
