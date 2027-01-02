// The mobile API's contract (release 48): every route of /api/m/v1, what it takes and what it gives. One file for both
// sides: the website's route (src/app/api/m/v1) answers from this table, and the native app (apps/carmacars-native)
// builds its typed client from it. Relative imports only, no packages: the app's bundler and both unit test runs read it
// as it is.
//
// The API adds no rule of its own. Each route runs an existing server action or database function as the signed-in
// person (the same accounts as the website), so what a person may read or do is decided where it always was: in the
// database. A new route is added here first; the route file will not compile until it has a handler.
import { arr, bag, bool, num, obj, oneOf, opt, str } from './shape.ts';
import type { MyLocation } from '../live-map/people.ts';
export type { ScreenDoc, SNode } from './screen.ts';
export { SKIN_HEADER } from './screen.ts';
import { OWNER_CARS } from './routes/owner-cars.ts';
import { OWNER_MONEY } from './routes/owner-money.ts';
import { OWNER_DOCS } from './routes/owner-docs.ts';
import { PARTNER } from './routes/partner.ts';
import { OWNER_ACCOUNT } from './routes/owner-account.ts';
import { INVESTOR } from './routes/investor.ts';
import { KIOSK, type KioskResponses } from './routes/kiosk.ts';
import { PREVIEW, type PreviewResponses } from './routes/preview.ts';
export { PREVIEW_KEYS, VIEW_AS_HEADER, type PreviewStart } from './routes/preview.ts';
import { MESSAGES } from './routes/messages.ts';

export const API_PREFIX = '/api/m/v1';
/** Sent by the app with every call ("<app version> <ios|android>"), so the server can tell an app too old to work. */
export const APP_HEADER = 'x-carmacars-app';

// ---------------------------------------------------------------- the envelope
export type ApiOk<T> = { ok: true; data: T };
export type ApiFail = { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };
export type ApiResult<T> = ApiOk<T> | ApiFail;

// ---------------------------------------------------------------- shared values
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const uuid = (what = 'id') => str({ re: UUID, what });
const b64u = (what: string, max = 8000) => str({ min: 1, max, re: /^[A-Za-z0-9_-]+$/, what });

export const TOPICS = ['requests', 'bookings', 'payments', 'handovers', 'messages', 'alerts', 'documents', 'leads', 'visitors'] as const;
export const PORTALS = ['renter', 'owner', 'investor', 'staff', 'field', 'admin'] as const;
export const UPLOAD_KINDS = ['licence_front', 'licence_back', 'selfie', 'coverage_proof'] as const;
/** The field steps the app takes (the website's own list, src/server/actions/field.ts, checks the name again). */
export const FIELD_ACTIONS = ['acknowledge', 'start', 'save_report', 'complete_handover', 'complete_return', 'block_handover', 'move_start', 'move_end', 'late_damage',
  'checklist_save', 'complete_job', 'identity_in_person', 'deposit_offline', 'shift_take', 'shift_drop', 'shift_cancel', 'offer_claim', 'job_take', 'addon_tick'] as const;
export const LEAD_ACTIONS = ['lead_claim', 'lead_unclaim', 'lead_contact', 'lead_log_call', 'lead_outcome', 'lead_handled', 'lead_next', 'lead_phone_ask'] as const;
export const OFFER_READS = ['offer_form', 'offer_preview', 'find_customers'] as const;
export const OFFER_ACTIONS = ['offer_create', 'offer_revise'] as const;
/** REQ-842: which website action a portal button runs: opsAct, adminAct, adminSaveRow, adminPreview, opsRead, or a named one. */
export const PORTAL_KINDS = ['ops', 'admin', 'save', 'preview', 'opsread', 'fn'] as const;

/** What a passkey prompt answers (WebAuthn's JSON form, as the phone's own passkey sheet returns it). */
const passkeyCreated = obj({ id: b64u('the passkey', 1400), response: obj({ clientDataJSON: b64u('the passkey'), attestationObject: b64u('the passkey', 20000) }) });
const passkeyAsserted = obj({ id: b64u('the passkey', 1400), response: obj({ clientDataJSON: b64u('the passkey'), authenticatorData: b64u('the passkey'), signature: b64u('the passkey') }) });

const esignStep = obj({
  kind: oneOf('viewed', 'document_opened', 'initial', 'initial_clear', 'consent', 'geolocation', 'signature', 'full_name'),
  title: opt(str({ max: 160 })), code: opt(str({ max: 60 })), png: opt(str({ max: 600_000, trim: false })), typed: opt(str({ max: 120 })),
  // REQ-186 (5420): the full name typed in its own field, sent with the drawing or as its own step
  fullName: opt(str({ max: 120 })),
  lat: opt(num({ min: -90, max: 90 })), lng: opt(num({ min: -180, max: 180 })), accuracy: opt(num({ min: 0, max: 100_000 }))
});
const photoRef = obj({ bucket: str({ max: 60 }), path: str({ max: 300 }), angle: opt(str({ max: 40 })) });
const location = obj({ lat: num({ min: -90, max: 90 }), lng: num({ min: -180, max: 180 }), accuracy: num({ min: 0, max: 100_000 }), located_at: str({ max: 40 }) });

