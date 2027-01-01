// Release 42: what the Worker entry took from Cloudflare's request data and bindings, for the Node entry
// (scripts/vps-server.mjs; docs/hosting/off-cloudflare.md section 2.6):
//   - where the visitor is, from the headers Cloudflare's free proxy adds in front of the server (CF-IPCountry, and with
//     the free managed transform "Add visitor location headers": cf-region-code, cf-ipcity, cf-iplatitude,
//     cf-iplongitude). Caddy removes these headers from any request that did not come from Cloudflare's network
//     (infra/vps/web/site.caddy), so a visitor can never set them;
//   - Bytespider's pacing (the Worker's rate limiting binding: 60 pages a minute), as a counter in memory;
//   - the last good copy of the public pages, kept on the server's disk (KeptCopies).
// The disk part imports node:fs lazily, so the app can import the geo helpers.

type Get = (name: string) => string | null | undefined;

export interface VisitorGeo { country: string | null; region: string | null; city: string | null; lat: number | null; lon: number | null }

const num = (v: string | null | undefined, max: number): number | null => {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) && Math.abs(n) <= max ? Math.round(n * 100) / 100 : null;
};

/** The visitor's approximate place from Cloudflare's headers (position rounded to 0.01 degree, about 1 km, as the Worker
 *  rounds it); every field null when the request did not come through Cloudflare. */
export function geoFromHeaders(get: Get): VisitorGeo {
  const c = (get('cf-ipcountry') ?? '').toUpperCase();
  const country = /^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1' ? c : null;
  if (!country) return { country: null, region: null, city: null, lat: null, lon: null };
  const r = (get('cf-region-code') ?? '').toUpperCase();
  let city = (get('cf-ipcity') ?? '').trim().slice(0, 80);
  // Cloudflare sends the city as UTF-8 bytes in a header (Montréal): Node reads header bytes as Latin-1
  if (/[\u0080-ÿ]/.test(city)) { try { city = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(city, (ch) => ch.charCodeAt(0))); } catch { /* already text */ } }
  return { country, region: /^[A-Z0-9]{1,3}$/.test(r) ? r : null, city: city || null, lat: num(get('cf-iplatitude'), 90), lon: num(get('cf-iplongitude'), 180) };
}

/** Country and region as the cookie notice reads them (CA-ON, or CA when the region is unknown); null when unknown. */
export function geoCode(g: Pick<VisitorGeo, 'country' | 'region'>): string | null {
  return g.country ? (g.region ? `${g.country}-${g.region}` : g.country) : null;
}

