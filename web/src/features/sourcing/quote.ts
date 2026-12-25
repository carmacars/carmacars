// REQ-1340 (7555): a supplier's quote: what plain code reads from an email, a chat or a PDF's text, how the vision model's
// answer is checked, and the form's fields. Nothing is guessed: a price with no currency, or several prices, is left for the
// person with the reason. Pure: the website's form, the app's form and the unit tests share it (expenses/receipt-read.test.ts).
import { findDate } from '../tolls/parse.ts';

export type Answer = 'yes' | 'no' | 'no_answer' | 'not_asked';
export interface Supplier { id: string; name: string; platform: string; url: string | null; contact_name: string | null; contact_email: string | null; contact_phone: string | null;
  alipay: Answer; credit_card: Answer; other_payment: string | null; next_action: string | null; next_action_on: string | null; notes: string | null; quotes: number }
export interface Quote { id: string; item_id: string; item: string; supplier_id: string; supplier: string; platform: string; supplier_url: string | null; alipay: Answer; credit_card: Answer; other_payment: string | null;
  quoted_on: string | null; currency: string | null; unit_price: number | null; price_terms: string | null; moq: number | null; shipping: string | null; lead_time: string | null; samples: string | null;
  link: string | null; notes: string | null; asked: string[]; gaps: Record<string, 'not asked' | 'no answer'>; source: string; document_id: string | null; inbound_email_id: string | null; verified: boolean; best: boolean }
export interface Item { id: string; title: string; requested: boolean; spec: string | null; quantity: number | null; closed: boolean; needs_quote: boolean; quotes: Quote[] }
export interface Board { items: Item[]; suppliers: Supplier[] }
export interface QuoteEmail { id: string; from: string; from_address: string; subject: string | null; received_at: string; supplier_id: string | null; quotes: number; body?: string | null }

export const PLATFORMS: Array<[string, string]> = [['alibaba', 'Alibaba'], ['made_in_china', 'Made-in-China'], ['direct', 'Direct (email or site)'], ['other', 'Other']];
export const platformLabel = (p: string) => PLATFORMS.find(([k]) => k === p)?.[1] ?? p;
export const ANSWERS: Array<[string, string]> = [['not_asked', 'Not asked'], ['no_answer', 'No answer'], ['yes', 'Yes'], ['no', 'No']];
export const answerLabel = (a: string) => ANSWERS.find(([k]) => k === a)?.[1] ?? a;
export const TERMS: Array<[string, string]> = [['exw', 'EXW (at the factory)'], ['fob', 'FOB'], ['cif', 'CIF'], ['ddp', 'DDP'], ['other', 'Other terms']];
export const CURRENCIES = ['USD', 'CNY', 'CAD', 'EUR', 'GBP', 'HKD'];
/** The fields a quote can be missing, each "not asked" or "no answer". */
export const ASKABLE: Array<[string, string]> = [['unit_price', 'Unit price'], ['price_terms', 'EXW or not'], ['moq', 'MOQ'], ['shipping', 'Shipping'], ['lead_time', 'Lead time'], ['samples', 'Samples']];

/** The price as quoted, in its own currency (never converted). */
export const priceText = (q: Pick<Quote, 'unit_price' | 'currency'>) => (q.unit_price === null ? null : `${q.currency} ${Number(q.unit_price).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`);
/** The mark of the lowest quote. The MOQ is compared with what we want; when one of the two is not known the mark says what is. */
export const bestText = (q: Pick<Quote, 'moq'>, wanted: number | null) => (q.moq === null ? 'Lowest quote, MOQ not known' : wanted === null ? `Lowest quote, MOQ ${q.moq.toLocaleString('en-CA')}` : 'Lowest quote');

// ---------------------------------------------------------------- reading
export interface QuoteRead { supplier: string | null; quoted_on: string | null; currency: string | null; unit_price: number | null; price_terms: string | null; moq: number | null; shipping: string | null; lead_time: string | null;
  samples: string | null; alipay: 'yes' | 'no' | null; credit_card: 'yes' | 'no' | null; other_payment: string | null; link: string | null; problems: string[] }