// ---------------------------------------------------------------- the routes
// The route helpers live in route-def.ts so each slice's own table (routes-*.ts, REQ-844) uses the same ones.
export { type Method, type RouteDef } from './route-def.ts';
import { bare, get, photo, send, type RouteDef } from './route-def.ts';
// REQ-844 slice 1 (renter and public app screens): each screen group keeps its routes in its own file.
import { PAGES_ROUTES, type PagesResponses } from './routes-pages.ts';
import { BOOK_ROUTES, type BookResponses } from './routes-book.ts';
import { RENTER_ROUTES, type RenterResponses } from './routes-renter.ts';
import { ACCOUNT_ROUTES, type AccountResponses } from './routes-account.ts';
import { AUTH_ROUTES, type AuthResponses } from './routes-auth.ts';
// REQ-844 slice 3: portal pages drawn from their own tree (routes-screen.ts)
import { SCREEN_ROUTES, type ScreenResponses } from './routes-screen.ts';

export const ROUTES = {
  // ---- anyone
  config: get('/config', 'public'),
  // REQ-844: what the app's site header, menu, footer and chat button need (src/server/mobile/site.ts)
  site: get('/site', 'public'),
  cars: get('/cars', 'public'),
  'cars.available': send('POST', '/cars/available', obj({ from: str({ re: DAY, what: 'the pickup date' }), to: str({ re: DAY, what: 'the return date' }), tf: opt(str({ re: TIME })), tt: opt(str({ re: TIME })) }), 'public'),
  car: get('/cars/:slug', 'public'),
  // REQ-844: a public page of the site as blocks the app draws natively (src/server/mobile/content.ts; PAGES below)
  content: get('/content/:page', 'public'),
  'content.deal': get('/content/deals/:slug', 'public'),
  // the contact form (the site's submitContact: the same checks, the same lead)
  'contact.send': send('POST', '/contact', obj({ topic: oneOf('car', 'booking', 'dates', 'owner', 'billing', 'other'), name: str({ min: 2, max: 100, what: 'Your name' }),
    email: opt(str({ max: 200 })), phone: opt(str({ max: 30 })), ref: opt(str({ max: 40 })), message: str({ min: 10, max: 2000, what: 'Your message' }), turnstile: opt(str({ max: 4000 })) }), 'public'),
  'car.quote': send('POST', '/cars/:slug/quote', obj({ from: str({ re: DAY, what: 'the pickup date' }), to: str({ re: DAY, what: 'the return date' }), tf: opt(str({ re: TIME })), tt: opt(str({ re: TIME })), options: opt(bag({ maxBytes: 4000 })) }), 'public'),
  // ---- sign-in
  'auth.signIn': send('POST', '/auth/sign-in', obj({ email: str({ min: 3, max: 200, what: 'Your email' }), password: str({ min: 1, max: 200, trim: false, what: 'Your password' }) }), 'public'),
  'auth.refresh': send('POST', '/auth/refresh', obj({ refresh_token: str({ min: 10, max: 6000, trim: false }) }), 'public'),
  'auth.phoneStart': send('POST', '/auth/phone/start', obj({ phone: str({ min: 7, max: 30, what: 'Your mobile number' }), turnstile: opt(str({ max: 4000 })) }), 'public'),
  'auth.phoneVerify': send('POST', '/auth/phone/verify', obj({ phone: str({ min: 7, max: 30 }), code: str({ min: 4, max: 12, what: 'The code' }), name: opt(str({ max: 120 })) }), 'public'),
  'auth.passkeyOptions': bare('POST', '/auth/passkey/options', 'public'),
  'auth.passkeyVerify': send('POST', '/auth/passkey/verify', obj({ challenge_id: uuid('the passkey step'), credential: passkeyAsserted }), 'public'),
  'auth.twoStep': send('POST', '/auth/two-step', obj({ code: str({ min: 6, max: 10, what: 'The code' }) })),
  'auth.signOut': bare('POST', '/auth/sign-out'),
  // ---- the account
  me: get('/me'),
  'me.name': send('POST', '/me/name', obj({ name: str({ min: 2, max: 120, what: 'Your name' }) })),
  'me.passkeys': get('/me/passkeys'),
  'me.passkeyOptions': bare('POST', '/me/passkeys/options'),
  'me.passkeyAdd': send('POST', '/me/passkeys', obj({ challenge_id: uuid('the passkey step'), credential: passkeyCreated, device: opt(str({ max: 60 })) })),
  'me.passkeyRemove': bare('DELETE', '/me/passkeys/:id'),
  'me.deletionAsk': send('POST', '/me/deletion', obj({ reason: opt(str({ max: 500 })) })),
  'me.deletionWithdraw': bare('DELETE', '/me/deletion'),
  'me.pushOn': send('POST', '/me/push', obj({ token: str({ min: 20, max: 4096, trim: false }), platform: oneOf('ios', 'android'), portal: opt(oneOf(...PORTALS)), device: opt(str({ max: 60 })), auto: opt(bool) })),
  'me.pushOff': send('POST', '/me/push/off', obj({ token: str({ min: 20, max: 4096, trim: false }), signout: opt(bool) })),
  'me.pushTest': bare('POST', '/me/push/test'),
  'me.pushTopics': send('PUT', '/me/push/topics', obj({ topics: arr(oneOf(...TOPICS), { max: 20 }) })),
  // r48 (3260): each kind of notification by channel, quiet hours, instant or a summary (?portal= one of the person's portals)
  'me.notifyPrefs': get('/me/notification-preferences'),
  'me.notifyPrefsSave': send('PUT', '/me/notification-preferences', obj({ portal: opt(oneOf('renter', 'owner', 'investor', 'staff', 'admin')),
    type: opt(str({ re: /^[a-z][a-z0-9_]{2,40}$/, what: 'the kind of notification' })), channel: opt(oneOf('push', 'email', 'text')), on: opt(bool),
    quiet_on: opt(bool), quiet_from: opt(num({ int: true, min: 0, max: 1439 })), quiet_until: opt(num({ int: true, min: 0, max: 1439 })),
    cadence: opt(oneOf('instant', 'daily', 'weekly')), all_off: opt(bool), app_instead: opt(bool) })),
  // r48 (3261, 3262): the staff member's My rewards and the owner's Rewards, as the portals show them
  'staff.rewards': get('/staff/rewards'),
  'owner.rewards': get('/owner/rewards'),
  // r48 (3350): Location on the live map, the same door as the site's /api/me/location: whether this person's location is
  // taken now and why; report a position (the app's own, source app), the switch, or the staff electronic monitoring policy
  'me.location': get('/me/location'),
  'me.locationAct': send('POST', '/me/location', obj({ action: oneOf('report', 'prefs', 'policy'), lat: opt(num({ min: -90, max: 90 })), lng: opt(num({ min: -180, max: 180 })),
    accuracy_m: opt(num({ min: 0, max: 100_000 })), at: opt(str({ max: 40 })), sharing_on: opt(bool), version: opt(str({ max: 40 })) })),
  notices: get('/notices'),
  'notices.read': send('POST', '/notices/read', obj({ ids: opt(arr(uuid(), { max: 200 })) })),
  // ---- renter
  trips: get('/trips'),
  trip: get('/trips/:number'),
  'trip.message': send('POST', '/trips/:number/messages', obj({ body: str({ min: 2, max: 4000, what: 'Your message' }) })),
  'request.account': get('/requests/account'),
  'request.submit': send('POST', '/requests', obj({ data: bag({ maxBytes: 60_000 }), requestKey: str({ re: /^[A-Za-z0-9-]{8,100}$/ }), turnstile: opt(str({ max: 4000 })), bookNow: opt(bool) })),
  'trip.offer': send('POST', '/trips/:number/offer', obj({ action: oneOf('approve', 'decline', 'change'), version: opt(num({ int: true, min: 1 })), note: opt(str({ max: 2000 })) })),
  'trip.agreement': get('/trips/:number/agreement'),
  'trip.esign': send('POST', '/trips/:number/esign', obj({ op: oneOf('start', 'send_code', 'check_code', 'step', 'use_saved'), session: opt(uuid('the signing')), channel: opt(oneOf('sms', 'email')),
    code: opt(str({ max: 12 })), step: opt(esignStep), part: opt(oneOf('initials', 'signature')) })),
  'trip.sign': send('POST', '/trips/:number/sign', obj({ typedName: opt(str({ max: 120 })), drawn: opt(str({ max: 600_000, trim: false })), consents: arr(str({ max: 60 }), { max: 10 }),
    sha: str({ re: /^[0-9a-f]{64}$/i, what: 'the agreement' }), companionSha: opt(str({ re: /^[0-9a-f]{64}$/i })), session: opt(uuid('the signing')), drawnPath: opt(str({ max: 200 })) })),
  'trip.payStart': bare('POST', '/trips/:number/payment'),
  'trip.payFinish': send('POST', '/trips/:number/payment/finish', obj({ intentId: str({ min: 3, max: 200 }) })),
  // REQ-1107: How you pay (credit card, debit card, e-Transfer)
  'trip.payChoose': send('POST', '/trips/:number/payment/method', obj({ method: oneOf('credit', 'debit', 'e_transfer'), to_plan: opt(bool), shown_total_cents: opt(num({ min: 0, max: 1_000_000_000 })) })),
  'trip.upload': send('POST', '/trips/:number/uploads', obj({ kind: oneOf(...UPLOAD_KINDS), driverId: opt(uuid('the driver')), contentType: oneOf('image/jpeg', 'image/png', 'application/pdf'), size: num({ int: true, min: 1, max: 20_000_000 }) })),
  // REQ-1047: `later` saves the upload without the licence read; the app then asks upload.check without waiting on it
  'upload.confirm': send('POST', '/uploads/confirm', obj({ ticket: str({ min: 10, max: 4000, trim: false }), details: opt(bag({ maxBytes: 4000 })), later: opt(bool) })),
  'upload.check': send('POST', '/uploads/check', obj({ ticket: str({ min: 10, max: 4000, trim: false }) })),
  'trip.licence': send('POST', '/trips/:number/licence', obj({ licence_number: str({ min: 3, max: 40, what: 'The licence number' }), licence_class: str({ min: 1, max: 20 }), licence_issuer: str({ min: 2, max: 100 }), licence_expiry: str({ re: DAY, what: 'The expiry date' }) })),
  'trip.checkinPhoto': photo('/trips/:number/checkin/photos'),
  'trip.checkin': send('POST', '/trips/:number/checkin', obj({ at: opt(str({ max: 40 })), odometer_km: opt(str({ max: 12 })), fuel_pct: opt(str({ max: 6 })), note: opt(str({ max: 2000 })),
    photos: arr(photoRef, { max: 40 }), reading: opt(bag({ maxBytes: 8000 })), reused: opt(bool), save_key: opt(str({ max: 60 })) })),
  // REQ-1433: the car's last check-out, to accept as the check-in (preview first, then the copy)
  'trip.checkinPrevious': send('POST', '/trips/:number/checkin-previous', obj({ preview: opt(bool) })),
  'trip.returnPhoto': photo('/trips/:number/return/photos'),
  'trip.return': send('POST', '/trips/:number/return', obj({ returned_at: opt(str({ max: 40 })), odometer_km: opt(str({ max: 12 })), fuel_pct: opt(str({ max: 6 })), note: opt(str({ max: 1000 })),
    photos: arr(photoRef, { max: 30 }), reading: opt(bag({ maxBytes: 8000 })) })),
  'trip.extendPreview': send('POST', '/trips/:number/extension/preview', obj({ newReturn: str({ min: 10, max: 40, what: 'The new return time' }) })),
  'trip.extend': send('POST', '/trips/:number/extension', obj({ newReturn: str({ min: 10, max: 40, what: 'The new return time' }), note: opt(str({ max: 1000 })) })),
  'trip.extendPay': bare('POST', '/trips/:number/extension/:id/pay'),
  // REQ-777: a short-lived link that opens the booking's Apple Wallet pass on the phone; fails when Wallet is not set up
  'trip.wallet': bare('POST', '/trips/:number/wallet'),
  // REQ-1122: Android's "Add to Google Wallet" (the site's /account/bookings/:number/google-wallet)
  'trip.googleWallet': bare('POST', '/trips/:number/google-wallet'),
  // REQ-780: the Rewards stamp card and the owner's earnings pass, as five minute links
  'me.rewardsWallet': bare('POST', '/me/rewards-wallet'),
  'owner.wallet': bare('POST', '/owner/wallet'),
  // REQ-1179/1180: the Sales commissions, Admin, incident and tracker passes, as a five minute link
  // REQ-1180: people who use trackers without renting: their trackers, and adding one by serial + the last 6 of the IMEI
  'tracker.view': get('/tracker'),
  // REQ-1191: the push token of a running Live Activity (so the server can update it while the app is closed)
  'live.token': send('POST', '/live/token', obj({ kind: oneOf('trip', 'work'), activity: str({ min: 1, max: 80 }), token: str({ min: 20, max: 255, re: /^[0-9a-f]+$/i }) })),
  // REQ-1191: the phone's push-to-start token (iOS 17.2), so the server can start a trip or work activity while the app is closed
  'live.start': send('POST', '/live/start', obj({ token: str({ min: 20, max: 255, re: /^[0-9a-f]+$/i }) })),
  'tracker.join': send('POST', '/tracker/devices', obj({ serial: str({ min: 3, max: 64, what: 'The serial number' }), imei6: str({ min: 6, max: 6, re: /^\d{6}$/, what: 'The last 6 digits of the IMEI' }), label: opt(str({ max: 40 })), referral: opt(str({ max: 24 })) })),
  'me.pass': send('POST', '/me/pass', obj({ kind: str({ min: 3, max: 20, what: 'The pass' }) })),
  'trip.cancelPreview': get('/trips/:number/cancellation'),
  'trip.cancel': send('POST', '/trips/:number/cancellation', obj({ typed: str({ min: 1, max: 40 }) })),
  // ---- field staff
  'field.today': get('/field/today'),
  'field.jobs': get('/field/jobs'),
  'field.job': get('/field/jobs/:id'),
  'field.shifts': get('/field/shifts'),
  'field.act': send('POST', '/field/act', obj({ action: oneOf(...FIELD_ACTIONS), p: bag() })),
  'field.clock': send('POST', '/field/clock', obj({ what: oneOf('in', 'out'), note: opt(str({ max: 500 })), loc: opt(location), reason: opt(str({ max: 300 })), openReasons: opt(bag({ maxBytes: 4000 })) })),
  'field.photo': photo('/field/jobs/:id/photos'),
  // ---- sales
  'sales.leads': get('/sales/leads'),
  'sales.lead': get('/sales/leads/:id'),
  'sales.leadAct': send('POST', '/sales/leads/act', obj({ action: oneOf(...LEAD_ACTIONS), p: bag({ maxBytes: 8000 }) })),
  'sales.phoneButtons': get('/sales/phone'),
  'sales.phone': send('POST', '/sales/phone', obj({ action: oneOf('phone_call', 'phone_compose'), number: str({ min: 5, max: 40, what: 'The number' }), body: opt(str({ max: 1600 })),
    booking_number: opt(str({ max: 20 })), name: opt(str({ max: 120 })), key: opt(str({ max: 64 })) })),
  'sales.offerRead': send('POST', '/sales/offers/read', obj({ what: oneOf(...OFFER_READS), p: bag({ maxBytes: 20_000 }) })),
  'sales.offer': send('POST', '/sales/offers', obj({ action: oneOf(...OFFER_ACTIONS), p: bag({ maxBytes: 60_000 }) })),
  // ---- portal pages (REQ-842): a button of a portal page runs the website's own action (the page itself: the screen route)
  'portal.act': send('POST', '/portal/act', obj({ kind: oneOf(...PORTAL_KINDS), action: str({ re: /^[a-z_][a-zA-Z0-9_.]{1,60}$/, what: 'the step' }), p: opt(bag({ maxBytes: 1_400_000 })),
    key: opt(str({ max: 200 })), extra: opt(bag({ maxBytes: 4000 })) })),
  // REQ-844: a portal button that sends a file (a form: action, p as JSON, the files; src/server/mobile/portal/upload.ts)
  'portal.upload': photo('/portal/upload'),
  // ---- owner
  // REQ-1123: the home and lock screen widgets and the trip's Live Activity (server/mobile/glance.ts)
  glance: get('/glance'),
  'owner.home': get('/owner'),
  'owner.bookings': get('/owner/bookings'),
  'owner.statement': get('/owner/statements/:id'),
  ...PAGES_ROUTES,
  ...BOOK_ROUTES,
  ...RENTER_ROUTES,
  ...ACCOUNT_ROUTES,
  ...AUTH_ROUTES,
  ...SCREEN_ROUTES,
  // ---- slice 4 (REQ-844): each area keeps its routes in routes/<area>.ts
  ...OWNER_CARS,
  ...OWNER_MONEY,
  ...OWNER_DOCS,
  ...PARTNER,
  ...MESSAGES,
  ...OWNER_ACCOUNT,
  ...INVESTOR,
  ...PREVIEW,
  ...KIOSK
} as const satisfies Record<string, RouteDef<never> | RouteDef<unknown>>;

