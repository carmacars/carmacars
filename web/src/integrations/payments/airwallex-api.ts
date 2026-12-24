// Airwallex's Payment Acceptance API (https://www.airwallex.com/docs/api), called only from our server. No package: fetch,
// so it runs on the server and in tests alike. Pure apart from the fetch it is given (unit tested with a faked Airwallex:
// airwallex-fake.ts). The client id, the API key and the access token are never logged and never sent to the browser.
//   - Sign in: POST /api/v1/authentication/login with x-client-id and x-api-key gives a bearer token valid 30 minutes,
//     reused until 1 minute before its expires_at (Airwallex: do not sign in before each request).
//   - Every write carries a request_id (at most 64 characters): Airwallex answers a repeated request_id with the first
//     result, so a retried capture or refund never moves money twice.
//   - Amounts are in dollars (major units) at Airwallex, cents here.
//   - Webhooks: x-signature is the lowercase hex HMAC-SHA256 of x-timestamp (milliseconds) followed by the raw body, keyed
//     with the notification URL's secret (docs: developer-tools/webhooks/listen-for-webhook-events).

// demo is the sandbox (docs: authentication/api_access_token); Airwallex.js calls the same environment 'demo'
export const AIRWALLEX_HOSTS = { prod: 'https://api.airwallex.com', demo: 'https://api.sandbox.airwallex.com' } as const;
export type AirwallexEnv = keyof typeof AIRWALLEX_HOSTS;
/** REQ-811: the File Service, where dispute evidence is uploaded first (docs: api/file_service/upload) */
export const AIRWALLEX_FILE_HOSTS = { prod: 'https://files.airwallex.com', demo: 'https://files.sandbox.airwallex.com' } as const;

export class AirwallexError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(status: number, code: string | null, message: string) {
    super(message || `Airwallex answered ${status}`);
    this.status = status;
    this.code = code;
  }
}

type Json = Record<string, unknown>;

/** REQ-1061 (Dec 20): Airwallex's message alone ("This field is required") hid which field; the error names the field it
 *  points to (source) and any details, so a refused payout says what to fix. */
export function airwallexRefusal(status: number, body: unknown): AirwallexError {
  const e = (body ?? {}) as { code?: string; message?: string; source?: unknown; details?: unknown };
  const at = typeof e.source === 'string' && e.source.trim() ? ` (field: ${e.source.trim().replace(/\d{6,}/g, '***').slice(0, 120)})` : '';
  const more = e.details == null ? '' : ` ${(typeof e.details === 'string' ? e.details : JSON.stringify(e.details)).replace(/\d{6,}/g, '***').slice(0, 160)}`;
  return new AirwallexError(status, e.code ?? null, `${e.message ?? `Airwallex answered ${status}`}${at}${more}`);
}


/** A card as Airwallex reports it on a payment attempt (card, or the card behind Apple Pay or Google Pay). */
export interface AwxCard { brand?: string; last4?: string; expiry_month?: string; expiry_year?: string; fingerprint?: string; card_type?: string; number_type?: string; type?: string; name?: string; issuer_country_code?: string }
export interface AwxAttempt {
  id?: string; status?: string; amount?: number; captured_amount?: number; refunded_amount?: number; failure_code?: string; payment_consent_id?: string;
  payment_method?: { type?: string; card?: AwxCard; applepay?: { tokenized_card?: AwxCard }; googlepay?: { tokenized_card?: AwxCard } };
  payment_method_options?: { card?: { authorization_type?: string; auto_capture?: boolean } };
}
export interface AwxIntent {
  id: string; request_id?: string; status: string; amount: number; currency: string; captured_amount?: number; client_secret?: string; customer_id?: string;
  merchant_order_id?: string; metadata?: Record<string, string>; payment_consent_id?: string; payment_link_id?: string; descriptor?: string;
  latest_payment_attempt?: AwxAttempt; created_at?: string; updated_at?: string; cancellation_reason?: string;
}
export interface AwxRefund { id: string; request_id?: string; payment_intent_id?: string; amount: number; currency?: string; status: string; reason?: string; metadata?: Record<string, string>; created_at?: string; failure_details?: { message?: string } }
export interface AwxDispute { id: string; payment_intent_id?: string; amount?: number; currency?: string; status?: string; stage?: string; reason?: { type?: string; description?: string }; due_at?: string; merchant_order_id?: string; created_at?: string }
export interface AwxPaymentLink {
  id: string; url: string; status?: string; active?: boolean; reusable?: boolean; amount?: number; currency?: string; title?: string; reference?: string;
  metadata?: Record<string, string>; latest_successful_payment_intent_id?: string; successful_payment_intent_count?: number; expires_at?: string; created_at?: string;
}
export interface AwxSettlement { id: string; amount?: number; currency?: string; fee?: number; status?: string; settled_at?: string; estimated_settled_at?: string; created_at?: string }
export interface AwxSettlementRecord {
  transaction_id?: string; transaction_type?: string; payment_intent_id?: string; gross_amount?: number; fees?: number; net_amount?: number; settlement_batch_id?: string;
  settled_at?: string; payment_created_time?: string; payment_link_reference?: string; order_id?: string;
}
/** REQ-792: a payment consent, the saved bank account (EFT direct debit) of an owner's pre-authorized debit. */
export interface AwxConsent {
  id: string; request_id?: string; customer_id?: string; status: string; next_triggered_by?: string; merchant_trigger_reason?: string;
  payment_method?: { type?: string; eft_direct_debit?: { last4?: string; account_number?: string; bank_name?: string; institution_number?: string } };
  mandate?: { accepted_at?: string; type?: string; version?: string };
  next_action?: { type?: string; email?: string; remaining_attempts?: number; micro_deposit_count?: number; url?: string };
  failure_reason?: { code?: string; details?: string; message?: string }; disable_reason?: string; metadata?: Record<string, string>;
}
/** One currency of the Airwallex wallet (GET /api/v1/balances/current, REQ-1125): amounts in dollars at Airwallex. */
export interface AwxBalance { currency: string; available_amount?: number; pending_amount?: number; reserved_amount?: number; total_amount?: number }
export interface AwxList<T> { items: T[]; has_more: boolean; page_after?: string }

