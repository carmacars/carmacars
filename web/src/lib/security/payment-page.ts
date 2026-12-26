import { CHUNK_GUARD_SCRIPT } from '../chunk-guard.ts';
import { OLD_BROWSER_SCRIPT } from '../old-browsers.ts';
import { DOM_GUARD_SCRIPT, HYDRATION_WATCH_SCRIPT } from '../client-error/dom-guard.ts';
import { SOURCE_SCRIPT } from '../track/source.ts';
import { SHELL_MARK_SCRIPT } from '../native/shell.ts';
import { MOTION_PAUSE_SCRIPT } from '../../portable/motion/runtime.ts';
import { cspHeader, securityHeaders } from './csp.ts';

// REQ-1408: the daily check of the payment pages (PCI DSS 6.4.3 and 11.6.1). A page as a payer's browser gets it may hold only
// the scripts listed here, each with its reason, and must carry the security headers of csp.ts unchanged. What the list is for
// and who acts on an alert: docs/security/payment-pages.md. Pure: the reads are in src/server/payment-page.ts.

/** The pages read: the gift card page with its card form, and the two pay pages as they open without a person's own link. */
export const PAYMENT_PAGES = ['/pay/check', '/pay/invoice/check', '/gift-cards'];

/** The attributes our script tags carry. Any other (href on a script inside an svg loads a file) is reported. */
const SCRIPT_ATTRS = new Set(['src', 'async', 'defer', 'nonce', 'id', 'type', 'crossorigin', 'integrity', 'nomodule']);

/** Inline scripts of our own, compared word for word. */
const OWN_INLINE: Array<{ why: string; text: string }> = [
  { why: 'adds what older browsers lack, so the page works', text: OLD_BROWSER_SCRIPT },
  { why: 'reloads a page left open across a release', text: CHUNK_GUARD_SCRIPT },
  { why: 'keeps a translated page from crashing', text: DOM_GUARD_SCRIPT + HYDRATION_WATCH_SCRIPT },
  { why: 'remembers that the person paused motion', text: MOTION_PAUSE_SCRIPT },
  { why: 'keeps where the visit came from, for our own lead forms', text: SOURCE_SCRIPT },
  { why: 'marks a page opened in our phone app', text: SHELL_MARK_SCRIPT }
];

/** Fixed code of the framework and of Cloudflare, by the SHA-256 of its text once the parts that differ per page are taken out.
 *  csp.test.ts makes the React ones again from the installed package, so an upgrade fails there and not on the live site. */
export const FIXED_INLINE: Record<string, string> = {
  'ae43f2863da498ae6e297e928af4b7bb581afa935a8f2f3105606210f5e134c0': 'React: puts a streamed part of the page in its place',
  '7a3c441a297b4368e7168f53d44323873b11a160d3567f2d4695187785c22646': 'React: shows a streamed part of the page',
  'e53a88761f342a08e20f9b94b73d8e8436b90e51addf7c4957a94ae17504f98a': 'React: shows a part of the page again after an error',
  '1c8c044fd61ba420d20d9c528c3c018543fab32c03d2f7db00f6ec8230db3785': 'React: the same, sent with its first call',
  'ee6bb81f4e9fc030a39a7c71affc4d1f2b900baa4b4c7af83361388d7c39599b': 'React: notes when the page was first drawn',
  '89efc667c6dddcd6365ad187d7d596ba9bb77771e94a69eccdae37e5ba921f7e': 'the bot check of the network in front of the site, from our own address under /cdn-cgi/challenge-platform/'
};

const sha256 = async (s: string): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, '0')).join('');

const isJson = (s: string): boolean => { try { JSON.parse(s); return true; } catch { return false; } };

/** Page data the framework hands to its own scripts: the argument must be plain JSON, so it cannot hold code. */
const DATA_CALLS = [
  /^self\.__next_f\.push\(([\s\S]*)\)$/,
  /^\(self\.__next_f=self\.__next_f\|\|\[\]\)\.push\(([\s\S]*)\)$/,
  /^\(globalThis\["TURBOPACK"\] \|\| \(globalThis\["TURBOPACK"\] = \[\]\)\)\.push\(([\s\S]*)\);?$/
];