export type RouteId = keyof typeof ROUTES;
export type BodyOf<I extends RouteId> = (typeof ROUTES)[I] extends RouteDef<infer B> ? B : undefined;
export const ROUTE_IDS = Object.keys(ROUTES) as RouteId[];

/** The route's address with its parameters filled in ("/trips/CC-1042"). */
export function routePath(id: RouteId, params: Record<string, string> = {}): string {
  return (ROUTES[id] as RouteDef).path.replace(/:([a-z]+)/g, (_, k: string) => {
    const v = params[k];
    if (!v) throw new Error(`Missing ${k} for ${id}`);
    return encodeURIComponent(v);
  });
}

/** Which route a request is for. Path segments after /api/m/v1, already decoded. Null: no such route. */
export function matchRoute(method: string, segments: readonly string[]): { id: RouteId; params: Record<string, string> } | null {
  const m = method.toUpperCase();
  for (const id of ROUTE_IDS) {
    const def = ROUTES[id] as RouteDef;
    if (def.method !== m) continue;
    const want = def.path.split('/').filter(Boolean);
    if (want.length !== segments.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < want.length; i++) {
      const w = want[i]!; const s = segments[i]!;
      if (w.startsWith(':')) { if (!s || s.length > 200) { ok = false; break; } params[w.slice(1)] = s; }
      else if (w !== s) { ok = false; break; }
    }
    if (ok) return { id, params };
  }
  return null;
}

