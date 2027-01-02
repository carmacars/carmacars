// Release 42: inbound email without Workers Paid (docs/hosting/off-cloudflare.md, section 2.5). Cloudflare Email Routing
// (free) hands each message sent to in.carmacars.ca to a small Email Worker on the free plan
// (infra/cloudflare/email-forwarder), which POSTs the raw message to /api/inbound/email on the company's server, signed
// with a shared secret. The Node entry (scripts/vps-server.mjs) checks the signature here and then does exactly what the
// Worker entry's email() does (custom-worker.ts): an inbox with automatic answers goes to /api/inbound/ask first, and
// anything else, or an address that is not such an inbox, to the Turo reader /api/inbound/turo.
// REQ-999 (6394): every message not for trips@ is first kept (/api/inbound/store: card and ID numbers taken out, tied to its
// renter, owner and booking). A bank's e-Transfer notice goes to etransfer_receipts there and stops: it is not a lead.
// The secret is derived from LINK_SIGNING_KEY with a fixed label, so the forwarder never holds the key itself and the
// owner has no new secret to create. No imports: this runs in the Node entry, in the app and in the unit test.

export const INBOUND_PATH = '/api/inbound/email';
export const SIGNATURE_HEADER = 'x-cc-signature';
export const INBOUND_LABEL = 'carmacars-inbound-email-v1';
export const MAX_INBOUND_BYTES = 1_000_000;
/** A signature older or newer than this is refused (a captured request cannot be sent again later). */
export const MAX_SKEW_S = 300;

