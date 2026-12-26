// The RentalCover (Cover Genius) partner API (migration 1202): a typed client with no imports, so the unit test runs it
// in Node with a fetch stub. Docs: https://partner-docs.covergenius.com/rentalcover/quick-start
//   Header X_API_KEY. POST /insurances/quote with FromDate and ToDate ("YYYY-MM-DD HH:MM:SS"), CustomerAge, Country,
//   DestinationCountry, FirstName, LastName, Email. The answer has Reference (kept: it is the AgentReference of later
//   calls), TotalAmount and Policy.Code (the PolicyCode of the purchase). Staging: https://api-staging.rentalcover.com;
//   the production URL is given by RentalCover (RENTALCOVER_API_BASE).
//   POST /insurances/purchase takes AgentReference (the quote's Reference), PolicyCode, the customer again and one way of
//   paying. We send PartnerCollectingPayment: the renter paid us and RentalCover invoices us (their yes is needed: a
//   partner agreement). No card number ever passes through here. GET /insurances/status/<reference> answers PendingConfirm,
//   then Confirmed with SupplierReference, the insurer's policy number. Docs read Dec 26 2026. Cover Genius is moving
//   partners to its XCover Offers API: if the key they give is an XCover one, this file is what changes.
// The key is read from the environment by the caller and only ever sent in the header; it is never logged.

export interface QuoteInput {
  fromDate: string; toDate: string; customerAge: number; firstName: string; lastName: string; email: string;
  country?: string; destinationCountry?: string; otherAges?: number[]; currency?: string; coverAmount?: number;
}
export interface QuoteOk { ok: true; reference: string; totalCents: number; currency: string | null; policyCode: string | null; raw: Record<string, unknown> }
export interface QuoteFail { ok: false; error: string; status?: number }
export type QuoteResult = QuoteOk | QuoteFail;
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

const DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/** The request body of POST /insurances/quote, exactly as the docs name the fields. */
export function quoteBody(q: QuoteInput): Record<string, unknown> {
  if (!DATE.test(q.fromDate) || !DATE.test(q.toDate)) throw new Error('RentalCover dates are YYYY-MM-DD HH:MM:SS');
  if (!Number.isInteger(q.customerAge) || q.customerAge < 16 || q.customerAge > 120) throw new Error('RentalCover needs the renter\'s age');
  return { FromDate: q.fromDate, ToDate: q.toDate, CustomerAge: q.customerAge, DestinationCountry: q.destinationCountry ?? 'CA', Country: q.country ?? 'CA',
    FirstName: q.firstName.trim(), LastName: q.lastName.trim(), Email: q.email.trim(),
    ...Object.fromEntries((q.otherAges ?? []).slice(0, 2).map((a, i) => [`OtherDriveAge${i + 1}`, a])), ...(q.currency ? { Currency: q.currency } : {}), ...(q.coverAmount ? { CoverAmount: q.coverAmount } : {}) };
}

/** Dollars as RentalCover sends them (a number or a string, "43.21") to cents; anything else is null. */
export function toCents(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** Reads the quote answer: Reference and TotalAmount are required; Policy.Code and a currency when given. */
export function parseQuote(j: unknown): QuoteResult {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const reference = typeof o.Reference === 'string' ? o.Reference : null;
  const totalCents = toCents(o.TotalAmount);
  if (!reference || totalCents === null) return { ok: false, error: 'RentalCover answered without Reference or TotalAmount' };
  const policy = (o.Policy && typeof o.Policy === 'object' ? o.Policy : {}) as Record<string, unknown>;
  const currency = typeof o.Currency === 'string' ? o.Currency : typeof o.CurrencyCode === 'string' ? o.CurrencyCode : null;
  return { ok: true, reference, totalCents, currency, policyCode: typeof policy.Code === 'string' ? policy.Code : null, raw: o };
}

/** POST /insurances/quote. Never throws: a network error, a timeout or a refusal is a QuoteFail (the caller falls back). */
export async function requestQuote(base: string, apiKey: string, q: QuoteInput, fetcher: FetchLike, timeoutMs = 8000): Promise<QuoteResult> {
  let body: string;
  try { body = JSON.stringify(quoteBody(q)); } catch (e) { return { ok: false, error: (e as Error).message }; }
  try {
    const r = await fetcher(`${base.replace(/\/+$/, '')}/insurances/quote`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', X_API_KEY: apiKey }, body,
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(timeoutMs) : undefined
    });
    const text = await r.text();
    if (!r.ok) return { ok: false, status: r.status, error: `HTTP ${r.status}` };
    let j: unknown;
    try { j = JSON.parse(text); } catch { return { ok: false, status: r.status, error: 'RentalCover answered with something that is not JSON' }; }
    return parseQuote(j);
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === 'TimeoutError' ? 'RentalCover did not answer in time' : 'RentalCover could not be reached' };
  }
}