/** "Bearer <token>" from the Authorization header, or null. */
export function bearerOf(header: string | null | undefined): string | null {
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,6000})$/i.exec((header ?? '').trim());
  return m ? m[1]! : null;
}

// ---------------------------------------------------------------- what comes back
export interface MobileUser { id: string; email: string; phone: string | null }
export interface MobileSession { access_token: string; refresh_token: string; expires_at: number; user: MobileUser }
export type Portal = (typeof PORTALS)[number];
export interface Roles { admin: boolean; va: 'finance' | 'fleet' | 'cs' | 'sales' | null; va_functions?: string[]; field: boolean; owner: boolean; renter: boolean; investor: boolean; staff: boolean;
  two_step_required: boolean; name: string | null; greeting?: string | null; onboarding_locked?: boolean; academy_locked?: boolean; agreement_locked?: boolean; inactive_locked?: boolean;
  /** 5201 (REQ-131): a manager opens My team */ manager?: boolean;
  /** REQ-1180: an account with trackers and no rental needed (Trackers in the app) */ tracker_client?: boolean }
/** REQ-1180: a tracker customer's trackers (public.server_tracker_customer_view); null devices before the first one is added */
export interface TrackerCustomerView { customer: boolean; devices: Array<{ id: string; name: string; status: string; reported_at: string | null; lat: number | null; lng: number | null; battery_pct: number | null; power_on: boolean | null; ignition_on: boolean | null }>; points: number | null; trips: TrackerTrip[]; alerts: TrackerAlert[] }
export interface TrackerTrip { device: string; started_at: string; ended_at: string; km: number; max_speed_kmh: number | null }
export interface TrackerAlert { device: string; at: string; kind: 'speeding' | 'battery_low' | 'unplugged' | 'offline'; title: string; detail: string | null }
export interface Deletion { allowed: boolean; request: { status: 'open' | 'done' | 'withdrawn'; requested_at: string; closed_at: string | null } | null }
export interface PushState { enabled: boolean; role: Portal; topics: string[]; defaults: string[]; chosen: boolean; this_device: boolean | null; devices: Array<{ id: string; device: string; created_at: string; this: boolean }> }
export interface Me { user: MobileUser; aal: 'aal1' | 'aal2'; roles: Roles; needs_two_step: boolean; deletion: Deletion | null; push: PushState | null; push_available: boolean }
export interface AppConfig {
  site_url: string; brand: string; phone: string | null; email: string | null;
  payments: 'airwallex' | 'fake' | 'off';
  phone_sign_in: { enabled: boolean; us_allowed: boolean; code_length: number };
  passkeys: { rp_id: string }; push: boolean; wallet: boolean; turnstile: 'cloudflare' | 'fake' | 'off';
  /** REQ-1122: Apple Pay (its merchant ID) and Google Pay in the app's card sheet, once each is set up; else card only */
  card_wallets?: { apple: string | null; google: boolean };
  /** The oldest app build that still works with this server; an older app shows "Update the app". */
  min_app_version: string;
  /** REQ-845: the car that drives in on pull to refresh: a real car's side cutout (the site's drive-off art), null when none is made yet */
  mover?: { url: string; width: number; height: number; facing: 'left' | 'right' } | null;
  /** REQ-1002: every car that can drive in (up to 12 side cutouts of the fleet); the app shows the next one on each pull */
  movers?: Array<{ url: string; width: number; height: number; facing: 'left' | 'right' }>;
  rules: { min_age: number; max_days: number; notice_minutes: number; licence_classes: string[] };
  airports: Array<{ code: string; name: string }>;
  /** REQ-844: live updates of portal pages through the website's Realtime socket (both values are public, as in every
   *  browser). null: the app reads changes every 2 seconds instead. */
  realtime?: { url: string; key: string } | null;
}
/** REQ-1039: a section's scene for the phone app (web/src/lib/slot-cars.ts appScene): the plate, then each spot with where it
 *  stands (percent of the frame) and its cars. */
