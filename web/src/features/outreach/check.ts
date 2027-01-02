// REQ-1562 (8015): does a business show this address on its own page, and does the page ask not to be written to? Canada's
// anti-spam law lets us write to a published business address only when both are true. Pure, so the unit test runs it in Node.
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', commat: '@', period: '.' };
const decode = (s: string) => s.replace(/&#(\d{1,6});/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
  .replace(/&#x([0-9a-f]{1,5});/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16))).replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m);
/** Cloudflare's "email protected" marks: the visitor sees the address, so it is published. */
function cfMail(hex: string): string {
  const k = parseInt(hex.slice(0, 2), 16);
  let out = '';
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k);
  return out;
}
const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const MAIL = '(?:e-?mails?|messages?|pitches|submissions?|articles?|offers?|calls?|letters?)';
const SELL = '(?:unsolicited|solicit\\w*|marketing|promotion\\w*|commercial|sales|advertis\\w*|spam|guest posts?|contributed (?:articles?|content)|press releases?)';
const REFUSES: RegExp[] = [
  /\bno (?:unsolicited|solicit\w*|cold|spam|marketing|promotional|sales|commercial)\b[^.]{0,80}/i,
  new RegExp(`\\b(?:do(?:es)? not|don['’]t|doesn['’]t|will not|won['’]t|cannot|can['’]t|not to|never) (?:\\w+ ){0,3}?(?:send|e-?mail|contact|solicit|accept|want|receive|respond|reply|use|take|publish)\\b[^.]{0,60}\\b${SELL}\\b[^.]{0,40}`, 'i'),
  new RegExp(`\\bunsolicited ${MAIL}\\b[^.]{0,40}\\b(?:not|deleted|ignored|refused)\\b[^.]{0,40}`, 'i'),
  new RegExp(`\\bnot (?:be used )?(?:for|to) (?:\\w+ ){0,3}?${SELL}\\b[^.]{0,40}`, 'i')
];
/** Removes each part from `open` to `close` in one pass (a page made to be slow cannot hold the job up). */
function cut(s: string, open: RegExp, close: (m: string) => string): string {
  let out = '', at = 0;
  const low = s.toLowerCase();
  for (const m of s.matchAll(open)) {
    if (m.index < at) continue;
    const end = low.indexOf(close(m[0].toLowerCase()), m.index + m[0].length);
    out += `${s.slice(at, m.index)} `;
    if (end < 0) return out;
    at = end;
  }
  return out + s.slice(at);
}
/** What is read of a page: a contact page is far smaller. */
const MAX_HTML = 600_000;

export interface PageFound { shown: boolean; named: boolean; person: boolean; refuses: string | null }
export function readContactPage(html: string, want: { email: string; organization: string; person?: string | null }): PageFound {
  const page = html.slice(0, MAX_HTML);
  // hidden parts a visitor never sees do not count as published
  const visible = cut(cut(page, /<!--/g, () => '-->'), /<(?:script|style|noscript|template)\b/gi, (m) => `</${m.slice(1)}`)
    .replace(/<[^<>]{0,800}\bdata-cfemail="([0-9a-f]{6,400})"[^<>]{0,800}>/gi, (_, h: string) => ` ${cfMail(h)} `);
  const links: string[] = [...visible.matchAll(/href\s{0,5}=\s{0,5}["']\s{0,5}mailto:([^"'?<>]{3,300})/gi)].map((m) => { const s = decode(m[1]!); try { return decodeURIComponent(s); } catch { return s; } })
    .concat([...visible.matchAll(/\/cdn-cgi\/l\/email-protection#([0-9a-f]{6,400})/gi)].map((m) => cfMail(m[1]!)));
  // a block ends a sentence; a line break in the source does not
  const text = decode(visible.replace(/<\/?(?:b|i|strong|em|span|a|wbr)\b[^<>]{0,2000}>/gi, '').replace(/<[^<>]+>/g, ' . ')).replace(/[\s\u00a0]+/g, ' ');
  const mail = want.email.toLowerCase();
  const all: string[] = `${links.join(' ')} ${text}`.toLowerCase().split(/[^a-z0-9._%+'@-]+/).map((w) => w.replace(/^[.'-]+|[.'-]+$/g, ''));
  // the page names the business, without "Inc." and the like. Whose website it is, the database decides from the domain
  const name = words(want.organization).replace(/\b(inc|ltd|limited|corp|corporation|co|company|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const title = [/<title[^<>]{0,200}>([^<]{1,300})/i.exec(page)?.[1], /<meta[^<>]{0,200}og:site_name["'][^<>]{0,50}content=["']([^"'<>]{1,200})/i.exec(page)?.[1]].filter(Boolean).join(' ');
  // an address is not a name
  const seen = ` ${words(decode(title))} ${words(text.replace(/[^\s@]{1,100}@[^\s@]{1,200}/g, ' '))} `, person = words(want.person ?? '');
  const refuses = REFUSES.map((r) => r.exec(text)?.[0]).find(Boolean) ?? null;
  return { shown: all.includes(mail), named: name.length >= 3 && seen.includes(` ${name} `), person: person.length >= 2 && seen.includes(` ${person} `), refuses: refuses ? refuses.trim().slice(0, 160) : null };
}