/** Dollars as Airwallex takes them, from our cents. */
export const dollars = (cents: number): number => Math.round(cents) / 100;
/** Our cents from Airwallex's dollars. */
export const cents = (amount: unknown): number => Math.round(Number(amount ?? 0) * 100);

/** A request_id from one of our idempotency keys: kept as is when it fits Airwallex's 64 characters, else hashed. */
export async function requestId(ours: string): Promise<string> {
  if (/^[A-Za-z0-9_:.-]{1,64}$/.test(ours)) return ours;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`carmacars:${ours}`)));
  return `cc_${Array.from(d.slice(0, 24), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

const enc = new TextEncoder();
async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

/** The signature Airwallex puts on a webhook (tests sign their own events with it). */
export const signAirwallexWebhook = (rawBody: string, timestamp: string, secret: string): Promise<string> => hmacHex(secret, `${timestamp}${rawBody}`);

export interface AirwallexEvent { id: string; name: string; account_id?: string; created_at?: string; data: { object: Json } }

/** Checks a webhook: the signature over the raw body, and the timestamp within 10 minutes (Airwallex retries a failed
 *  delivery with a new timestamp). Throws when either fails; returns the parsed event. */
export async function verifyAirwallexWebhook(rawBody: string, h: { timestamp: string | null; signature: string | null }, secret: string, nowMs = Date.now()): Promise<AirwallexEvent> {
  if (!secret) throw new Error('No webhook secret');
  if (!h.timestamp || !h.signature || !/^\d{10,16}$/.test(h.timestamp)) throw new Error('Missing signature headers');
  if (Math.abs(nowMs - Number(h.timestamp)) > 10 * 60_000) throw new Error('Stale webhook');
  const want = await hmacHex(secret, `${h.timestamp}${rawBody}`);
  if (!same(want, h.signature.trim().toLowerCase())) throw new Error('Bad signature');
  const e = JSON.parse(rawBody) as AirwallexEvent;
  if (!e || typeof e.id !== 'string' || typeof e.name !== 'string') throw new Error('Not an Airwallex event');
  return { ...e, data: { object: (e.data?.object ?? {}) as Json } };
}

export interface AirwallexApi {
  /** the sign-in works (the account check) */
  login(): Promise<{ expires_at: string }>;
  createCustomer(r: { request_id: string; merchant_customer_id: string; email?: string; first_name?: string; last_name?: string; metadata?: Json }): Promise<{ id: string }>;
  findCustomer(merchantCustomerId: string): Promise<{ id: string } | null>;
  createIntent(r: Json): Promise<AwxIntent>;
  intent(id: string): Promise<AwxIntent>;
  /** REQ-996: the attempts of one payment (a payment-link payment can carry its card only here) */
  attempts(intentId: string): Promise<{ items: AwxAttempt[] }>;
  intents(q: { from_created_at?: string; to_created_at?: string; status?: string; merchant_order_id?: string; page_num?: number; page_size?: number }): Promise<AwxList<AwxIntent>>;
  confirm(id: string, r: Json): Promise<AwxIntent>;
  capture(id: string, r: { request_id: string; amount?: number }): Promise<AwxIntent>;
  cancel(id: string, r: { request_id: string; cancellation_reason?: string }): Promise<AwxIntent>;
  refund(r: { request_id: string; payment_intent_id: string; amount?: number; reason?: string; metadata?: Record<string, string> }): Promise<AwxRefund>;
  refunds(q: { payment_intent_id?: string; from_created_at?: string; to_created_at?: string; page_num?: number; page_size?: number }): Promise<AwxList<AwxRefund>>;
  disputes(q: { payment_intent_id?: string; from_created_at?: string; to_created_at?: string; status?: string; page?: string; size?: number }): Promise<AwxList<AwxDispute>>;
  createPaymentLink(r: Json): Promise<AwxPaymentLink>;
  paymentLink(id: string): Promise<AwxPaymentLink>;
  paymentLinks(q: { page_num?: number; page_size?: number }): Promise<AwxList<AwxPaymentLink>>;
  deactivatePaymentLink(id: string): Promise<AwxPaymentLink>;
  /** REQ-792: the owner's pre-authorized debit (payment consents; docs: api/payments/payment_consents) */
  createConsent(r: Json): Promise<AwxConsent>;
  verifyConsent(id: string, r: Json): Promise<AwxConsent>;
  consent(id: string): Promise<AwxConsent>;
  disableConsent(id: string, r: { request_id: string }): Promise<AwxConsent>;
  settlements(q: { from_settled_at: string; to_settled_at: string; status: string; currency?: string; page_num?: number; page_size?: number }): Promise<AwxList<AwxSettlement>>;
  /** The wallet balance per currency (needs the key's Balances read permission) */
  balances(): Promise<AwxBalance[]>;
  settlementRecords(q: { settlement_id?: string; payment_intent_id?: string; page?: string; page_size?: number }): Promise<AwxList<AwxSettlementRecord>>;
  /** REQ-811: one evidence file (JPG, PNG or WEBP, at most 10 MB) to the File Service; its file_id goes on the challenge */
  uploadFile(name: string, bytes: Uint8Array, mime: string, notes?: string): Promise<{ file_id: string }>;
  /** REQ-811: the evidence on the dispute itself (POST /api/v1/pa/payment_disputes/{id}/challenge) */
  challengeDispute(id: string, r: Json): Promise<AwxDispute>;
}

export interface AirwallexCredentials { clientId: string; apiKey: string; env?: AirwallexEnv }

/** The signed-in HTTP calls every Airwallex API here shares (payments, and the payouts of REQ-793): one token, reused.
 *  version: the dated API version the requests are written for (header x-api-version). Without it Airwallex reads them in the
 *  account's default version. */
export function airwallexHttp(c: AirwallexCredentials, f: typeof fetch = fetch, now: () => number = Date.now, version?: string) {
  const base = AIRWALLEX_HOSTS[c.env ?? 'prod'];
  let token: { value: string; until: number } | null = null;
  let signingIn: Promise<string> | null = null;

  async function read(r: Response): Promise<unknown> {
    const text = await r.text();
    try { return text ? JSON.parse(text) : null; } catch { return { message: text.slice(0, 200) }; }
  }
  async function signIn(): Promise<string> {
    const r = await f(`${base}/api/v1/authentication/login`, { method: 'POST', headers: { 'x-client-id': c.clientId, 'x-api-key': c.apiKey, 'content-type': 'application/json' }, body: '{}' });
    const b = (await read(r)) as { token?: string; expires_at?: string; code?: string; message?: string } | null;
    if (!r.ok || !b?.token) throw new AirwallexError(r.status, b?.code ?? null, b?.message ?? 'Airwallex refused the sign-in');
    const exp = Date.parse(String(b.expires_at ?? ''));
    token = { value: b.token, until: (Number.isFinite(exp) ? exp : now() + 30 * 60_000) - 60_000 };
    return b.token;
  }
  async function bearer(): Promise<string> {
    if (token && now() < token.until) return token.value;
    signingIn ??= signIn().finally(() => { signingIn = null; });
    return signingIn;
  }
  async function call<T>(method: 'GET' | 'POST', path: string, body?: Json, query?: Record<string, unknown>, retried = false): Promise<T> {
    const qs = query ? Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&') : '';
    const r = await f(`${base}${path}${qs ? `?${qs}` : ''}`, {
      method, headers: { authorization: `Bearer ${await bearer()}`, 'content-type': 'application/json', accept: 'application/json', ...(version ? { 'x-api-version': version } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {})
    });
    if (r.status === 401 && !retried) { token = null; return call<T>(method, path, body, query, true); }
    const b = await read(r);
    if (!r.ok) {
      throw airwallexRefusal(r.status, b);
    }
    return b as T;
  }
  const list = <T>(b: unknown): AwxList<T> => {
    const x = (b ?? {}) as { items?: T[]; has_more?: boolean; page_after?: string };
    return { items: Array.isArray(x.items) ? x.items : [], has_more: x.has_more === true, ...(x.page_after ? { page_after: x.page_after } : {}) };
  };

  async function upload<T>(name: string, bytes: Uint8Array, mime: string, notes?: string, retried = false): Promise<T> {
    const fd = new FormData();
    fd.append('file', new Blob([bytes as BlobPart], { type: mime }), name.slice(-50));
    if (notes) fd.append('notes', notes.slice(0, 200));
    const r = await f(`${AIRWALLEX_FILE_HOSTS[c.env ?? 'prod']}/api/v1/files/upload`, { method: 'POST', headers: { authorization: `Bearer ${await bearer()}` }, body: fd });
    if (r.status === 401 && !retried) { token = null; return upload<T>(name, bytes, mime, notes, true); }
    const b = await read(r);
    if (!r.ok) {
      throw airwallexRefusal(r.status, b);
    }
    return b as T;
  }

  return { call, list, upload, async login() { await bearer(); return { expires_at: new Date(token?.until ?? now()).toISOString() }; } };
}

export function airwallexApi(c: AirwallexCredentials, f: typeof fetch = fetch, now: () => number = Date.now): AirwallexApi {
  const { call, list, login, upload } = airwallexHttp(c, f, now);
  return {
    login,
    createCustomer: (r) => call('POST', '/api/v1/pa/customers/create', r),
    async findCustomer(id) {
      const l = list<{ id: string }>(await call('GET', '/api/v1/pa/customers', undefined, { merchant_customer_id: id, page_size: 1 }));
      return l.items[0] ?? null;
    },
    createIntent: (r) => call('POST', '/api/v1/pa/payment_intents/create', r),
    intent: (id) => call('GET', `/api/v1/pa/payment_intents/${encodeURIComponent(id)}`),
    intents: async (q) => list<AwxIntent>(await call('GET', '/api/v1/pa/payment_intents', undefined, q)),
    attempts: async (intentId) => list<AwxAttempt>(await call('GET', '/api/v1/pa/payment_attempts', undefined, { payment_intent_id: intentId, page_size: 20 })),
    confirm: (id, r) => call('POST', `/api/v1/pa/payment_intents/${encodeURIComponent(id)}/confirm`, r),
    capture: (id, r) => call('POST', `/api/v1/pa/payment_intents/${encodeURIComponent(id)}/capture`, r),
    cancel: (id, r) => call('POST', `/api/v1/pa/payment_intents/${encodeURIComponent(id)}/cancel`, r),
    refund: (r) => call('POST', '/api/v1/pa/refunds/create', r),
    refunds: async (q) => list<AwxRefund>(await call('GET', '/api/v1/pa/refunds', undefined, q)),
    disputes: async (q) => list<AwxDispute>(await call('GET', '/api/v1/pa/payment_disputes', undefined, q)),
    createPaymentLink: (r) => call('POST', '/api/v1/pa/payment_links/create', r),
    paymentLink: (id) => call('GET', `/api/v1/pa/payment_links/${encodeURIComponent(id)}`),
    paymentLinks: async (q) => list<AwxPaymentLink>(await call('GET', '/api/v1/pa/payment_links', undefined, q)),
    deactivatePaymentLink: (id) => call('POST', `/api/v1/pa/payment_links/${encodeURIComponent(id)}/deactivate`, {}),
    createConsent: (r) => call('POST', '/api/v1/pa/payment_consents/create', r),
    verifyConsent: (id, r) => call('POST', `/api/v1/pa/payment_consents/${encodeURIComponent(id)}/verify`, r),
    consent: (id) => call('GET', `/api/v1/pa/payment_consents/${encodeURIComponent(id)}`),
    disableConsent: (id, r) => call('POST', `/api/v1/pa/payment_consents/${encodeURIComponent(id)}/disable`, r),
    settlements: async (q) => list<AwxSettlement>(await call('GET', '/api/v1/pa/financial/settlements', undefined, q)),
    balances: async () => { const b = await call<unknown>('GET', '/api/v1/balances/current'); return Array.isArray(b) ? (b as AwxBalance[]) : []; },
    settlementRecords: async (q) => list<AwxSettlementRecord>(await call('GET', '/api/v1/pa/settlement_records', undefined, q)),
    uploadFile: (name, bytes, mime, notes) => upload<{ file_id: string }>(name, bytes, mime, notes),
    challengeDispute: (id, r) => call('POST', `/api/v1/pa/payment_disputes/${encodeURIComponent(id)}/challenge`, r)
  };
}