export interface AppScene { plate: string; width: number; height: number; mode: 'fade' | 'drive' | 'parade'; dir: -1 | 1; step: number; fade: number;
  spots: Array<{ left: number; width: number; bottom: number; cars: Array<{ url: string; width: number; height: number; mirror: boolean }> }> }
export interface Photo { url: string; alt?: string | null; width?: number | null; height?: number | null;
  /** REQ-1039: the fleet's own cars as cutouts on the section's plate, as the site's home (SlotCars); the app draws it in place of url */
  scene?: AppScene | null }
export interface CarCard {
  vehicle_id: string; slug: string; year: number | null; make: string; model: string; trim?: string | null; classes: string[]; seats: number | null; transmission: string | null; fuel: string | null;
  colour?: string | null; daily_rate_cents: number; cover: Photo | null; insurance_included?: boolean;
}
export interface Available { vehicle_id: string; slug: string; daily_rate_cents: number; billable_days: number; rental_charge_cents: number; subtotal_cents: number; hst_cents: number; total_cents: number; deposit_cents: number }
export interface Fleet { cars: CarCard[]; classes: Array<{ code: string; label: string }> }
export interface CarPage { car: Record<string, unknown> & { vehicle_id: string; slug: string; make: string; model: string; year?: number | null }; photos: Photo[]; places: { owner_location: boolean; area: string | null } | null;
  unavailable: Array<{ unavailable_from: string; unavailable_to: string }>; addons: unknown }