export interface PurchaseInput extends QuoteInput {
  reference: string; policyCode: string; address1: string; address2?: string | null; city: string; region?: string | null; postalCode: string; phone?: string | null; partnerReference: string;
}
/** A purchase or a look-up. unsure: the request may have reached them, so it must not be sent again without a person looking. */
export type PolicyResult = { ok: true; status: 'bought' | 'pending'; reference: string; policyNumber: string | null; wordingUrl?: string } | { ok: false; unsure: boolean; cancelled?: boolean; error: string };

export function purchaseBody(p: PurchaseInput): Record<string, unknown> {
  // the age, the other drivers and the currency were set by the quote
  const base = Object.fromEntries(Object.entries(quoteBody(p)).filter(([k]) => !['CustomerAge', 'OtherDriveAge1', 'OtherDriveAge2', 'Currency'].includes(k)));
  return { ...base, AgentReference: p.reference, PolicyCode: p.policyCode, PartnerCollectingPayment: true, PartnerReference: p.partnerReference,
    Address1: p.address1, ...(p.address2 ? { Address2: p.address2 } : {}), City: p.city, ...(p.region ? { Region: p.region } : {}), PostalCode: p.postalCode, ...(p.phone ? { Phone: p.phone } : {}) };
}

export function parsePolicy(j: unknown): PolicyResult {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const reference = typeof o.Reference === 'string' ? o.Reference : null;
  if (reference && o.Status === 'Cancelled') return { ok: false, unsure: false, cancelled: true, error: 'the policy was cancelled' };
  if (!reference || (o.Status !== 'Confirmed' && o.Status !== 'PendingConfirm')) return { ok: false, unsure: true, error: `RentalCover answered with status ${String(o.Status ?? 'none')}` };
  const pds = (o.Policy as { PdsUrl?: unknown } | null | undefined)?.PdsUrl;
  return { ok: true, status: o.Status === 'Confirmed' ? 'bought' : 'pending', reference, policyNumber: typeof o.SupplierReference === 'string' && o.SupplierReference ? o.SupplierReference : null,
    ...(typeof pds === 'string' && pds.startsWith('https://') ? { wordingUrl: pds } : {}) };
}

async function policyCall(url: string, init: Parameters<FetchLike>[1], fetcher: FetchLike): Promise<PolicyResult> {
  try {
    const r = await fetcher(url, { ...init, signal: AbortSignal.timeout(20000) });
    const text = await r.text();
    // a 4xx is a refusal: nothing was bought. Anything else may have gone through.
    if (!r.ok) return { ok: false, unsure: r.status >= 500 || r.status === 408 || r.status === 409, error: `HTTP ${r.status}` };
    return parsePolicy(JSON.parse(text));
  } catch {
    return { ok: false, unsure: true, error: 'RentalCover did not answer in full' };
  }
}

const headers = (apiKey: string) => ({ 'Content-Type': 'application/json', Accept: 'application/json', X_API_KEY: apiKey });

/** POST /insurances/purchase. Never throws and never retries. */
export async function purchase(base: string, apiKey: string, p: PurchaseInput, fetcher: FetchLike): Promise<PolicyResult> {
  return policyCall(`${base.replace(/\/+$/, '')}/insurances/purchase`, { method: 'POST', headers: headers(apiKey), body: JSON.stringify(purchaseBody(p)) }, fetcher);
}

/** GET /insurances/status/<reference>. */
export async function policyStatus(base: string, apiKey: string, reference: string, fetcher: FetchLike): Promise<PolicyResult> {
  return policyCall(`${base.replace(/\/+$/, '')}/insurances/status/${encodeURIComponent(reference)}`, { method: 'GET', headers: headers(apiKey) }, fetcher);
}

/** The one way a policy is bought: a quote, then approve() (the database's last word on the money), then the purchase.
 *  Any refusal before the purchase sends nothing. */
export async function buyPolicy(base: string, apiKey: string, q: QuoteInput, rest: Omit<PurchaseInput, keyof QuoteInput | 'reference' | 'policyCode'>,
  approve: (costCents: number) => Promise<string | null>, fetcher: FetchLike): Promise<{ result: PolicyResult; costCents: number | null }> {
  const no = (error: string, costCents: number | null = null) => ({ result: { ok: false as const, unsure: false, error }, costCents });
  const quote = await requestQuote(base, apiKey, q, fetcher);
  if (!quote.ok) return no(quote.error);
  if (!quote.policyCode) return no('the quote has no policy code', quote.totalCents);
  if (quote.currency !== 'CAD') return no(`the quote is in ${quote.currency ?? 'an unnamed currency'}`, quote.totalCents);
  const why = await approve(quote.totalCents);
  if (why) return no(why, quote.totalCents);
  return { result: await purchase(base, apiKey, { ...q, ...rest, reference: quote.reference, policyCode: quote.policyCode }, fetcher), costCents: quote.totalCents };
}
