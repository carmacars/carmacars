// REQ-844 slice 1: the mobile API routes for the renter's booking pages. Handlers: web/src/server/mobile/handlers-renter.ts.
// Each read answers with what the site's own page reads (and the words it builds from it); each write calls the server
// action the site's page calls. The views' types are in renter-views.ts (no imports, shared with the app).
import { arr, bag, bool, num, obj, oneOf, opt, str } from './shape.ts';
import { bare, get, photo, send } from './route-def.ts';
import { EXTEND_OPTIONS } from './renter-views.ts';
import type { DashReadAnswer, GiftState, PickupPageView, VerifyView } from './renter-views.ts';
import type { AccidentView, AddonPayView, ExtendOutcome, BookingView, CancelView, ChangeView, CheckinVisitView, CheckoutView, ExtendView, HomeView, OfferView, ReportView, ReviewView, RideshareView, TipView, WalkView } from './renter-views.ts';
import type { EsignView } from './contract.ts';

const PLATFORMS = ['uber', 'lyft', 'doordash', 'uber_eats', 'instacart', 'other'] as const;
const INSTANT = str({ min: 10, max: 40, what: 'The time' });
const esignStep = obj({ kind: oneOf('viewed', 'initial', 'consent', 'geolocation', 'signature', 'full_name'), code: opt(str({ max: 60 })), typed: opt(str({ max: 10 })),
  png: opt(str({ max: 600_000, trim: false })), fullName: opt(str({ max: 120 })), lat: opt(num({ min: -90, max: 90 })), lng: opt(num({ min: -180, max: 180 })), accuracy: opt(num({ min: 0, max: 100_000 })) });