export interface PasskeyOptions { challenge_id: string; challenge: string; rp_id: string; rp_name: string; user?: { id: string; name: string; display_name: string }; exclude?: string[] }
export interface PasskeyRow { id: string; device: string | null; created_at: string; last_used_at: string | null }
export interface StartedPayment { provider: 'airwallex' | 'fake' | 'off'; intentId: string; clientSecret: string; amountCents: number; legalName: string; coverageNetwork: { brand: string; label: string } | null }
export interface UploadSlot { url: string; headers: Record<string, string>; ticket: string }
export interface EsignView {
  id: string; signer_name: string; channels: Array<{ channel: 'sms' | 'email'; to: string }>; code_sent_to: string | null; verified: boolean; viewed: boolean; code_required: boolean;
  required_initials: string[]; required_consents: string[]; initials: string[]; consents: string[]; signature: 'drawn' | 'typed' | null; signed: boolean; ready: boolean;
  default_channel?: 'sms' | 'email' | null; devCode?: string; path?: string;
  kept?: { full_name: string | null; signature_png: string | null; initials_png: string | null } | null;
}
export type AgreementBlock = { t: 'title' | 'h2' | 'h3' | 'p' | 'ul' | 'ol' | 'table' | 'signatures' | 'initials'; text?: string; items?: string[]; head?: string[]; rows?: unknown[]; kv?: boolean };
export interface AgreementView { sha: string; companionSha: string | null; status: string; blocks: AgreementBlock[]; consents: Array<{ code: string; title: string; text: string }>;
  esignConsents: Record<string, string>; statement: string; legalName: string; documentId: string;
  /** the key terms the signer initials, by the code the signing session asks for */
  terms: Array<{ code: string; title: string; text: string }> }

// ---------------------------------------------------------------- public pages (REQ-844)
/** The public pages the app draws from blocks, by the site's path (without the slash). */
export const PAGES = ['home', 'how-it-works', 'faq', 'contact', 'about', 'requirements', 'delivery', 'list-your-car', 'deals', 'airport-car-rental', 'careers', 'guides',
  'terms', 'privacy', 'cancellation-policy'] as const;
