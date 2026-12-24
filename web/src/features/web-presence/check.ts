// REQ-1334 (7545): what a read of a live listing or link says. A page a server can read either has our site on it or not; a page
// that hides its content (most big platforms draw it with a script, or refuse a server) is 'unreadable' and is left to the
// Growth agent or a person, never guessed. Pure (web-presence.test.ts); web/scripts/presence-check.mjs runs it.
export type PageCheck = { result: 'same' | 'no_link' | 'gone' | 'unreadable'; note?: string };
export function readPresence(p: { kind: string; status: number; html: string; phone: string; postal: string }): PageCheck {
  if (p.status === 404 || p.status === 410) return { result: 'gone', note: `The page answers ${p.status}.` };
  if (p.status < 200 || p.status >= 300) return { result: 'unreadable' };
  const site = /carmacars\.ca/i.test(p.html);
  if (p.kind === 'backlink') {
    if (/href=["'][^"']*carmacars\.ca/i.test(p.html)) return { result: 'same' };
    // a page with real text and no link lost it; a near-empty page is drawn by a script
    return p.html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').length > 600 ? { result: 'no_link', note: 'The page no longer links to carmacars.ca.' } : { result: 'unreadable' };
  }
  const phone = p.phone.length === 10 && p.html.replace(/[^0-9]/g, '').includes(p.phone);
  const postal = p.postal !== '' && p.html.replace(/\s+/g, '').toUpperCase().includes(p.postal.replace(/\s+/g, '').toUpperCase());
  return site && phone && postal ? { result: 'same' } : { result: 'unreadable' };
}
