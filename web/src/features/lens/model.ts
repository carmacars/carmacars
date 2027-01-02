// Lens (REQ-1096, REQ-1097): the site's own page analytics, written for this site and not taken from a service. What it
// records, what it never records, and the checks the browser and the server share. No imports: it runs in the browser's
// recorder, in the route that stores it and in the unit tests.
//
// Recorded only with analytics consent (the cookie banner's choice), on public pages only, and never what a person types:
// clicks (where, and which kind of element), rage clicks, dead clicks, how far down the page they read, and a masked copy
// of the page (inputs emptied, emails and phone numbers hidden, no scripts) so staff can see what they saw.

/** Pages Lens never records: every page that is about one person (account, booking, pay, sign, owner, partner, staff). */
const SKIP = /^\/(admin|va|field|staff|staff-restore|suspended-pay|investor|investors|owner|partners\/portal|partner-invite|partner-widget|partner-feed|account|sign|sign-in|sign-document|create-account|reset-password|update-password|verify|two-step|oauth|auth|pay|read-only|d|p|r|t|files|api|link-expired|returned|review|my-request|continue|choose-portal|unsubscribe|go|call|kiosk|meet|requirements|live-map|app-check|alerts|saved|cutout|incident|fb|notes|renter|checkout|book|contact|list-your-car|careers|gift-cards|accident-help|my-bookings|request|offer|booking)(\/|$)/i;
/** A language prefix on an address (/fr/cars): the rest decides. */
const LANG = /^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/i;
export function lensSkip(path: string): boolean {
  if (!path.startsWith('/')) return true;
  const rest = path.replace(LANG, '') || '/';
  return SKIP.test(path) || SKIP.test(rest);
}

/** A Supabase session cookie is present: the person is signed in, so the page may show their name, bookings and amounts. */
export function signedInCookie(cookie: string): boolean { return /(?:^|;\s*)sb-[a-z0-9]+-auth-token(?:\.\d+)?=/.test(cookie); }

export type LensDevice = 'phone' | 'tablet' | 'desktop';
/** The layout a page was drawn in decides which heat map a click belongs to, so the width decides, not the browser's name. */
export function deviceOfWidth(w: number): LensDevice { return w < 600 ? 'phone' : w < 1024 ? 'tablet' : 'desktop'; }

// ------------------------------------------------------------------ masking
const EMAIL = /[^\s@<>"']{1,64}@[^\s@<>"']{1,255}\.[a-z]{2,}/gi;
const PHONE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g;
const LONG_NUMBER = /\d(?:[\s-]?\d){8,}/g;
/** Text as the copy keeps it: an email, a phone number or a long number (a card, a licence) becomes dots. */
export function maskText(s: string): string {
  return s.replace(EMAIL, '••••@••••').replace(PHONE, '•••-•••-••••').replace(LONG_NUMBER, '••••••••');
}

// ------------------------------------------------------------------ rage clicks
export interface Rage { hit(x: number, y: number, t: number): boolean }
/** Three clicks within a second and 40 pixels of each other: the person is angry, or the page did not answer. True on the
 *  third click and on every one after it that keeps the pace. */
export function createRage(o: { count?: number; ms?: number; px?: number } = {}): Rage {
  const count = o.count ?? 3, ms = o.ms ?? 1000, px = o.px ?? 40;
  let hits: Array<[number, number, number]> = [];
  return {
    hit(x, y, t) {
      hits = hits.filter((h) => t - h[2] <= ms && Math.hypot(h[0] - x, h[1] - y) <= px);
      hits.push([x, y, t]);
      return hits.length >= count;
    }
  };
}

// ------------------------------------------------------------------ what the browser sends
export interface LensClick { k: 'c' | 'r' | 'd'; x: number; y: number; sel: string; t: number }
export interface LensPos { sx: number; sy: number; cx: number; cy: number; vw: number; vh: number; dh: number; path: string }
export interface LensBatch {
  sid: string; vid: string; pv: string; path: string; dev: LensDevice; vw: number; vh: number; dh: number; depth: number; act: number;
  clicks: LensClick[];
  /** the replay track: [milliseconds from the page's start, 0 move | 1 scroll | 2 click, a, b] */
  track?: number[][];
  /** the masked page, gzip then base64 */
  z?: string;
  /** a frame for a staff member watching now */
  live?: boolean; pos?: LensPos;
  /** only asking whether anyone is watching */
  poll?: boolean;
  /** the page just opened (answered from memory: no database call) / the page is closing */
  start?: boolean; fin?: boolean;
}
export const MAX_LENS_BYTES = 320_000;
export const MAX_Z_CHARS = 230_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo);
const cut = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').slice(0, n) : '');

/** The batch as the database expects it, or null when it is not one: every number clamped, every string cut short, the track
 *  and the clicks capped, the page's address kept without its query (a query can carry a token or an email). */