/** The parts that differ per page, taken out: the ids React passes on, and Cloudflare's nonce, request id and time. */
export const fixedPart = (text: string): string => text
  .replace(/\$R[SCX]\("[^"\\]*"(?:,"[^"\\]*")*\)/g, '')
  .replace(/nonce='[A-Za-z0-9+/=]*'/g, "nonce=''")
  .replace(/__CF\$cv\$params=\{r:'[0-9a-f]*',t:'[A-Za-z0-9+/=]*'\}/g, '__CF$cv$params={}')
  .replace(/main\.js\?ray=[0-9a-f]*'/g, "main.js'")
  .trim();

async function inlineKnown(text: string): Promise<boolean> {
  if (OWN_INLINE.some((o) => o.text.trim() === text)) return true;
  for (const call of DATA_CALLS) { const m = call.exec(text); if (m) return isJson(m[1]!); }
  const rest = fixedPart(text);
  return rest === '' || rest === ';' || (await sha256(rest)) in FIXED_INLINE;
}

/** The attributes of a script tag as the framework writes them (name="value", each once); null for anything else. */
function attributes(s: string): Map<string, string> | null {
  if (!/^([ \t\r\n\f]+[\w-]+(="[^"]*")?)*[ \t\r\n\f]*$/.test(s)) return null;
  const out = new Map<string, string>();
  for (const m of s.matchAll(/\s+([\w-]+)(?:="([^"]*)")?/g)) {
    const k = m[1]!.toLowerCase();
    if (out.has(k) || !(SCRIPT_ATTRS.has(k) || k.startsWith('data-'))) return null;
    out.set(k, m[2] ?? '');
  }
  return out;
}

/** True when a script after this much of the page stands inside an svg or a formula, where a browser reads scripts by other rules. */
function insideDrawing(before: string): boolean {
  let open = 0;
  for (const m of before.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-z][\w-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    if (/^(svg|math)$/i.test(m[2]!) && !m[0].endsWith('/>')) open += m[1] ? -1 : 1;
  }
  return open > 0;
}

export interface PaymentPage { path: string; headers: Headers; html: string }
/** changed: what is not as released; files: our own script files the page names, to be compared with the build's. */
export interface PageCheck { changed: string[]; files: string[]; scripts: number }

/** @param connectOrigins the database origins the server adds to the policy (scripts/vps-server.mjs supabaseOrigin) */
export async function checkPaymentPage(page: PaymentPage, connectOrigins: string[]): Promise<PageCheck> {
  const changed: string[] = [];
  const files = new Set<string>();
  const csp = page.headers.get('content-security-policy') ?? '';
  const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1] ?? '';
  const want: Record<string, string> = { ...securityHeaders(), 'Content-Security-Policy': cspHeader(nonce, { turnstile: true, connectOrigins }) };
  for (const [name, value] of Object.entries(want)) {
    const got = page.headers.get(name);
    if (got !== value) changed.push(`${page.path}: the ${name} header is ${got === null ? 'missing' : 'not the one we send'}`);
  }

  const found: Array<{ attrs: string; body: string; before: string }> = [];
  let from = 0, before = '';
  // a browser ends a script at </script followed by a space, a slash or >, whatever stands behind it
  const rest = page.html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script(?=[\s/>])[^>]*>/gi, (all: string, attrs: string, body: string, at: number) => {
    before += page.html.slice(from, at); from = at + all.length;
    found.push({ attrs, body: body.trim(), before });
    return '';
  });
  if (/<script\b/i.test(rest)) changed.push(`${page.path}: a script tag that does not close`);
  for (const s of found) {
    const attrs = attributes(s.attrs);
    if (!attrs) { changed.push(`${page.path}: a script tag we cannot read`); continue; }
    if (insideDrawing(s.before)) { changed.push(`${page.path}: a script inside a drawing`); continue; }
    // our own code and React's data never hold these; with them a browser may end the script elsewhere than we do
    if (/<!--|<script\b/i.test(s.body)) { changed.push(`${page.path}: a script with another tag inside it`); continue; }
    const src = attrs.get('src');
    if (src !== undefined) {
      if (/^\/_next\/static\/chunks\/[\w.~-]+\.js$/.test(src) && !s.body) files.add(src);
      else changed.push(`${page.path}: a script from ${src.slice(0, 80) || 'an empty address'}`);
    }
    // data for search engines: a browser does not run it
    else if (/^application\/(ld\+)?json$/.test(attrs.get('type') ?? '')) continue;
    else if (!(await inlineKnown(s.body))) changed.push(`${page.path}: a script in the page that is not on the list (${s.body.length} characters, ${(await sha256(fixedPart(s.body))).slice(0, 12)})`);
  }
  for (const m of page.html.matchAll(/static\/chunks\/[\w.~-]+\.js/g)) files.add(`/_next/${m[0]}`);
  return { changed, files: [...files], scripts: found.length };
}
