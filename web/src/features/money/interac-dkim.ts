import { createHash, createPublicKey, verify } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';

// REQ-1354: is this email really from Interac? The e-Transfer notices reach the website through Cloudflare, which adds no
// Authentication-Results header, so Interac's own DKIM signature (RFC 6376) is checked here with the public key Interac
// publishes in DNS. It has to cover the sender, the recipient, the subject and the whole body, and the recipient has to be
// ours: a real notice about someone else's money, sent on to us, does not count. Money is recorded only on a yes.
export interface Signed { ok: boolean; why: string }
type Txt = (name: string) => Promise<string[][]>;
const DOMAINS = ['payments.interac.ca', 'interac.ca'];
const OURS = /^[^@\s]+@(?:[a-z0-9-]+\.)*carmacars\.ca$/;
const MUST_SIGN = ['from', 'to', 'subject'];

interface Header { name: string; raw: string }
/** The one address of a From or To header: what is inside < >, never the name beside it; null when there are more. */
const addressOf = (raw: string): string | null => {
  const v = raw.slice(raw.indexOf(':') + 1).replace(/\r\n/g, '').replace(/"[^"]*"/g, '').trim();
  const a = (/^[^<>,;@]*<([^<>\s]+)>$/.exec(v)?.[1] ?? v).toLowerCase();
  return /^[^@\s<>,;"()]+@[^@\s<>,;"()]+$/.test(a) ? a : null;
};
const split = (raw: string): { headers: Header[]; body: string } => {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\r\n');
  const at = text.indexOf('\r\n\r\n');
  const head = at < 0 ? text : text.slice(0, at);
  const headers: Header[] = [];
  for (const line of head.split('\r\n')) {
    if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1]!.raw += `\r\n${line}`;
    else headers.push({ name: line.split(':')[0]!.trim().toLowerCase(), raw: line });
  }
  return { headers, body: at < 0 ? '' : text.slice(at + 4) };
};
const relaxedHeader = (raw: string): string => {
  const i = raw.indexOf(':');
  return `${raw.slice(0, i).trim().toLowerCase()}:${raw.slice(i + 1).replace(/\r\n/g, '').replace(/[ \t]+/g, ' ').trim()}`;
};
const canonBody = (body: string, how: string): string => {
  const b = how === 'relaxed' ? body.split('\r\n').map((l) => l.replace(/[ \t]+/g, ' ').replace(/ $/, '')).join('\r\n') : body;
  // from the end, never a pattern: a long run of blank lines in the middle would hold the whole site up (REQ-1552)
  let end = b.length;
  while (b.endsWith('\r\n', end)) end -= 2;
  const cut = b.slice(0, end);
  return cut ? `${cut}\r\n` : how === 'relaxed' ? '' : '\r\n';
};
const tagsOf = (value: string): Record<string, string> => Object.fromEntries(value.split(';').map((t) => {
  const i = t.indexOf('=');
  return i < 0 ? ['', ''] : [t.slice(0, i).trim(), t.slice(i + 1).trim()];
}));