async function hmacHex(secret: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The forwarder's secret: HMAC of a fixed label with LINK_SIGNING_KEY (the deploy gives the Worker this value only). */
export function inboundSecret(linkSigningKey: string): Promise<string> {
  return hmacHex(linkSigningKey, INBOUND_LABEL);
}

/** What is signed: the time, the envelope and the whole message, so none of them can be changed on the way. */
const signed = (t: number, from: string, to: string, raw: string) => `${t}\n${from}\n${to}\n${raw}`;

/** The header the forwarder sends: `t=<unix seconds>,v1=<hex HMAC-SHA256>`. */
export async function signInbound(secret: string, t: number, from: string, to: string, raw: string): Promise<string> {
  return `t=${t},v1=${await hmacHex(secret, signed(t, from, to, raw))}`;
}

/** True when the header was made with the secret for exactly this message, within MAX_SKEW_S of now. Constant time. */
export async function verifyInbound(secret: string, header: string | null | undefined, from: string, to: string, raw: string, nowS: number): Promise<boolean> {
  const m = /^t=(\d{9,11}),v1=([0-9a-f]{64})$/.exec((header ?? '').trim());
  if (!secret || !m) return false;
  const t = Number(m[1]);
  if (Math.abs(nowS - t) > MAX_SKEW_S) return false;
  const want = await hmacHex(secret, signed(t, from, to, raw));
  const got = m[2]!;
  let d = 0;
  for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return d === 0;
}

// REQ-977 (6463): a receipt with phone photos is 2 to 25 MB. The forwarder cannot read that within the free plan's CPU time,
// so for receipts@ it streams the message to the server unread (FixedLengthStream) and signs the envelope and the exact
// size instead of the whole message (TLS carries the body). Such a signature is good for receipts@ only and only when the
// body has exactly that many bytes; Cloudflare Email Routing takes messages up to 25 MiB.
export const STREAM_HEADER = 'x-cc-stream';
export const MAX_RECEIPT_BYTES = 25 * 1024 * 1024;
export const isReceiptsAddress = (to: string) => /^receipts@/i.test(to.trim());
/** REQ-1552 (8034): tickets@ takes parking tickets and camera notices, as large as a receipt and the same way. */
export const isTicketsAddress = (to: string) => /^tickets@/i.test(to.trim());
/** The two inboxes that take photos and PDFs: streamed, up to 25 MB, never answered. */
export const isFilesAddress = (to: string) => isReceiptsAddress(to) || isTicketsAddress(to);
const signedStream = (t: number, from: string, to: string, size: number) => `${t}\n${from}\n${to}\nstream:${size}`;
export async function signInboundStream(secret: string, t: number, from: string, to: string, size: number): Promise<string> {
  return `t=${t},v1=${await hmacHex(secret, signedStream(t, from, to, size))}`;
}
/** True for a streamed receipts@ or tickets@ message whose size and envelope were signed with the secret, within MAX_SKEW_S. */
export async function verifyInboundStream(secret: string, header: string | null | undefined, from: string, to: string, size: number, nowS: number): Promise<boolean> {
  const m = /^t=(\d{9,11}),v1=([0-9a-f]{64})$/.exec((header ?? '').trim());
  if (!secret || !m || !isFilesAddress(to) || !Number.isInteger(size) || size <= 0 || size > MAX_RECEIPT_BYTES) return false;
  const t = Number(m[1]);
  if (Math.abs(nowS - t) > MAX_SKEW_S) return false;
  const want = await hmacHex(secret, signedStream(t, from, to, size));
  const got = m[2]!;
  let d = 0;
  for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return d === 0;
}

export interface InboundMessage { from: string; to: string; raw: string }
/** The envelope sender of Interac's notices (notify@payments.interac.ca, bounces at mail.payments.interac.ca). */
export const INTERAC_SENDER = /@(?:[a-z0-9-]+\.)*interac\.ca>?\s*$/i;
export interface InboundReply { subject: string; text: string; in_reply_to: string | null }
/** Posts the raw message to one of the app's inbound routes (with the jobs' token) and gives its status and JSON. */
export type InboundPost = (path: '/api/inbound/store' | '/api/inbound/ask' | '/api/inbound/turo' | '/api/inbound/receipts' | '/api/inbound/tickets', m: InboundMessage) => Promise<{ status: number; json: unknown }>;
/** 200: taken (with the automatic answer to send back, when there is one). 413: too large, refuse it. 502: the app could
 *  not take it, so the forwarder fails and the sender tries again. */
export interface InboundResult { status: 200 | 413 | 502; reply: InboundReply | null }

/** The Worker entry's email() as a function: the same two routes in the same order with the same outcomes. */
export async function routeInbound(m: InboundMessage, post: InboundPost): Promise<InboundResult> {
  // REQ-977 (6463): receipts@ takes receipt photos from staff (Expenses > Receipts sent in), up to 25 MB; never an automatic answer
  // REQ-1552 (8034): tickets@ takes notices from staff and the senders an Admin lists
  if (isFilesAddress(m.to)) {
    if (m.raw.length > MAX_RECEIPT_BYTES) return { status: 413, reply: null };
    const r = await post(isTicketsAddress(m.to) ? '/api/inbound/tickets' : '/api/inbound/receipts', m);
    return { status: r.status === 413 ? 413 : r.status >= 200 && r.status < 300 ? 200 : 502, reply: null };
  }
  if (m.raw.length > MAX_INBOUND_BYTES) return { status: 413, reply: null };
  if (!/^trips@/i.test(m.to)) {
    // kept first; the app failing is a 502 so the sender tries again (the store, the lead and the receipt each keep a message once)
    const s = await post('/api/inbound/store', m);
    if (s.status >= 500) return { status: 502, reply: null };
    // an Interac e-Transfer notice is money, not a customer: the store put it in etransfer_receipts; it never reaches the
    // automatic answers or the leads, even when its wording was not read (Dec 11: a $1,000 deposit notice became a lead)
    if ((s.json as { etransfer?: boolean } | null)?.etransfer === true || INTERAC_SENDER.test(m.from)) return { status: 200, reply: null };
    const a = await post('/api/inbound/ask', m);
    if (a.status !== 404) {
      const r = (a.json as { reply?: InboundReply } | null)?.reply;
      return { status: 200, reply: r && typeof r.subject === 'string' && typeof r.text === 'string' ? { subject: r.subject, text: r.text, in_reply_to: r.in_reply_to ?? null } : null };
    }
  }
  const r = await post('/api/inbound/turo', m);
  if (r.status === 413) return { status: 413, reply: null };
  return { status: r.status >= 200 && r.status < 300 ? 200 : 502, reply: null };
}
