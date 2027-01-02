// REQ-1536 (owner, Jan 1 2027: Telnyx connects our WhatsApp number): the one door of WhatsApp. The number stays on the phone app and is also
// on Meta's platform through Telnyx, WhatsApp only. Here: the signature check, a delivery read as an event of the phone line, the send and a
// file's bytes. Groups never come this way. Relative imports only: the unit tests run it in Node with a fake fetch.

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
export const e164 = (v: string | null | undefined) => { const d = (v ?? '').replace(/\D/g, ''); return d.length >= 8 && d.length <= 15 ? `+${d}` : null; };
const API = 'https://api.telnyx.com/v2';

/** The delivery is Telnyx's: Ed25519 over "<timestamp>|<raw body>", at most 5 minutes old. */
export async function verifyWhatsapp(raw: string, sig: string | null, ts: string | null, publicKey: string, now = Date.now() / 1000): Promise<boolean> {
  if (!publicKey || !sig || !ts || !/^\d+$/.test(ts) || Math.abs(now - Number(ts)) > 300) return false;
  try {
    const key = await crypto.subtle.importKey('raw', Buffer.from(publicKey, 'base64'), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, Buffer.from(sig, 'base64'), new TextEncoder().encode(`${ts}|${raw}`));
  } catch { return false; }
}

export interface WhatsAppEvent { event_id: string; type: 'message.received' | 'message.delivered'; direction: 'in' | 'out'; quo_id: string; their_number: string | null; text: string; at: string | null }
export interface WhatsAppFile { sender: string; url: string | null; mediaId: string | null; caption: string }
export interface WhatsAppDelivery { ours: string | null; event?: WhatsAppEvent; file?: WhatsAppFile; picture?: boolean; status?: { id: string; status: 'delivered' | 'read' | 'failed'; error: string | null } }
const SAID: Record<string, string> = { image: '(picture)', video: '(video)', audio: '(voice message)', document: '(document)', sticker: '(sticker)', location: '(location)', contacts: '(contact card)' };
const phone = (v: unknown) => e164(str(v) ?? str(obj(v).phone_number) ?? str(obj(arr(v)[0]).phone_number));

/** One delivery. In: what a person sent. Out: what one of us typed on the phone (message.echo). Status: what became of one of ours. */
export function readWhatsapp(raw: unknown): WhatsAppDelivery | null {
  const d = obj(obj(raw).data), p = obj(d.payload), m = obj(p.body), kind = str(d.event_type);
  if (str(p.type)?.toUpperCase() !== 'WHATSAPP') return null;
  if (kind === 'message.finalized' || kind === 'message.read') {
    const id = str(p.id), to = str(obj(arr(p.to)[0]).status) ?? '';
    const status = kind === 'message.read' ? 'read' : to === 'delivered' ? 'delivered' : /fail|undeliver/.test(to) ? 'failed' : null;
    return id && status ? { ours: phone(p.from), status: { id, status, error: str(obj(arr(p.errors)[0]).title) } } : null;
  }
  const out = kind === 'message.echo';
  if (!out && kind !== 'message.received') return null;
  const id = str(m.foreign_id) ?? str(p.id), type = str(m.type) ?? '', said = obj(m[type]);
  // a reaction, an edit, a deletion or a system line asks nothing; a button or list answer is its words
  const text = type === 'text' ? str(said.body) : type === 'button' ? str(said.text)
    : type === 'interactive' ? str(obj(said.button_reply).title) ?? str(obj(said.list_reply).title)
    : SAID[type] ? [SAID[type], str(said.caption)].filter(Boolean).join(' ') : null;
  if (!id || !text || str(m.group_id)) return null;
  const their = out ? phone(p.to) : phone(p.from) ?? phone(m.from), s = Number(m.timestamp);
  const at = Number.isFinite(s) && s > 0 ? new Date(s * 1000).toISOString() : str(p.received_at) ?? str(d.occurred_at);
  return { ours: out ? phone(p.from) : phone(p.to),
    ...((type === 'image' || str(said.mime_type)?.startsWith('image/')) && !out ? { picture: true } : {}),
    event: { event_id: `wa:${id}`, type: out ? 'message.delivered' : 'message.received', direction: out ? 'out' : 'in', quo_id: id, their_number: their, text: text.slice(0, 4000), at },
    ...(!out && their && (type === 'image' || type === 'document') ? { file: { sender: their, url: str(said.url), mediaId: str(said.id), caption: (str(said.caption) ?? '').slice(0, 1000) } } : {}) };
}

/** One message from our number. A first message to somebody who did not write in the last 24 hours must be a template Meta approved (REQ-1500). */
export async function sendWhatsapp(o: { key: string | null | undefined; from: string | null | undefined; to: string; text: string; template?: string | null; params?: string[] | null }, f: typeof fetch = fetch): Promise<{ ok: boolean; error?: string; id?: string | null }> {
  const from = e164(o.from), to = e164(o.to);
  if (!o.key || !from) return { ok: false, error: 'WhatsApp is not connected' };
  if (!to) return { ok: false, error: 'not a phone number' };
  const whatsapp_message = o.template
    ? { type: 'template', template: { name: o.template, language: { policy: 'deterministic', code: 'en' }, components: [{ type: 'body', parameters: (o.params ?? []).map((text) => ({ type: 'text', text })) }] } }
    : { type: 'text', text: { body: o.text.slice(0, 4096), preview_url: false } };
  const r = await f(`${API}/messages/whatsapp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${o.key}` }, body: JSON.stringify({ from, to, whatsapp_message }), signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r) return { ok: false, error: 'WhatsApp did not answer' };
  const d = obj(await r.json().catch(() => null));
  if (r.ok) return { ok: true, id: str(obj(d.data).id) };
  const e = obj(arr(d.errors)[0]);
  return { ok: false, error: `WhatsApp ${r.status}: ${str(e.detail) ?? str(e.title) ?? ''}`.slice(0, 200) };
}

/** The bytes of a photo or document somebody sent. The key goes to the API's own address only. */
export async function whatsappFile(o: { key: string; from: string; file: WhatsAppFile; max: number }, f: typeof fetch = fetch): Promise<Uint8Array | null> {
  const url = o.file.url ?? (o.file.mediaId ? `${API}/whatsapp/media/${encodeURIComponent(o.from)}/${encodeURIComponent(o.file.mediaId)}` : null);
  if (!url?.startsWith('https://')) return null;
  const r = await f(url, { headers: url.startsWith(`${API}/`) ? { authorization: `Bearer ${o.key}` } : {}, signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!r?.ok || Number(r.headers.get('content-length') ?? 0) > o.max) return null;
  const bytes = new Uint8Array(await r.arrayBuffer());
  return bytes.length <= o.max ? bytes : null;
}
