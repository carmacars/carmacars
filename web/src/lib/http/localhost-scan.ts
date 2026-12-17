// REQ-287: the installed app and the saved bookmark carry the public address, never a localhost one. These functions find a
// localhost address (localhost, 127.x, 0.0.0.0, [::1], with or without a port) in a page's head, the web app manifest and
// the response headers. `own` is an origin to leave out (a test server that is itself on localhost).
const LOCAL = /(?:\bhttps?:\/\/|\/\/|["'=\s(,]|^)(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(?::\d{1,5})?(?![\w-])/gi;

export function localhostIn(text: string, own?: string): string[] {
  const ownHost = own ? new URL(own).host.toLowerCase() : null;
  const out: string[] = [];
  for (const m of text.matchAll(LOCAL)) {
    const hit = m[0].replace(/^["'=\s(,]/, '');
    const host = hit.replace(/^(?:https?:)?\/\//i, '').toLowerCase();
    if (ownHost && host === ownHost) continue;
    out.push(hit);
  }
  return out;
}

/** The text between <head> and </head> (the whole page when there is no head). */
export function headOf(html: string): string {
  const m = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  return m ? m[1]! : html;
}

export interface Scanned { head?: string; manifest?: string; headers?: Record<string, string | string[] | undefined> }

/** Every place a localhost address showed up, named by where: "head: http://localhost:3000/x". */
export function scanForLocalhost(s: Scanned, own?: string, skipHeaders: string[] = []): string[] {
  const out: string[] = [];
  if (s.head) for (const h of localhostIn(headOf(s.head), own)) out.push(`head: ${h}`);
  if (s.manifest) for (const h of localhostIn(s.manifest, own)) out.push(`manifest: ${h}`);
  for (const [k, v] of Object.entries(s.headers ?? {})) {
    if (skipHeaders.includes(k.toLowerCase())) continue;
    for (const h of localhostIn(Array.isArray(v) ? v.join('\n') : (v ?? ''), own)) out.push(`header ${k}: ${h}`);
  }
  return out;
}