async function checkOne(sig: Header, headers: Header[], body: string, txt: Txt): Promise<Signed> {
  const t = tagsOf(sig.raw.slice(sig.raw.indexOf(':') + 1).replace(/\r\n/g, ''));
  const d = (t.d ?? '').toLowerCase();
  if (t.a?.toLowerCase() !== 'rsa-sha256') return { ok: false, why: 'signature of another kind' };
  if (t.l !== undefined) return { ok: false, why: 'signs only a part of the body' };
  if (t.x && Number(t.x) * 1000 < Date.now()) return { ok: false, why: 'signature expired' };
  const names = (t.h ?? '').toLowerCase().split(':').map((h) => h.trim()).filter(Boolean);
  if (!MUST_SIGN.every((h) => names.includes(h))) return { ok: false, why: 'does not sign the sender, recipient and subject' };
  const [ch = 'simple', cb = 'simple'] = (t.c ?? 'simple/simple').toLowerCase().split('/');
  const hash = createHash('sha256').update(canonBody(body, cb), 'utf8').digest('base64');
  if (hash !== (t.bh ?? '').replace(/\s/g, '')) return { ok: false, why: 'the body is not the one signed' };
  // each name takes the lowest header of that name not used yet (RFC 6376 5.4.2); a name with none left signs nothing
  const left = [...headers];
  const picked: string[] = [];
  for (const n of names) {
    const i = left.map((h) => h.name).lastIndexOf(n);
    if (i >= 0) picked.push(left.splice(i, 1)[0]!.raw);
  }
  const bare = sig.raw.replace(/([;:\s]b=)[^;]*/, '$1');
  const data = [...picked.map((r) => (ch === 'relaxed' ? relaxedHeader(r) : r)), ch === 'relaxed' ? relaxedHeader(bare) : bare].join('\r\n');
  if (!/^[a-z0-9._-]+$/i.test(t.s ?? '')) return { ok: false, why: 'no key name' };
  let records: string[][];
  try { records = await txt(`${t.s}._domainkey.${d}`); } catch { return { ok: false, why: 'the key could not be read from DNS' }; }
  for (const rec of records) {
    const p = tagsOf(rec.join('')).p?.replace(/\s/g, '');
    if (!p) continue;
    try {
      const key = createPublicKey({ key: Buffer.from(p, 'base64'), format: 'der', type: 'spki' });
      if (verify('sha256', Buffer.from(data, 'utf8'), key, Buffer.from((t.b ?? '').replace(/\s/g, ''), 'base64'))) return { ok: true, why: `signed by ${d}` };
    } catch { /* not a key: the next record */ }
  }
  return { ok: false, why: 'the signature does not match' };
}

/** Signed by Interac, unchanged, and sent to one of our addresses. `why` is kept on the receipt (sender_check). */
export async function interacSigned(raw: string, txt: Txt = resolveTxt): Promise<Signed> {
  const { headers, body } = split(raw);
  for (const n of MUST_SIGN) if (headers.filter((h) => h.name === n).length !== 1) return { ok: false, why: `not exactly one ${n} header` };
  const from = addressOf(headers.find((h) => h.name === 'from')!.raw);
  if (!DOMAINS.some((d) => from?.endsWith(`@${d}`))) return { ok: false, why: 'not from an Interac address' };
  if (!OURS.test(addressOf(headers.find((h) => h.name === 'to')!.raw) ?? '')) return { ok: false, why: 'not sent to a carmacars.ca address' };
  const sigs = headers.filter((h) => h.name === 'dkim-signature' && DOMAINS.includes((tagsOf(h.raw.slice(h.raw.indexOf(':') + 1).replace(/\r\n/g, '')).d ?? '').toLowerCase()));
  let last: Signed = { ok: false, why: 'no Interac signature' };
  for (const s of sigs.slice(0, 5)) {
    last = await checkOne(s, headers, body, txt);
    if (last.ok) return last;
  }
  return last;
}

/** REQ-1545: signed by the sender's own domain and unchanged (aligned as DMARC does it: the domain, its parent or a part of it). An
 *  insurer's figures are saved by themselves only then: anyone can write an insurer's address in From. */
export const senderSigned = async (raw: string, txt: Txt = resolveTxt): Promise<boolean> => (await signedSender(raw, txt)) !== null;

/** REQ-1552: the address in From as written, signed or not, read from the headers alone: to turn a stranger away before any work. */
export const claimedSender = (raw: string): string | null => {
  const { headers } = split(raw.slice(0, 65_536).split(/\r?\n\r?\n/, 1)[0]!);
  const from = headers.filter((h) => h.name === 'from');
  return from.length === 1 ? addressOf(from[0]!.raw) : null;
};

/** REQ-1552: the address in From when its own domain signed the message, else null: never the envelope, which anyone can write. */
export async function signedSender(raw: string, txt: Txt = resolveTxt): Promise<string | null> {
  const { headers, body } = split(raw);
  for (const n of ['from', 'subject']) if (headers.filter((h) => h.name === n).length !== 1) return null;
  const sender = addressOf(headers.find((h) => h.name === 'from')!.raw);
  const from = sender?.split('@')[1];
  if (!from) return null;
  const sigs = headers.filter((h) => h.name === 'dkim-signature').filter((h) => {
    const d = (tagsOf(h.raw.slice(h.raw.indexOf(':') + 1).replace(/\r\n/g, '')).d ?? '').toLowerCase();
    return d.includes('.') && (d === from || from.endsWith(`.${d}`) || d.endsWith(`.${from}`));
  });
  for (const s of sigs.slice(0, 5)) if ((await checkOne(s, headers, body, txt)).ok) return sender;
  return null;
}