export const RENTER_ROUTES = {
  // ---- reads: one per page of the site
  'renter.home': get('/renter/home'),
  'renter.booking': get('/renter/trips/:number'),
  'renter.offer': get('/renter/trips/:number/offer'),
  'renter.cancel': get('/renter/trips/:number/cancel'),
  'renter.change': get('/renter/trips/:number/change'),
  'renter.extend': get('/renter/trips/:number/extend'),
  'renter.checkout': get('/renter/trips/:number/checkout'),
  'renter.tip': get('/renter/trips/:number/tip'),
  'renter.accident': get('/renter/trips/:number/accident-card'),
  'renter.review': get('/renter/trips/:number/review'),
  'renter.rideshare': get('/renter/trips/:number/rideshare'),
  'renter.walkthrough': get('/renter/trips/:number/walkthrough'),
  'renter.report': get('/renter/trips/:number/condition-report'),
  'renter.checkinVisit': get('/renter/trips/:number/check-in'),
  'renter.addonPay': get('/renter/trips/:number/addons-pay'),
  'renter.verify': get('/renter/trips/:number/verify'),
  // "Return the car yourself" (the site's /returned page): the booking's return link, whose page says what applies now
  'renter.returnLink': get('/renter/trips/:number/return-link'),
  // ---- writes: the site's server actions
  'renter.withdraw': bare('POST', '/renter/trips/:number/withdraw'),
  'renter.reopen': send('POST', '/renter/trips/:number/reopen', obj({ pickup: opt(INSTANT) })),
  'renter.changePreview': send('POST', '/renter/trips/:number/change/preview', obj({ pickup_at: INSTANT, return_at: INSTANT })),
  'renter.changeAsk': send('POST', '/renter/trips/:number/change', obj({ pickup_at: INSTANT, return_at: INSTANT, note: opt(str({ max: 500 })) })),
  'renter.changeWithdraw': bare('POST', '/renter/trips/:number/change/:id/withdraw'),
  'renter.changeEsign': send('POST', '/renter/trips/:number/change/:id/esign', obj({ op: oneOf('start', 'send_code', 'check_code', 'step'), session: opt(str({ max: 60 })), channel: opt(oneOf('sms', 'email')),
    code: opt(str({ max: 12 })), step: opt(esignStep) })),
  'renter.changeAccept': send('POST', '/renter/trips/:number/change/:id/accept', obj({ agree: bool, stamp: str({ max: 200 }), session: str({ min: 10, max: 60 }), drawnPath: opt(str({ max: 200 })) })),
  'renter.changePay': bare('POST', '/renter/trips/:number/change/:id/pay'),
  'renter.changeDecline': send('POST', '/renter/trips/:number/change/:id/decline', obj({ reason: opt(str({ max: 500 })) })),
  // one tap on an extension offer (the site's ExtendOffers): paid with the card on file, a request, or the pay link
  'renter.extendOption': send('POST', '/renter/trips/:number/extension/option', obj({ option: oneOf(...EXTEND_OPTIONS) })),
  'renter.extendLink': bare('POST', '/renter/trips/:number/extension/:id/link'),
  // an extension that is not paid yet is taken back, and another length can be chosen
  'renter.extendWithdraw': bare('POST', '/renter/trips/:number/extension/:id/withdraw'),
  'renter.balancePay': bare('POST', '/renter/trips/:number/balance'),
  'renter.laterPay': bare('POST', '/renter/trips/:number/later'),
  'renter.tipAdd': send('POST', '/renter/trips/:number/tip', obj({ cents: num({ int: true, min: 100, max: 1_000_000 }), percent: opt(num({ int: true, min: 0, max: 10_000 })), source: oneOf('checkout', 'receipt', 'link') })),
  'renter.reviewHelper': send('POST', '/renter/trips/:number/review/helper', obj({ act: oneOf('opened', 'copied', 'google', 'reviewed', 'unhappy') })),
  'renter.reviewSend': send('POST', '/renter/trips/:number/review', obj({ rating: num({ int: true, min: 0, max: 5 }), title: opt(str({ max: 120 })), body: opt(str({ max: 2000 })), consent: bool })),
  'renter.rideshareMake': send('POST', '/renter/trips/:number/rideshare', obj({ platforms: arr(oneOf(...PLATFORMS), { max: 6 }), other: opt(str({ max: 80 })) })),
  'renter.walkGot': send('POST', '/renter/trips/:number/walkthrough', obj({ step: str({ min: 2, max: 40 }) })),
  'renter.checkinBook': send('POST', '/renter/trips/:number/check-in', obj({ slot_at: opt(INSTANT), place: opt(oneOf('office', 'request')), note: opt(str({ max: 500 })), cancel: opt(bool) })),
  'renter.infoReply': send('POST', '/renter/trips/:number/questions/:id', obj({ body: str({ min: 1, max: 2000, what: 'Your answer' }) })),
  // "Got it" on the notice of earlier requests found by the account's email (the site's LinkedNotice)
  'renter.linkedSeen': bare('POST', '/renter/linked/seen'),
  // REQ-1420: nothing left to send: the request turns into an offer now, for the renter to approve
  'renter.bookNow': bare('POST', '/renter/trips/:number/book-now'),
  'renter.requestNote': send('POST', '/renter/trips/:number/notes', obj({ body: str({ min: 1, max: 1000, what: 'Your note' }) })),
  // the booking page's forms (wave 2): Change my protection and its proof upload, Add an add-on, a driver's new signing link,
  // the secondary contact, the agreement's details; the verify page's licence read and card coverage; Sign and pay's gift cards
  'renter.protection': send('POST', '/renter/trips/:number/protection', obj({ to: opt(num({ int: true, min: 1, max: 3 })), withdraw: opt(bool), reason: opt(str({ max: 500 })), card: opt(str({ max: 40 })),
    card_ack: opt(bool), opcf27_ack: opt(bool), insurer_name: opt(str({ max: 120 })), policy_number: opt(str({ max: 60 })), policy_expiry: opt(str({ max: 10 })), ticket: opt(str({ max: 4000, trim: false })) })),
  'renter.protectionProof': send('POST', '/renter/trips/:number/protection/proof', obj({ contentType: oneOf('image/jpeg', 'application/pdf'), size: num({ int: true, min: 1, max: 20_000_000 }) })),
  'renter.addonAdd': send('POST', '/renter/trips/:number/addons', obj({ code: str({ min: 1, max: 60 }), quantity: opt(num({ int: true, min: 1, max: 20 })), hours: opt(num({ min: 0, max: 48 })) })),
  'renter.driverLink': bare('POST', '/renter/trips/:number/drivers/:id/link'),
  'renter.secondary': send('POST', '/renter/trips/:number/secondary', obj({ name: str({ max: 120 }), relationship: str({ max: 60 }), phone: str({ max: 40 }), email: str({ max: 200 }), scope: oneOf('booking', 'both') })),
  'renter.details': send('POST', '/renter/trips/:number/details', obj({ p: bag({ maxBytes: 4000 }) })),
  'renter.licenceConfirm': bare('POST', '/renter/trips/:number/licence/:id/confirm'),
  'renter.cardCheck': send('POST', '/renter/trips/:number/coverage/card', obj({ op: oneOf('preview', 'confirm', 'plan'), card: opt(str({ max: 40 })), other: opt(str({ max: 120 })), ticked: opt(bool), note: opt(str({ max: 500 })) })),
  // REQ-844: what the site's own verify, sign and pay, review and self check-in pages also do
  'renter.mainDriver': send('POST', '/renter/trips/:number/main-driver', obj({ full_name: str({ max: 120 }), email: str({ max: 200 }), mobile: str({ max: 40 }), date_of_birth: str({ max: 10 }) })),
  'renter.agreementPrepare': bare('POST', '/renter/trips/:number/agreement'),
  'renter.receiptEmail': send('POST', '/renter/email', obj({ email: str({ max: 200 }) })),
  'renter.reviewPhoto': photo('/renter/trips/:number/review/photos'),
  'renter.pickup': get('/renter/trips/:number/pickup'),
  'renter.dashRead': photo('/renter/trips/:number/dash-read'),
  // the licence shown now and a selfie (files front and selfie), compared with the ones on the booking
  'renter.identityCheck': photo('/renter/trips/:number/identity'),
  'renter.gift': send('POST', '/renter/trips/:number/gift', obj({ op: oneOf('apply', 'remove', 'claim', 'pay'), id: opt(str({ max: 40 })), code: opt(str({ max: 40 })) })),
  // the e-Transfer screenshot (the file is the form's "file"; amount, covers and sender_name ride along)
  'renter.etransfer': photo('/renter/trips/:number/etransfer')
} as const;