export type PageId = (typeof PAGES)[number];
/** A link inside a page: a path of the site; the app opens its own screen for it, or the site's page. */
export interface PageLink { label: string; to: string; note?: string }
/** Text with links in it, as the site's sentences hold links: plain runs and links in order. */
export type Rich = string | Array<string | PageLink>;
export type PageBlock =
  | { t: 'h'; text: string; level?: 2 | 3 }
  | { t: 'p'; text: Rich; tone?: 'lead' | 'small' | 'muted' }
  // dots: the site's plain bullets (legal text); the default is its ticks
  | { t: 'list'; items: string[]; ordered?: boolean; title?: string; dots?: boolean }
  | { t: 'facts'; rows: Array<[string, Rich]>; title?: string; dark?: boolean }
  | { t: 'steps'; items: Array<{ title: string; body: string; who?: string; detail?: { title: string; items: string[] } }> }
  | { t: 'faq'; title?: string; items: Array<{ question: string; answer: string }> }
  // a data table as on the site: a head row, then the rows; wide tables scroll sideways
  | { t: 'table'; head: string[]; rows: Rich[][]; caption?: string }
  | { t: 'options'; items: Array<{ title: string; body: string }> }
  // go: one link with an arrow ("The full walkthrough"); plain items are the site's link list, "name: note"
  | { t: 'links'; title?: string; items: PageLink[]; chips?: boolean; go?: boolean }
  | { t: 'cta'; title?: string; body?: string; label: string; to: string; tone?: 'red' | 'dark'; second?: PageLink }
  | { t: 'band'; title: string; body: string; photo: Photo | null; facts?: Array<[string, string]>; note?: string; link?: PageLink; tone?: 'dark' | 'red' }
  | { t: 'alert'; title: string; body: Rich; tone: 'bad' | 'ok' | 'warn' }
  | { t: 'contact'; items: Array<{ kind: 'call' | 'whatsapp' | 'email' | 'roadside'; label: string; value: string; href: string }> }
  // google: the site's "Reviews from Google" part (components/Reviews.tsx), with its honest empty state
  | { t: 'reviews'; items: Array<{ rating: number; title: string | null; body: string | null; by: string | null; meta: string; reply: string | null }>; empty: string; emptyTitle?: string;
      google?: { source: string; emptyTitle: string; empty: string; foot: string; link: PageLink | null } }
  | { t: 'cars'; title?: string; lead?: string; limit?: number }
  | { t: 'search' }
  // reply: the reply time the sent note names; email: the owners' address under the owner form
  | { t: 'form'; form: 'contact' | 'owner'; reply?: string; email?: string }
  // REQ-844 wave 3 (pages): a place an in-page link ("#id") scrolls to, and the site's in-page section links (requirements,
  // legal pages, FAQ topics), with plain links under them (the legal pages' other pages)
  // the breadcrumbs, drawn in the page's head (first block)
  | { t: 'crumbs'; items: Array<{ label: string; to?: string }> }
  | { t: 'anchor'; id: string }
  | { t: 'nav'; items: Array<{ label: string; id: string }>; plain?: PageLink[]; note?: string }
  // two big numbers side by side (requirements: "If the car is damaged")
  | { t: 'twofacts'; items: Array<{ n: string; title: string; body: string }> }
  // the phone's sticky action at the foot of the screen (features/seo/kit/Kit.tsx KitSticky)
  | { t: 'sticky'; title: string; sub?: string; label: string; to: string }
  // the guides list: a kicker, a title and a line each
  | { t: 'articles'; items: Array<{ kicker?: string; title: string; body: string; meta?: string; to: string }> }
  // the FAQ's "Search the answers" box: narrows every faq block of the page as you type
  // count: the line under the box, "{n} answer{s}"
  | { t: 'faqSearch'; label: string; placeholder: string; count: string; none: string; noneBody: Rich }
  // List your car's earnings calculator: the page's numbers (public.owner_calc_data); the maths is features/owner/earnings.ts
  | { t: 'earnings'; data: import('../owner/earnings.ts').CalcData | null }
  // ---- group A blocks
  // REQ-844 slice 1 (pages A): the search page kit (seo/kit/Kit.tsx) and the data board of REQ-815 (seo/Depth.tsx, seo/viz/Viz.tsx).
  // seoCars: the page's own cars (a landing page's matching cars, the cars ready to book), with "Request this exact car"
  | { t: 'seoCars'; title: string; lead?: string; ready?: string; cars: CarCard[]; request?: { title: string; body: string; label: string; to: string }; more?: PageLink }
  // the trust band: an icon (features/design/seo-kit.ts) and a line each
  | { t: 'trust'; items: Array<{ icon: string; text: string }> }
  | { t: 'prices'; kicker?: string; title: string; lead?: string; cards: Array<{ tag?: string; forWhom: string; amount: string; per?: string; points: string[]; best?: boolean }>; fine?: string }
  // the data board: "At a glance" (a score dial and key stat tiles), then a card per section, then the sources
  | { t: 'board'; kicker?: string; title?: string; lead?: string; glance?: Array<{ value: string; unit?: string; label: string; icon: string; meter?: number }>;
      gauge?: { value: number; max: number; label: string } | null; sources?: Array<[string, string]>;
      cards: Array<{ id: string; heading: string; pre?: string; icon: string; gauge?: { value: number; max: number; label: string };
        stats?: Array<{ value: string; unit?: string; label: string; icon: string; meter?: number }>; specs?: Array<[string, string]>;
        chart?: { caption: string; bars: Array<{ label: string; value: number; text: string; best?: boolean }>; max: number; years: boolean };
        swatches?: Array<{ name: string; code?: string; colour: string | null }>; timeline?: Array<{ when?: string; title: string; sub?: string; to?: string }>;
        table?: { head: string[]; rows: string[][] }; tableBelow?: boolean; lead?: string; more?: string[]; links?: PageLink[]; luggage?: { litres: number; name: string } }> }
  // compare up to 4 cars: the fleet's values by row; the app picks the cars of its own compare list (on the device)
  | { t: 'compare'; rows: string[]; cars: Array<{ slug: string; name: string; sub: string; values: string[] }>; empty: string }
  // ---- end group A
  // ---- group B blocks
  // REQ-844 slice 1 pages B (web/src/server/mobile/content-seo-b.ts builds them; src/ui/pagesb draws them)
  | { t: 'b-buttons'; items: Array<PageLink & { primary?: boolean }> }
  | { t: 'b-head'; kicker?: string; title: string; lead?: string }
  | { t: 'b-trust'; items: string[] }
  | { t: 'b-tiles'; items: Array<{ title: string; text?: string; to?: string; points?: string[] }> }
  | { t: 'b-prices'; cards: Array<{ tag?: string; forWhom: string; amount: string; per?: string; points: string[]; best?: boolean }>; fine?: string }
  | { t: 'b-stats'; items: Array<{ value: string; unit?: string; label: string }> }
  | { t: 'b-box'; title: string; body: string; link?: PageLink }
  | { t: 'b-photo'; photo: Photo; caption?: string }
  | { t: 'b-depth'; glance: Array<{ value: string; unit?: string; label: string }>; gauge?: { value: number; max: number; label: string } | null; sections: import('./routes-pages.ts').BDepthSection[]; attributions: string[] }
  | { t: 'b-promo'; title: string; lead: string; link: PageLink; cards: Array<{ title: string; line: string; fact: string | null; to: string; go: string; feature?: boolean }> }
  | { t: 'b-form'; form: import('./routes-pages.ts').BForm }
  | { t: 'b-cards'; rows: import('./routes-pages.ts').BCardRow[] }
  | { t: 'b-gift'; facts: import('./routes-pages.ts').BGiftFacts; today: string; signedIn: boolean }
  // ---- end group B
  ;