export function cleanLens(raw: unknown): LensBatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.sid !== 'string' || !UUID.test(r.sid) || typeof r.vid !== 'string' || !UUID.test(r.vid)) return null;
  const path = cut(r.path, 300).split(/[?#]/)[0]!;
  if (!path.startsWith('/') || lensSkip(path)) return null;
  const pv = typeof r.pv === 'string' && UUID.test(r.pv) ? r.pv : '';
  if (!pv && !r.poll) return null;
  const vw = int(r.vw, 200, 4000);
  const out: LensBatch = { sid: r.sid, vid: r.vid, pv: pv || r.sid, path, dev: deviceOfWidth(vw), vw, vh: int(r.vh, 200, 4000), dh: int(r.dh, 0, 200_000),
    depth: int(r.depth, 0, 100), act: int(r.act, 0, 6 * 3600_000), clicks: [] };
  if (Array.isArray(r.clicks)) {
    for (const c of r.clicks.slice(0, 40)) {
      if (!c || typeof c !== 'object') continue;
      const k = (c as LensClick).k;
      if (k !== 'c' && k !== 'r' && k !== 'd') continue;
      out.clicks.push({ k, x: int((c as LensClick).x, 0, 1000), y: int((c as LensClick).y, 0, 200_000), sel: cut((c as LensClick).sel, 80), t: int((c as LensClick).t, 0, 6 * 3600_000) });
    }
  }
  if (Array.isArray(r.track)) {
    const tr: number[][] = [];
    for (const e of r.track.slice(0, 400)) {
      if (!Array.isArray(e) || e.length < 3) continue;
      tr.push([int(e[0], 0, 6 * 3600_000), int(e[1], 0, 2), int(e[2], 0, 200_000), int(e[3], 0, 200_000)]);
    }
    if (tr.length) out.track = tr;
  }
  if (typeof r.z === 'string' && r.z.length > 20 && r.z.length <= MAX_Z_CHARS && /^[A-Za-z0-9+/=]+$/.test(r.z)) out.z = r.z;
  if (r.live === true) out.live = true;
  if (r.poll === true) out.poll = true;
  if (r.start === true) out.start = true;
  if (r.fin === true) out.fin = true;
  if (r.pos && typeof r.pos === 'object') {
    const p = r.pos as Record<string, unknown>;
    out.pos = { sx: int(p.sx, 0, 10_000), sy: int(p.sy, 0, 200_000), cx: int(p.cx, 0, 10_000), cy: int(p.cy, 0, 10_000), vw, vh: out.vh, dh: out.dh, path };
  }
  return out;
}

// ------------------------------------------------------------------ the copy, before staff see it
/** What a staff screen draws, whatever was stored: no script, no event attribute, no script address, no meta refresh, no
 *  frames, no forms to submit. The viewer is also a sandbox without scripts; this keeps a forged copy from being anything
 *  but a picture. Pure text work on purpose: the Worker and Node both run it. */
export function sanitizeCopy(html: string): string {
  let s = html;
  // only elements that have an end tag: base, meta, embed and frame have none, so "up to the end tag or the end of the text" took
  // the whole page with them, and the recorder puts a base first in every copy: every replay, heat map and live screen was blank (REQ-1245)
  // again until nothing changes: a removed tag can leave the halves of another one side by side
  for (let was = ''; was !== s;) {
    was = s;
    s = s.replace(/<(script|noscript|iframe|object|frameset|applet|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
    s = s.replace(/<(script|iframe|object|embed|frame|base|meta|link\b[^>]*rel=["']?(?:preload|modulepreload|prefetch|dns-prefetch|preconnect))[^>]*>/gi, '');
  }
  s = s.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/\s(href|src|action|formaction|xlink:href|data|srcdoc)\s*=\s*(["']?)\s*(?:javascript|vbscript|data:text\/html)[^"'>\s]*\2/gi, ' $1="#"');
  // link addresses go too: one can hold a private token (copies stored before the recorder dropped them)
  s = s.replace(/<(?:a|area)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi, (m) => m.replace(/\s((?:xlink:)?href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ' $1="#"'));
  s = s.replace(/\sstyle\s*=\s*("[^"]*"|'[^']*')/gi, (m) => (/expression\s*\(|javascript:|url\(\s*["']?\s*javascript/i.test(m) ? '' : m));
  s = s.replace(/>([^<]+)</g, (_m, t: string) => `>${maskText(t)}<`).replace(/^([^<]+)</, (_m, t: string) => `${maskText(t)}<`);
  // the numbers that draw an icon are not a phone number: masked, the icon was broken in every copy (REQ-1245)
  return s.split(/(\s(?:d|points|viewBox|transform|style|offset|(?:stroke|font|letter)-[a-z]+|width|height|x|y|x1|x2|y1|y2|cx|cy|dx|dy|r|rx|ry)="[\d\s.,a-zA-Z()%:;#+-]*")/).map((x, i) => (i % 2 ? x : maskText(x))).join('');
}

/** The page's heat: cells of clicks (x across the page in thousandths, y in pixels, count) become a draw list for a canvas. */
export interface HeatCell { x: number; y: number; n: number }
export function heatRadius(vw: number): number { return Math.max(18, Math.round(vw / 40)); }

/** Scroll depth as the share of people who reached each tenth of the page: from each view's furthest point. */
export function depthBands(depths: number[]): number[] {
  const out: number[] = [];
  const n = depths.length;
  for (let b = 10; b <= 100; b += 10) out.push(n ? Math.round((depths.filter((d) => d >= b).length / n) * 100) : 0);
  return out;
}

/** Where the cursor and the scroll were at a moment of a replay track. */
export function stateAt(track: number[][], t: number): { cx: number; cy: number; sy: number } {
  let cx = 0, cy = 0, sy = 0;
  for (const e of track) {
    if (e[0]! > t) break;
    if (e[1] === 0 || e[1] === 2) { cx = e[2]!; cy = e[3]!; } else if (e[1] === 1) sy = e[2]!;
  }
  return { cx, cy, sy };
}

/** REQ-1245: a heat map draws the whole page in one tall frame, where 100vh is the page, not the screen: the first screen of the home
 *  page stood 10,000 px tall and the clicks lay beside their buttons. The units become pixels of the visitor's own screen. */
export const pinVh = (css: string, screenH: number): string => css.replace(/(-?\d*\.?\d+)[sld]?vh\b/g, (_, n: string) => `${+((Number(n) * screenH) / 100).toFixed(2)}px`);