/** What each route of this file answers with. */
export interface RenterResponses {
  'renter.home': HomeView; 'renter.booking': BookingView; 'renter.offer': OfferView; 'renter.cancel': CancelView; 'renter.change': ChangeView; 'renter.extend': ExtendView;
  'renter.checkout': CheckoutView; 'renter.tip': TipView; 'renter.accident': AccidentView; 'renter.review': ReviewView; 'renter.rideshare': RideshareView; 'renter.walkthrough': WalkView;
  'renter.report': ReportView; 'renter.checkinVisit': CheckinVisitView; 'renter.addonPay': AddonPayView;
  'renter.changePreview': Record<string, unknown>; 'renter.changeEsign': EsignView & { path?: string; devCode?: string }; 'renter.extendLink': { url: string }; 'renter.extendOption': ExtendOutcome;
  'renter.tipAdd': { url?: string; amount_cents?: number; method?: string }; 'renter.walkGot': import('../walkthrough/model.ts').Walk; 'renter.etransfer': { report_number: string };
  'renter.bookNow': { offer: boolean };
  'renter.requestNote': Array<{ id: string; at: string; body: string }>;
  'renter.verify': VerifyView; 'renter.returnLink': { token: string }; 'renter.protection': { text: string }; 'renter.protectionProof': { url: string; headers: Record<string, string>; ticket: string };
  'renter.addonAdd': { status: string; message: string | null }; 'renter.driverLink': { url: string; emailed: string | null; expiresAt: string };
  'renter.mainDriver': { driverId: string }; 'renter.agreementPrepare': null; 'renter.receiptEmail': { email: string }; 'renter.reviewPhoto': { points: number };
  'renter.pickup': PickupPageView; 'renter.dashRead': DashReadAnswer; 'renter.identityCheck': import('../pickup-identity/model.ts').CheckDone;
  'renter.cardCheck': Record<string, unknown> | null; 'renter.gift': GiftState | { ok: boolean; message?: string; reason?: string };
}
