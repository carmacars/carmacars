// AI auto-replies on Meta's channels (release 36, migration 2110): the webhook's pure part. Meta posts Messenger (object
// "page"), Instagram direct messages (object "instagram") and WhatsApp (object "whatsapp_business_account") to one address,
// signed with the app secret (X-Hub-Signature-256: HMAC-SHA256 of the raw body). Here: the signature check, the incoming
// text messages read from a delivery (echoes of our own messages, reactions, media without text left out), and the
// answers sent back through the Graph API (Messenger and Instagram with the Page token, WhatsApp with its own token).
// Relative imports only: the unit tests run it in Node with a fake fetch.

export type MetaChannel = 'messenger' | 'instagram' | 'whatsapp';
export interface Incoming { channel: MetaChannel; sender: string; text: string; to: string | null; id: string | null }

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
/** The delivery is Meta's: the signature over the raw body with the app secret, compared in constant time. */
export async function verifyMetaSignature(raw: string, header: string | null, secret: string): Promise<boolean> {
  if (!secret || !header || !/^sha256=[0-9a-f]{64}$/i.test(header)) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const got = header.slice(7).toLowerCase();
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0 && got.length === want.length;
}

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The text messages people sent, from one delivery. */
export function incomingMessages(body: unknown): Incoming[] {
  const b = obj(body), out: Incoming[] = [];
  const kind = str(b.object);
  for (const e of arr(b.entry).map(obj)) {
    if (kind === 'page' || kind === 'instagram') {
      for (const m of arr(e.messaging).map(obj)) {
        const msg = obj(m.message);
        if (msg.is_echo === true || msg.is_deleted === true) continue;
        const text = str(msg.text), sender = str(obj(m.sender).id);
        if (text && sender) out.push({ channel: kind === 'page' ? 'messenger' : 'instagram', sender, text: text.slice(0, 2000), to: str(obj(m.recipient).id), id: str(msg.mid) });
      }
    } else if (kind === 'whatsapp_business_account') {
      for (const c of arr(e.changes).map(obj)) {
        const v = obj(c.value);
        const to = str(obj(v.metadata).phone_number_id);
        for (const m of arr(v.messages).map(obj)) {
          const text = m.type === 'text' ? str(obj(m.text).body) : null, sender = str(m.from);
          if (text && sender) out.push({ channel: 'whatsapp', sender, text: text.slice(0, 2000), to, id: str(m.id) });
        }
      }
    }
  }
  return out;
}

/** REQ-524: the WhatsApp calls people started, from one delivery (field "calls": one event "connect" when the call rings us).
 *  A call we started (direction BUSINESS_INITIATED) or the end of a call is left out. */
export interface IncomingCall { id: string; from: string; to: string | null }
export function incomingCalls(body: unknown): IncomingCall[] {
  const b = obj(body), out: IncomingCall[] = [];
  if (str(b.object) !== 'whatsapp_business_account') return out;
  for (const e of arr(b.entry).map(obj)) {
    for (const c of arr(e.changes).map(obj)) {
      const v = obj(c.value);
      const to = str(obj(v.metadata).phone_number_id);
      for (const k of arr(v.calls).map(obj)) {
        const id = str(k.id), from = str(k.from), event = str(k.event), dir = str(k.direction);
        if (!id || !from || (event ?? 'connect').toLowerCase() !== 'connect' || (dir && dir.toUpperCase() === 'BUSINESS_INITIATED')) continue;
        out.push({ id, from, to });
      }
    }
  }
  return out;
}

const GRAPH = 'https://graph.facebook.com';
/** An answer back on the channel it came from. */
export async function sendMetaReply(o: { channel: MetaChannel; to: string; text: string; version: string; pageToken?: string | null; whatsappToken?: string | null; whatsappPhoneId?: string | null; template?: string | null; params?: string[] | null },
  f: typeof fetch = fetch): Promise<{ ok: boolean; error?: string }> {
  const text = o.text.slice(0, o.channel === 'whatsapp' ? 4096 : 1000);
  let url: string, token: string | null | undefined, body: J;
  if (o.channel === 'whatsapp') {
    if (!o.whatsappPhoneId) return { ok: false, error: 'no WhatsApp number id' };
    url = `${GRAPH}/${o.version}/${o.whatsappPhoneId}/messages`; token = o.whatsappToken;
    // REQ-1500: a first message to somebody who did not write in the last 24 hours must be one of the templates Meta approved
    body = o.template
      ? { messaging_product: 'whatsapp', to: o.to.replace(/^\+/, ''), type: 'template', template: { name: o.template, language: { code: 'en' }, components: [{ type: 'body', parameters: (o.params ?? []).map((t) => ({ type: 'text', text: t })) }] } }
      : { messaging_product: 'whatsapp', to: o.to, type: 'text', text: { body: text, preview_url: false } };
  } else {
    url = `${GRAPH}/${o.version}/me/messages`; token = o.pageToken;
    body = { recipient: { id: o.to }, messaging_type: 'RESPONSE', message: { text } };
  }
  if (!token) return { ok: false, error: 'no token' };
  const r = await f(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r) return { ok: false, error: 'Meta did not answer' };
  if (r.ok) return { ok: true };
  const d = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
  return { ok: false, error: `Meta ${r.status}: ${d.error?.message ?? ''}`.slice(0, 200) };
}

/** REQ-1018 (6520): photos and PDFs sent on WhatsApp (an image or a document, with its caption), for the vendor invoice bot. */
export interface IncomingMedia { sender: string; to: string | null; id: string | null; mediaId: string; mime: string | null; caption: string }
export function incomingMedia(body: unknown): IncomingMedia[] {
  const b = obj(body), out: IncomingMedia[] = [];
  if (str(b.object) !== 'whatsapp_business_account') return out;
  for (const e of arr(b.entry).map(obj)) {
    for (const c of arr(e.changes).map(obj)) {
      const v = obj(c.value);
      const to = str(obj(v.metadata).phone_number_id);
      for (const m of arr(v.messages).map(obj)) {
        if (m.type !== 'image' && m.type !== 'document') continue;
        const media = obj(m[m.type as string]);
        const mediaId = str(media.id), sender = str(m.from);
        if (mediaId && sender) out.push({ sender, to, id: str(m.id), mediaId, mime: str(media.mime_type), caption: (str(media.caption) ?? '').slice(0, 1000) });
      }
    }
  }
  return out;
}

/** The bytes of a WhatsApp photo or document: its address from the Graph API, then the file, both with the WhatsApp token. */
export async function fetchWhatsAppMedia(o: { mediaId: string; version: string; token: string; max: number }, f: typeof fetch = fetch): Promise<Uint8Array | null> {
  const auth = { authorization: `Bearer ${o.token}` };
  const meta = await f(`${GRAPH}/${o.version}/${encodeURIComponent(o.mediaId)}`, { headers: auth, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!meta?.ok) return null;
  const j = (await meta.json().catch(() => ({}))) as { url?: string; file_size?: number };
  if (!j.url || !/^https:\/\/[a-z0-9.-]+\.(fbsbx|facebook|whatsapp)\.(com|net)\//i.test(j.url) || (j.file_size ?? 0) > o.max) return null;
  const file = await f(j.url, { headers: auth, signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!file?.ok) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  return bytes.length <= o.max ? bytes : null;
}
