// REQ-844 slice 1: the mobile API routes for public pages and SEO families. Handlers: web/src/server/mobile/handlers-pages.ts.
import { arr, bag, bool, num, obj, oneOf, opt, str } from './shape.ts';
import { bare, get, photo, send } from './route-def.ts';
void [arr, bag, bool, num, obj, oneOf, opt, str, bare, get, photo, send];

export const PAGES_ROUTES = {
  // a public page of the site by its path (?path=/car-rental/suv), as blocks: SEO families and other public pages
  // (web/src/server/mobile/content-seo-a.ts and content-seo-b.ts build them)
  'content.path': get('/pages', 'public'),
  // ---- group A routes
  // List your car's earnings calculator: the models of a make and year, and a VIN looked up (the website's vinModels and
  // lookupVin, both open on the public page)
  'pages.vinModels': get('/vin/models', 'public'),
  'pages.vinLookup': send('POST', '/vin/lookup', obj({ vin: str({ min: 11, max: 20, what: 'the VIN' }) }), 'public'),
  // List your car's application form (features/forms/OwnerForm.tsx): the site's submitOwnerApplication
  'pages.ownerApply': send('POST', '/owners/apply', obj({ fields: bag({ maxBytes: 4000 }), turnstile: opt(str({ max: 4096 })) }), 'public'),
  // ---- end group A
  // ---- group B routes
  // a form of a public page (src/ui/pagesb/form.tsx): the same server action the web form posts to (handlers-pages.ts)
  'pagesb.form': send('POST', '/pages/form', obj({ form: oneOf('place', 'chauffeur', 'partner', 'referral', 'software', 'tracker', 'careers', 'vehicle'), fields: bag({ maxBytes: 40_000 }),
    turnstile: opt(str({ max: 4096 })) }), 'public'),
  // gift cards (/gift-cards): the gifted rental's price, the order, and the card step of the test adapter
  'pagesb.giftPrice': send('POST', '/gift-cards/price', obj({ vehicle: str({ min: 36, max: 36 }), days: num({ int: true, min: 1, max: 365 }) }), 'public'),
  'pagesb.giftStart': send('POST', '/gift-cards', obj({ kind: oneOf('purchased', 'gifted_rental'), amount_cents: opt(num({ int: true, min: 0 })), vehicle_id: opt(str({ max: 36 })),
    days: opt(num({ int: true, min: 1, max: 365 })), recipient_name: str({ max: 120 }), recipient_email: str({ max: 200 }), message: str({ max: 500 }), send_on: str({ max: 10 }), buyer_name: str({ max: 120 }) })),
  'pagesb.giftFake': send('POST', '/gift-cards/:id/fake', obj({ intentId: str({ min: 3, max: 200 }), number: str({ max: 30 }), name: str({ max: 120 }), exp: str({ max: 10 }) })),
  'pagesb.giftFinish': send('POST', '/gift-cards/:id/finish', obj({ intentId: str({ min: 3, max: 200 }) })),
  // ---- end group B
} as const;

/** What each route of this file answers with. */
export interface PagesResponses {
  'content.path': import('./contract.ts').PageDoc;
  // ---- group A responses
  'pages.vinModels': string[];
  'pages.vinLookup': { decode: { year?: number | null; make?: string | null; model?: string | null; trim?: string | null; body_class?: string | null } | null };
  'pages.ownerApply': { leadId: string };
  // ---- end group A
  // ---- group B responses
  'pagesb.form': BFormDone;
  'pagesb.giftPrice': { amount_cents: number | null; car: string; days: number } | null;
  'pagesb.giftStart': { id: string; provider: 'airwallex' | 'fake' | 'off'; intentId: string; clientSecret: string; amountCents: number; rentalText: string | null };
  'pagesb.giftFake': { status: string; error: string | null };
  'pagesb.giftFinish': { ok: boolean; view_token?: string; message?: string };
  // ---- end group B
}

// ---- group B types
/** A field of a page form, from the web form's own field list and words (kind: how the app draws it). */
export interface BField {
  name: string; label: string; kind: 'text' | 'email' | 'tel' | 'number' | 'url' | 'date' | 'time' | 'para' | 'select' | 'radio' | 'checks' | 'check';
  optional?: boolean; hint?: string; options?: Array<[string, string]>; value?: string; auto?: string;
  /** shown only while another field holds one of these values */ when?: [string, string[]];
}
export type BFormId = 'place' | 'chauffeur' | 'partner' | 'referral' | 'software' | 'tracker' | 'careers' | 'vehicle';
export interface BForm {
  id: BFormId; title: string; note?: string; fields: BField[]; hidden?: Record<string, string>; submit: string; fine?: string;
  /** the button's words by the value of a field (the tracker form: Pre-order or Join the waitlist) */
  submitBy?: { field: string; labels: Record<string, string> };
  /** the live price under the chauffeur form: rates by vehicle id ([2 hours, 3 or more]), HST in basis points */
  chauffeur?: { rates: Record<string, [number, number, string]>; hstBps: number; note: string };
  /** the live quote of the tracker form (web/src/features/trackers/quote.ts) */
  tracker?: { prices: { ownerCents: number; preorderCents: number; regularCents: number; freeFirst: number; freeOpen: boolean }; tiers: Array<{ from_cars: number; to_cars: number | null; monthly_cents: number }>;
    brand: string; installCents: number | null; available: boolean };
}
/** What a sent form shows: the web form's own words after sending; fix: the answers to change and send again. */
export interface BFormDone { title: string; body: string[]; links: Array<{ label: string; to: string; primary?: boolean }>; fix?: Record<string, string>; message?: string }
/** A section of the visual boards (REQ-815; src/features/seo/depth.ts DepthSection). */
export interface BDepthSection {
  heading: string; paras: string[]; stats?: Array<{ value: string; unit?: string; label: string }>; gauge?: { value: number; max: number; label: string };
  chart?: { caption: string; bars: Array<{ label: string; value: number; text: string }>; max?: number }; timeline?: Array<{ when: string; title: string; sub?: string; href?: string }>;
  swatches?: Array<{ name: string; code?: string }>; table?: { head: string[]; rows: string[][] }; links?: Array<{ href: string; label: string }>;
}
/** A row of /credit-card-rental-coverage (src/features/coverage/cards.ts CardRow). */
export interface BCardRow {
  id: string; country: 'CA' | 'US'; issuer: string; card: string; coverage: 'primary' | 'secondary' | 'none' | 'ask'; max_msrp_cents: number | null; value_note: string | null; max_days: number | null;
  exclusions: string; conditions: string; car_sharing: string | null; note: string | null; guide_url: string | null; source_url: string | null; issuer_checked: boolean; last_checked: string;
}
export interface BGiftFacts { min_cents: number; max_cents: number; presets_cents: number[]; rental_max_days: number; cars: Array<{ vehicle_id: string; name: string }> }
// ---- end group B types
