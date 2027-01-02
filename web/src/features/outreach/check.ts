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
const REFUSES: RegExp[] = [
  /\bno (?:unsolicited|solicitation|soliciting|cold)\b[^.\n]{0,80}/i,
  /\b(?:do not|don['’]t|please do not|not to) (?:send|e-?mail|contact|solicit)\b[^.\n]{0,60}\b(?:unsolicited|solicit\w*|marketing|promotion\w*|commercial|sales|advertis\w*|press releases?)\b[^.\n]{0,40}/i,
  /\b(?:do(?:es)? not|don['’]t|will not|cannot) (?:accept|want|wish to receive|respond to|reply to)\b[^.\n]{0,60}\b(?:unsolicited|solicit\w*|marketing|promotion\w*|commercial|sales pitch\w*|guest posts?|contributed (?:articles?|content)|press releases?)\b[^.\n]{0,40}/i,
  /\bunsolicited (?:e-?mails?|messages?|pitches|submissions?|articles?|offers?)\b[^.\n]{0,40}\b(?:not|deleted|ignored|refused)\b[^.\n]{0,40}/i
];

export interface PageFound { shown: boolean; named: boolean; refuses: string | null }
export function readContactPage(html: string, want: { email: string; organization: string }): PageFound {
  // hidden parts a visitor never sees do not count as published
  const visible = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*\bdata-cfemail="([0-9a-f]{6,400})"[^>]*>/gi, (_, h: string) => ` ${cfMail(h)} `);
  const links: string[] = [...visible.matchAll(/href\s*=\s*["']\s*mailto:([^"'?]+)/gi)].map((m) => { const s = decode(m[1]!); try { return decodeURIComponent(s); } catch { return s; } })
    .concat([...visible.matchAll(/\/cdn-cgi\/l\/email-protection#([0-9a-f]{6,400})/gi)].map((m) => cfMail(m[1]!)));
  const text = decode(visible.replace(/<\/?(?:b|i|strong|em|span|a|wbr)\b[^>]*>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/[ \t\r\f\v\u00a0]+/g, ' ');
  const mail = want.email.toLowerCase();
  const all: string[] = `${links.join(' ')} ${text}`.toLowerCase().match(/[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g) ?? [];
  // the business's name, without "Inc." and the like, in the words of the page (its title included)
  const name = words(want.organization).replace(/\b(inc|ltd|limited|corp|corporation|co|company|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const refuses = REFUSES.map((r) => r.exec(text)?.[0]).find(Boolean) ?? null;
  return { shown: all.includes(mail), named: name.length >= 3 && ` ${words(text.replace(/\S+@\S+/g, ' '))} `.includes(` ${name} `), refuses: refuses ? refuses.trim().slice(0, 160) : null };
}