/** The cc_geo cookie to set on an HTML response (a day), or null when unknown or the browser already has this value. */
export function geoCookie(g: Pick<VisitorGeo, 'country' | 'region'>, cookieHeader: string | null | undefined, secure: boolean): string | null {
  const code = geoCode(g);
  if (!code || new RegExp(`(^|;\\s*)cc_geo=${code}(;|$)`).test(cookieHeader ?? '')) return null;
  return `cc_geo=${code}; Path=/; Max-Age=86400; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** At most `limit` in each `periodMs` for a key (the Worker's rate limiting binding, for the one server). */
export class WindowLimiter {
  private readonly seen = new Map<string, { start: number; n: number }>();
  private readonly limit: number;
  private readonly periodMs: number;
  constructor(limit: number, periodMs: number) { this.limit = limit; this.periodMs = periodMs; }
  /** True when this request is within the limit (and counts it). */
  take(key: string, now: number): boolean {
    const w = this.seen.get(key);
    if (!w || now - w.start >= this.periodMs) { this.seen.set(key, { start: now, n: 1 }); return true; }
    w.n++;
    return w.n <= this.limit;
  }
}

/** r50 hotfix 2 (Nov 25: hundreds of "the database is busy" on the long-tail pages, mostly crawlers): at most `max`
 *  renders of the long-tail pages at once, so a crawl over millions of term, make, model, year, trim, place and colour
 *  pages cannot take every one of the database API's connections (PGRST_DB_POOL, 20) from staff and renters. A request
 *  waits up to `waitMs` for a turn behind at most `queue` others; with no turn the entry serves the page's kept copy or 503. */
export class RenderGate {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  private readonly max: number;
  private readonly queue: number;
  constructor(max: number, queue: number) { this.max = Math.max(1, max); this.queue = Math.max(0, queue); }
  /** A function that gives the turn back (safe to call twice), or null when no turn came within waitMs. */
  enter(waitMs: number): Promise<(() => void) | null> {
    if (this.active < this.max) { this.active++; return Promise.resolve(this.release()); }
    if (this.waiting.length >= this.queue) return Promise.resolve(null);
    return new Promise((resolve) => {
      const go = () => { clearTimeout(t); this.active++; resolve(this.release()); };
      const t = setTimeout(() => { const i = this.waiting.indexOf(go); if (i >= 0) this.waiting.splice(i, 1); resolve(null); }, waitMs);
      this.waiting.push(go);
    });
  }
  get inUse(): number { return this.active; }
  private release(): () => void {
    let done = false;
    return () => { if (done) return; done = true; this.active--; const next = this.waiting.shift(); if (next) next(); };
  }
}

/** REQ-1059 (Dec 12, /cars/chevrolet/express): a public address the app answers with a permanent redirect (an old model
 *  link going to its make) cost a whole render each time and, having no kept copy, answered "Busy" 503 whenever the
 *  long-tail gate was full; the site check saw that 503 twice and filed the page as a Google server error. The entry now
 *  keeps the app's 301/308 per address for an hour (at most `cap` addresses, the oldest go first) and answers it with no
 *  render and no turn at the gate. Only a public page without a session is kept (the copies' key, staleKey). */
export class KeptRedirects {
  private readonly m = new Map<string, { status: number; location: string; at: number }>();
  private readonly ttlMs: number;
  private readonly cap: number;
  constructor(ttlMs = 3_600_000, cap = 5000) { this.ttlMs = ttlMs; this.cap = cap; }
  get(key: string, now: number): { status: number; location: string } | null {
    const r = this.m.get(key);
    if (!r) return null;
    if (now - r.at > this.ttlMs) { this.m.delete(key); return null; }
    return { status: r.status, location: r.location };
  }
  put(key: string, status: number, location: unknown, now: number): void {
    if ((status !== 301 && status !== 308) || typeof location !== 'string' || !location || location.length > 2000) return;
    // Dec 23: the key has no slash at the end, so the app's own "/cars/ is now /cars" was kept for /cars, which then redirected to
    // itself for an hour. A redirect to the address it is kept under is never kept.
    const pathOf = (u: string) => { try { return new URL(u, 'https://x').pathname.replace(/(.)\/$/, '$1'); } catch { return ''; } };
    if (pathOf(key).replace(/^\/[^/]+(?=\/|$)/, '') === pathOf(location)) return; // the key is https://edge.stale/<host><path>
    this.m.delete(key);
    this.m.set(key, { status, location, at: now });
    while (this.m.size > this.cap) this.m.delete(this.m.keys().next().value as string);
  }
  get size(): number { return this.m.size; }
}

// ------------------------------------------------------------------ search engine crawlers (REQ-667)
// Dec 4: every long-tail page (/car-rental/mississauga, the Ontario place pages) answered Googlebot "Busy" 503 after the
// render gate's 3 s wait, so Google dropped pages and slowed its crawl. A crawler that names itself Googlebot or Bingbot
// is checked the way Google and Bing publish: the address's reverse DNS name is theirs and that name resolves back to the
// same address (Brave's BraveSearchBot publishes the same check, REQ-1540). The address is CF-Connecting-IP, which Caddy sets itself for any request not from Cloudflare.
export const SEARCH_CRAWLER_UA = /Googlebot|Google-InspectionTool|bingbot|BraveSearchBot/i;
const SEARCH_CRAWLER_HOST = /\.(googlebot\.com|google\.com|search\.msn\.com|brave\.app)$/i;

export interface CrawlerDns {
  reverse(ip: string): Promise<string[]>;
  lookup(host: string, o: { all: true }): Promise<Array<{ address: string }>>;
}

/** A check of (address, user agent): true only for a verified Google or Bing crawler. Answers are kept a day per address
 *  (at most `max` addresses); a DNS failure or timeout answers false and is kept a minute; requests at once share one lookup. */
export function crawlerVerifier(dns: CrawlerDns, o: { max?: number; ttlMs?: number; timeoutMs?: number } = {}) {
  const max = o.max ?? 10_000, ttl = o.ttlMs ?? 86_400_000, timeoutMs = o.timeoutMs ?? 1_500;
  const seen = new Map<string, { ok: boolean; at: number }>();
  const pending = new Map<string, Promise<boolean>>();
  const check = async (ip: string): Promise<boolean> => {
    for (const name of await dns.reverse(ip)) {
      if (!SEARCH_CRAWLER_HOST.test(name)) continue;
      if ((await dns.lookup(name, { all: true })).some((a) => a.address.toLowerCase() === ip.toLowerCase())) return true;
    }
    return false;
  };
  return async (ip: string | null | undefined, ua: string | null | undefined, now = Date.now()): Promise<boolean> => {
    if (!ip || !ua || !SEARCH_CRAWLER_UA.test(ua)) return false;
    const hit = seen.get(ip);
    if (hit && now - hit.at < ttl) return hit.ok;
    const inFlight = pending.get(ip);
    if (inFlight) return inFlight;
    const run = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
      const ok = await Promise.race([check(ip).catch((e: { code?: string }) => (e?.code === 'ENOTFOUND' ? false : null)), timeout]);
      clearTimeout(timer);
      if (seen.size >= max) seen.delete(seen.keys().next().value!);
      // a DNS failure or timeout is kept a minute only (as kept a day less one minute), so a flood of one address
      // cannot start a lookup on every request
      seen.set(ip, ok === null ? { ok: false, at: now - ttl + 60_000 } : { ok, at: now });
      return ok === true;
    })().finally(() => pending.delete(ip));
    pending.set(ip, run);
    return run;
  };
}

// ------------------------------------------------------------------ last good copies on disk
export const COPY_MAX_AGE_MS = 7 * 86_400_000;
/** A copy this fresh is not written again (a busy page is not rewritten on every request). */
export const COPY_REFRESH_MS = 10 * 60_000;
export const COPY_MAX_FILES = 20_000;

export interface KeptCopy { body: Buffer; storedAt: number }
export interface KeptCopies {
  /** The page's last good copy (HTML as the app sent it), or null: none, or older than a week. */
  get(key: string, now?: number): Promise<KeptCopy | null>;
  /** Keeps the page when it has no copy or its copy is older than refreshMs (COPY_REFRESH_MS). Never throws. */
  put(key: string, body: Buffer, now?: number, refreshMs?: number): Promise<void>;
  /** Removes copies older than a week, then the oldest above COPY_MAX_FILES; the number removed. */
  prune(now?: number): Promise<number>;
}

/** Last good copies as gzip files in one folder (a Docker volume on the server: they outlive a deploy). */
export async function keptCopies(dir: string, o: { maxFiles?: number; maxAgeMs?: number; refreshMs?: number } = {}): Promise<KeptCopies> {
  const [fs, path, zlib, { createHash }, { promisify }] = await Promise.all([import('node:fs/promises'), import('node:path'), import('node:zlib'), import('node:crypto'), import('node:util')]);
  const gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);
  const maxFiles = o.maxFiles ?? COPY_MAX_FILES, maxAge = o.maxAgeMs ?? COPY_MAX_AGE_MS, refresh = o.refreshMs ?? COPY_REFRESH_MS;
  await fs.mkdir(dir, { recursive: true });
  const file = (key: string) => path.join(dir, `${createHash('sha256').update(key).digest('hex').slice(0, 40)}.html.gz`);
  return {
    async get(key, now = Date.now()) {
      try {
        const f = file(key);
        const st = await fs.stat(f);
        if (now - st.mtimeMs > maxAge) return null;
        return { body: await gunzip(await fs.readFile(f)), storedAt: st.mtimeMs };
      } catch { return null; }
    },
    async put(key, body, now = Date.now(), refreshMs = refresh) {
      try {
        const f = file(key);
        const st = await fs.stat(f).catch(() => null);
        if (st && now - st.mtimeMs < refreshMs) return;
        const tmp = `${f}.${process.pid}.tmp`;
        await fs.writeFile(tmp, await gzip(body));
        await fs.utimes(tmp, new Date(now), new Date(now));
        await fs.rename(tmp, f);
      } catch { /* a full disk never fails a page */ }
    },
    async prune(now = Date.now()) {
      let removed = 0;
      try {
        const rows: Array<{ f: string; m: number }> = [];
        for (const name of await fs.readdir(dir)) {
          const f = path.join(dir, name);
          const st = await fs.stat(f).catch(() => null);
          if (!st || !st.isFile()) continue;
          if (now - st.mtimeMs > maxAge || name.endsWith('.tmp')) { await fs.rm(f, { force: true }); removed++; } else rows.push({ f, m: st.mtimeMs });
        }
        rows.sort((a, b) => b.m - a.m);
        for (const r of rows.slice(maxFiles)) { await fs.rm(r.f, { force: true }); removed++; }
      } catch { /* next hour */ }
      return removed;
    }
  };
}