export const QUOTE_SYSTEM = 'You read price quotes from product suppliers. Answer with JSON only, in the shape asked. Copy each value exactly as printed. Use null for anything not printed or not readable. Never guess or convert a price.';
export const QUOTE_PROMPT = `Read this supplier quote. Answer with one JSON object with every key below, using null for anything not printed:
{"supplier": "the supplier's company name", "date": "YYYY-MM-DD", "currency": "the three-letter currency code, only when the page names the currency", "unit_prices": [1.25], "terms": "EXW, FOB, CIF or DDP", "moq": 500, "shipping": "the shipping cost and method in the page's words", "lead_time": "for example 15 to 20 days", "samples": "what it says about samples", "alipay": true, "credit_card": true, "other_payment": "other payment methods, for example T/T"}
"unit_prices" lists every price for one unit, not totals, shipping or samples. "alipay" and "credit_card" are true or false only when the page says so.`;
export const QUOTE_SCHEMA = { type: 'object', properties: {
  supplier: { type: ['string', 'null'] }, date: { type: ['string', 'null'] }, currency: { type: ['string', 'null'] }, unit_prices: { type: ['array', 'null'], items: { type: ['number', 'string'] } }, terms: { type: ['string', 'null'] },
  moq: { type: ['number', 'string', 'null'] }, shipping: { type: ['string', 'null'] }, lead_time: { type: ['string', 'null'] }, samples: { type: ['string', 'null'] }, alipay: { type: ['boolean', 'null'] },
  credit_card: { type: ['boolean', 'null'] }, other_payment: { type: ['string', 'null'] } }, required: ['unit_prices'] } as const;