export interface PageDoc { page: string; title: string; /** the home hero's logo, drawn in (the site's LineDraw) */ logo?: boolean; eyebrow?: string; h1: string; lead?: string; hero?: Photo | null; /** the site hero's buttons (KitCta): the first is the red one */ actions?: Array<PageLink & { primary?: boolean }>; dark?: boolean; blocks: PageBlock[]; updated?: string | null }

/** What each route answers with; a route not listed answers with whatever its server action returns. */
export interface Responses extends PagesResponses, BookResponses, RenterResponses, AccountResponses, AuthResponses, ScreenResponses, PreviewResponses, KioskResponses {
  config: AppConfig; cars: Fleet; glance: import('../glance/model.ts').GlanceView; 'cars.available': Available[]; car: CarPage; content: PageDoc; 'content.deal': PageDoc; 'contact.send': { leadId: string };
  'auth.signIn': MobileSession; 'auth.refresh': MobileSession; 'auth.phoneStart': { phone: string; display: string }; 'auth.phoneVerify': MobileSession & { needs_name?: boolean };
  'auth.passkeyOptions': PasskeyOptions; 'auth.passkeyVerify': MobileSession; 'auth.twoStep': MobileSession;
  me: Me; 'me.passkeys': PasskeyRow[]; 'me.passkeyOptions': PasskeyOptions; 'me.passkeyAdd': PasskeyRow[]; 'me.passkeyRemove': PasskeyRow[];
  'me.location': MyLocation; 'me.locationAct': MyLocation & { stored?: boolean };
  'me.deletionAsk': Deletion; 'me.deletionWithdraw': Deletion; 'me.pushOn': PushState; 'me.pushOff': PushState; 'me.pushTopics': PushState; 'me.pushTest': { queued: number };
  'trip.wallet': { url: string }; 'trip.googleWallet': { url: string }; 'me.rewardsWallet': { url: string }; 'owner.wallet': { url: string }; 'me.pass': { url: string }; 'tracker.view': TrackerCustomerView; 'tracker.join': { device_id: string }; 'live.token': { ok: true }; 'live.start': { ok: true }; 'trip.payStart': StartedPayment; 'trip.upload': UploadSlot; 'trip.agreement': AgreementView; 'trip.esign': EsignView;
  'trip.checkinPhoto': { bucket: string; path: string }; 'trip.returnPhoto': { bucket: string; path: string }; 'trip.checkin': { status: string; reason?: string }; 'trip.checkinPrevious': { held?: 'review' | 'applied'; completed_at?: string; odometer_km?: number | null; fuel_pct?: number | null; items?: Array<{ i: number; ok: boolean; url?: string | null }>; photos?: Array<{ bucket: string; path: string; angle: string | null }> }; 'trip.return': { status: string }; 'field.photo': { key: string; problems?: string[] };
}
export type ResponseOf<I extends RouteId> = I extends keyof Responses ? Responses[I] : unknown;

/** Compares "1.4.0" style versions: negative when a is older than b. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) { const d = (x![i] ?? 0) - (y![i] ?? 0); if (d) return d; }
  return 0;
}

/** REQ-844: the site's header and footer facts for the app (the link lists are web/src/features/site-pages/nav.ts). */
export interface SiteShell {
  brand: string; tagline: string | null; city: string; area: string;
  phone: string | null; phone_display: string | null; whatsapp: string | null; email: string | null;
  /** opening hours and the reply promise, as one line */ hours: string; address: string | null;
  socials: Array<{ label: string; url: string }>; careers: boolean; tracker: boolean;
  uses: Array<{ name: string; path: string }>; places: Array<{ name: string; path: string }>;
  hubs: { places: Array<{ name: string; path: string }>; services: Array<{ name: string; path: string }>; makes: Array<{ name: string; path: string }>; models: Array<{ name: string; path: string }> };
  accident: { title: string; sub: string; link: string; href: string };
}
export interface Responses { site: SiteShell }