// Numbers are written two ways: 1,234.50 and 1.234,50. What is certain is read; what could be either is left for the person.
const TOKEN = String.raw`\d{1,3}(?:[ ']\d{3})+[.,]\d{1,4}(?!\d)|\d[\d.,]*\d|\d`;
/** Surely written with a decimal comma: 1,50 or 0,125 or 1.234,50. */
const commaDecimal = (s: string) => /^(?:\d+,(?:\d{1,2}|\d{4})|0,\d{3}|\d{1,3}(?:\.\d{3})+,\d{1,4}|\d{1,3}(?:[ ']\d{3})+,\d{1,4})$/.test(s);
/** One amount as written; NaN when it cannot be told. `comma`: another amount of the same quote has a decimal comma. */
function amount(raw: string, comma: boolean): number {
  if (commaDecimal(raw)) return Number(raw.replace(/[. ']/g, '').replace(',', '.'));
  const s = raw.replace(/[ ']/g, '');
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) return Number(s.replace(/\./g, ''));
  if (comma && /^[1-9]\d{0,2}[.,]\d{3}$/.test(s)) return NaN;
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : NaN;
}
const inRange = (n: number) => n > 0 && n < 1e9;
/** A price as the vision model gave it: a number, or text such as "1,50" (NaN: it could not be told). */
const price = (v: unknown, comma: boolean): number | null => {
  if (typeof v === 'number') return inRange(v) ? v : null;
  const t = typeof v === 'string' ? new RegExp(TOKEN).exec(v)?.[0] : undefined;
  if (!t) return null;
  const n = amount(t, comma);
  return Number.isNaN(n) || inRange(n) ? n : null;
};
/** A whole number of pieces: 5000, 5,000 or 5.000. "5 500" could be 5 of 500 ml: left empty. */
const pieces = (v: unknown): number | null => {
  const t = typeof v === 'number' ? String(v) : typeof v === 'string' ? /\d[\d.,]*(?:[ ']\d{3}(?!\d))*/.exec(v)?.[0].replace(/[.,]$/, '') : undefined;
  const n = t && /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+)$/.test(t) ? Number(t.replace(/[.,]/g, '')) : NaN;
  return inRange(n) ? n : null;
};
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() && !/^(null|n\/a|none|unknown|-)$/i.test(v.trim()) ? v.trim().slice(0, max) : null);
const termOf = (s: string): string | null => {
  const f = new Set([...s.matchAll(/\b(exw|ex[- ]?works?|ex[- ]?factory|fob|cif|ddp)\b/gi)].map((m) => { const t = m[1]!.toLowerCase(); return t.startsWith('ex') ? 'exw' : t; }));
  return f.size === 1 ? [...f][0]! : null;
};
/** The currency a text names. "$" or "¥" alone names none: it could be US, Canadian or Hong Kong dollars, yuan or yen. */
const currencyOf = (s: string): string | null => {
  const f = new Set<string>();
  for (const [re, c] of [[/\bUSD\b|\bUS\s?\$|\$\s?US\b/i, 'USD'], [/\bCAD\b|\bC(?:A|DN)?\$/i, 'CAD'], [/\b(CNY|RMB|yuan)\b/i, 'CNY'], [/\bEUR\b|€/i, 'EUR'], [/\bGBP\b|£/i, 'GBP'], [/\bHKD\b|HK\$/i, 'HKD']] as Array<[RegExp, string]>) if (re.test(s)) f.add(c);
  return f.size === 1 ? [...f][0]! : null;
};
const MONEY = new RegExp(String.raw`(?:(?:US|CA|C|HK)?\$|[€£¥]|\b(?:USD|CAD|CNY|RMB|EUR|GBP|HKD)\b)\s*[:=]?\s*\$?\s*(${TOKEN})|(${TOKEN})\s*(?:USD|CAD|CNY|RMB|EUR|GBP|HKD|yuan|€)(?![a-z])`, 'gi');
const rawMoney = (s: string) => [...s.matchAll(MONEY)].map((m) => (m[1] ?? m[2])!);
const moneyIn = (s: string, comma = false) => rawMoney(s).map((t) => amount(t, comma)).filter((n) => Number.isNaN(n) || n > 0);
const PER_UNIT = /\b(unit price|price per|each|ea)\b|(\/|\bper\s+)\s*(pcs?|pieces?|units?|sets?|pairs?|ea|bags?|box(es)?|rolls?|sheets?)\b/i;
const NOT_UNIT = /\b(total|amount|freight|shipping|courier|express|sample|samples|deposit|mou?ld|tooling|set-?up|paid|balance)\b/i;

/** Finishes a read: the problems a person must settle, each value left empty rather than guessed. */
function settle(r: Omit<QuoteRead, 'problems' | 'unit_price'>, prices: number[]): QuoteRead {
  const problems: string[] = [];
  const own = [...new Set(prices)];
  let unit: number | null = null;
  if (own.some(Number.isNaN)) problems.push('A price could be read two ways (a comma or a dot): type it from the quote.');
  else if (own.length === 1) unit = own[0]!;
  else if (own.length) problems.push(`Several prices: ${own.slice(0, 6).join(', ')}. Add one quote for each quantity.`);
  else problems.push('No unit price was read: type it from the quote.');
  if (own.length && !r.currency) problems.push('The currency is not named: choose it.');
  if (own.length && !r.price_terms) problems.push('It does not say EXW: ask the supplier.');
  return { ...r, unit_price: unit, problems };
}

/** What plain code reads from the text of an email, a chat or a PDF. */
export function readQuote(text: string, ctx: { today: string; suppliers?: Array<{ name: string }> }): QuoteRead {
  // our own earlier message, quoted under a reply, is not the supplier's answer
  const own = text.replace(/\r/g, '').split(/\n(?:On .{5,200} wrote:|-{2,}\s*Original Message|From: .+\n(?:Sent|Date): )/i)[0]!;
  const lines = own.split('\n').filter((l) => !/^\s*>/.test(l)).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  // a line with several sentences is read sentence by sentence; a question is not an answer
  const parts = lines.flatMap((l) => l.split(/(?<=[.!?;])\s+(?=[A-Z])/)).filter((p) => !/\?\s*$/.test(p));
  const all = parts.join('\n');
  const find = (re: RegExp) => parts.find((p) => re.test(p))?.slice(0, 300) ?? null;
  // the sentences with a unit price: EXW ones first, then "per piece" ones, then any price that is not a total or a cost
  const priced = parts.map((p) => ({ p: p.split(/,\s+(?=(?:shipping|freight|sample|courier|total)\b)/i)[0]! })).filter((x) => !NOT_UNIT.test(x.p.replace(/\bsamples? (?:price )?(?:is |are )?free\b/i, '')) && moneyIn(x.p).length);
  const exw = priced.filter((x) => termOf(x.p) === 'exw'), per = priced.filter((x) => PER_UNIT.test(x.p));
  const use = exw.length ? exw : per.length ? per : priced;
  const from = use.map((x) => x.p).join('\n');
  const says = (re: RegExp): 'yes' | 'no' | null => {
    const p = parts.find((x) => re.test(x));
    return p ? (/\b(no|not|don'?t|do not|cannot|can'?t|unable|without)\b/i.test(p) ? 'no' : 'yes') : null;
  };
  const other = [[/\bT\/?T\b|wire transfer|bank transfer/i, 'T/T'], [/pay ?pal/i, 'PayPal'], [/western union/i, 'Western Union'], [/\bL\/C\b/i, 'L/C'], [/trade assurance/i, 'Trade Assurance'], [/we ?chat pay/i, 'WeChat Pay']] as Array<[RegExp, string]>;
  const moq = /\b(?:MOQ|min(?:imum|\.)? order(?: quantity| qty)?)\b\D{0,25}?(\d{1,3}(?:[ ']\d{3})+(?!\d)|\d[\d.,]*\d|\d)/i.exec(all)?.[1];
  const lead = /\b(?:lead ?time|production(?: time)?|delivery(?: time)?)\b[^\n\d]{0,40}(\d+\s*(?:(?:-|~|to|–)\s*\d+\s*)?(?:(?:working|business|calendar)\s+)?(?:days?|weeks?))/i.exec(all)?.[1];
  const known = (ctx.suppliers ?? []).filter((s) => s.name.length > 3 && own.toLowerCase().includes(s.name.toLowerCase()));
  const company = /^(?:from|company|supplier|seller)?:?\s*([A-Z][\w&'., -]{3,90}?\bCo\.?,?\s*(?:Ltd|Limited)\b\.?)/im.exec(own)?.[1];
  const dated = parts.map((p) => (/\b(date|quoted|quotation|issued)\b/i.test(p) && !/\b(valid|until|expir)/i.test(p) ? findDate(p, 'auto') : null)).find((d) => d && !d.ambiguous && d.iso <= ctx.today);
  return settle({
    supplier: known.length === 1 ? known[0]!.name : company?.trim() ?? null, quoted_on: dated?.iso ?? null,
    currency: from ? currencyOf(from) ?? currencyOf(all) : null, price_terms: termOf(from) ?? termOf(all), moq: moq ? pieces(moq) : null,
    shipping: parts.find((p) => /\b(shipping|freight|courier|by sea|by air)\b/i.test(p) && moneyIn(p).length)?.slice(0, 300) ?? null,
    lead_time: lead?.replace(/\s+/g, ' ') ?? null, samples: find(/\bsamples?\b/i), alipay: says(/\bali ?pay\b/i), credit_card: says(/\b(credit cards?|visa|master ?card)\b/i),
    other_payment: other.filter(([re]) => parts.some((p) => re.test(p) && !/\b(no|not|don'?t|cannot|can'?t)\b/i.test(p))).map(([, l]) => l).join(', ') || null,
    link: /https?:\/\/[^\s<>")]+/i.exec(own)?.[0].replace(/[.,;]+$/, '').slice(0, 1000) ?? null
  }, use.flatMap((x) => moneyIn(x.p, rawMoney(all).some(commaDecimal))));
}
/** Plain code read the quote: one unit price and its currency. Otherwise a photo or a PDF goes to the vision model. */
export const quoteAccepted = (r: QuoteRead) => r.unit_price !== null && r.currency !== null;

/** The vision model's answer, checked the same way. */
export function normalizeQuote(data: unknown, ctx: { today: string }): QuoteRead {
  const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const yn = (v: unknown) => (v === true ? 'yes' as const : v === false ? 'no' as const : null);
  const d = str(o.date, 40), on = d ? findDate(d, 'auto')?.iso ?? null : null;
  const cur = str(o.currency, 10);
  const prices = Array.isArray(o.unit_prices) ? o.unit_prices : [];
  const comma = prices.some((v) => typeof v === 'string' && commaDecimal(new RegExp(TOKEN).exec(v)?.[0] ?? ''));
  return settle({ supplier: str(o.supplier, 160), quoted_on: on && on <= ctx.today ? on : null, currency: cur ? currencyOf(cur) : null, price_terms: termOf(str(o.terms, 60) ?? ''), moq: pieces(o.moq),
    shipping: str(o.shipping, 500), lead_time: str(o.lead_time, 200), samples: str(o.samples, 500), alipay: yn(o.alipay), credit_card: yn(o.credit_card), other_payment: str(o.other_payment, 300), link: null },
  prices.map((v) => price(v, comma)).filter((n): n is number => n !== null));
}
/** A vision answer for a quote: the server's own OCR text (read by plain code) or the model's JSON. */
export const readAnswer = (data: unknown, ctx: { today: string; suppliers?: Array<{ name: string }> }): QuoteRead => {
  const t = (data as { ocr_text?: unknown } | null)?.ocr_text;
  return typeof t === 'string' ? readQuote(t, ctx) : normalizeQuote(data, ctx);
};

// ---------------------------------------------------------------- the form (the same fields on the website and in the app)
export type Val = string | boolean;
export type Vals = Record<string, Val>;
export interface FormField { name: string; label: string; type?: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'bool'; options?: Array<[string, string]>; required?: boolean; hint?: string; wide?: boolean; info?: false }
export const NEW = 'new';
export interface FormCtx { items: Array<{ id: string; title: string }>; suppliers: Array<Pick<Supplier, 'id' | 'name' | 'platform' | 'alipay' | 'credit_card' | 'other_payment'>> }

/** A select nobody has answered says so; it never shows the first option as if it was chosen. */
export const choose = (v: unknown, options: Array<[string, string]>): Array<[string, string]> => (v ? options : [['', 'Choose'], ...options]);

export function quoteFields(v: Vals, c: FormCtx): FormField[] {
  const f = (name: string, label: string, o: Partial<FormField> = {}): FormField => ({ name, label, info: false, ...o });
  return [
    f('item_id', 'Product', { type: 'select', required: true, options: choose(v.item_id, [...c.items.map((i): [string, string] => [i.id, i.title]), [NEW, 'A new product']]) }),
    ...(v.item_id === NEW ? [f('item', 'New product', { required: true }), f('requested', 'We asked for this product', { type: 'bool' })] : []),
    f('supplier_id', 'Supplier', { type: 'select', required: true, options: choose(v.supplier_id, [...c.suppliers.map((s): [string, string] => [s.id, `${s.name} (${platformLabel(s.platform)})`]), [NEW, 'A new supplier']]) }),
    ...(v.supplier_id === NEW ? [f('supplier', 'New supplier', { required: true }), f('platform', 'Platform', { type: 'select', required: true, options: choose(v.platform, PLATFORMS) })] : []),
    f('unit_price', 'Unit price', { type: 'number' }), f('currency', 'Currency as quoted', { type: 'select', options: [...new Set([...CURRENCIES, ...(v.currency ? [String(v.currency)] : [])])].map((x) => [x, x]) }),
    f('price_terms', 'Price terms', { type: 'select', options: TERMS }), f('moq', 'MOQ', { type: 'number' }), f('quoted_on', 'Date of the quote', { type: 'date' }), f('lead_time', 'Lead time'),
    f('shipping', 'Shipping'), f('samples', 'Samples'),
    f('alipay', 'Takes Alipay', { type: 'select', required: true, options: ANSWERS }), f('credit_card', 'Takes a credit card', { type: 'select', required: true, options: ANSWERS }),
    f('other_payment', 'Other payment methods'), f('link', 'Link'), f('notes', 'Notes', { type: 'textarea' })
  ];
}
const TEXTS = ['unit_price', 'currency', 'price_terms', 'moq', 'quoted_on', 'lead_time', 'shipping', 'samples', 'other_payment', 'link', 'notes'] as const;
/** The form as it opens: empty, for a product, or on a quote to change. */
export function startVals(q: Quote | null, item: string | null): Vals {
  const v: Vals = { item_id: q?.item_id ?? item ?? '', item: '', requested: false, supplier_id: q?.supplier_id ?? '', supplier: '', platform: '', alipay: q?.alipay ?? 'not_asked', credit_card: q?.credit_card ?? 'not_asked' };
  for (const k of TEXTS) v[k] = q?.[k] === null || q?.[k] === undefined ? '' : String(q[k]);
  return v;
}
/** What is known of a chosen supplier fills its payment answers. */
export function withSupplier(v: Vals, id: string, c: FormCtx): Vals {
  const s = c.suppliers.find((x) => x.id === id);
  return { ...v, supplier_id: id, alipay: s?.alipay ?? 'not_asked', credit_card: s?.credit_card ?? 'not_asked', other_payment: s?.other_payment ?? '' };
}
/** What was read, into the fields the person has not typed in. */
export function fillRead(v: Vals, r: QuoteRead, c: FormCtx, touched: ReadonlySet<string>): Vals {
  let n = { ...v };
  if (r.supplier && !touched.has('supplier_id')) {
    const known = c.suppliers.filter((s) => s.name.toLowerCase() === r.supplier!.toLowerCase());
    n = known.length === 1 ? withSupplier(n, known[0]!.id, c) : { ...n, supplier_id: NEW, supplier: r.supplier };
  }
  for (const k of ['unit_price', 'currency', 'price_terms', 'moq', 'quoted_on', 'lead_time', 'shipping', 'samples', 'alipay', 'credit_card', 'other_payment', 'link'] as const) {
    if (r[k] !== null && !touched.has(k)) n[k] = String(r[k]);
  }
  return n;
}
/** The fields of a quote still empty: each can be marked as asked. */
export const missing = (v: Vals) => ASKABLE.filter(([k]) => !String(v[k] ?? '').trim());
/** What is sent to save; `converted` are the fields as the form's own checks turned them. */
export function quotePayload(converted: Record<string, unknown>, asked: string[], v: Vals): Record<string, unknown> {
  const p: Record<string, unknown> = { ...converted, asked: asked.filter((k) => missing(v).some(([m]) => m === k)) };
  if (p.item_id === NEW) delete p.item_id;
  if (p.supplier_id === NEW) delete p.supplier_id;
  if (p.unit_price === null) p.currency = null;
  return p;
}
