// One PostgREST function call (POST /rest/v1/rpc/<fn>), the request supabase-js's rpc() makes, as a plain fetch.
// No imports, so the unit test runs it with a mocked fetch (postgrest.test.ts).
/** `direct`: `url` is PostgREST itself (REQ-561: the staff pool on the server's Docker network), not the API gateway's /rest/v1 */
export interface RpcTarget { url: string; anonKey: string; serviceKey?: string; direct?: boolean }
export interface RpcCaller { role: 'anon' | 'authenticated' | 'service_role'; accessToken?: string; requestId?: string; readOnly?: boolean }
export class RpcError extends Error {
  readonly code: string | undefined; readonly hint?: string; readonly status?: number;
  constructor(message: string, code: string | undefined, hint?: string, status?: number) { super(message); this.name = 'RpcError'; this.code = code; this.hint = hint; this.status = status; }
}

/** REQ-561, REQ-247: everything except a visitor's public page read goes to the staff pool (DB_STAFF_REST_URL on the
 *  server), so crawler traffic on the public pages can never take a connection from staff, Admin, sign-in or calls. That is
 *  any call as the signed-in user, every service-role call (Admin writes and offers, the phone, the jobs) except the few
 *  that the public pages and sitemaps make for every crawler hit, and any call made for a person. An anonymous call is
 *  public. */
const PUBLIC_SERVICE_FN = /^(vehicle_tiers|vehicle_sitemap_shape|sitemap_read|vehicle_sitemap_tree|vehicle_sitemap_index|place_sitemap|place_sitemap_files|server_error_log|service_facts|seo_fuel_prices|site_facts|seo_links|seo_hub_links|fleet|place_hub|app_links)$/;
export function staffPool(fn: string, role: 'anon' | 'authenticated' | 'service_role', args: Record<string, unknown>): boolean {
  if ('p_user' in args || 'p_by' in args) return true;
  if (role === 'anon') return false;
  if (role === 'authenticated') return true;
  return !PUBLIC_SERVICE_FN.test(fn);
}

/** REQ-847 (Dec 11): the public lane. Every call a public page or sitemap makes (pool 'public') waits for one of `size` turns
 *  before it reaches the database, so crawler traffic can use at most that many of the database's 8 cores and staff,
 *  Admin and the jobs keep the rest (Dec 10-11: load 33 on 8 cores, the staff lead page failed while bots read car pages).
 *  A call that cannot get a turn before its own deadline, or within `maxWaitMs`, fails as busy without touching the
 *  database; the server then answers the page's last good copy. */
export class Lane {
  private busy = 0;
  private readonly queue: Array<() => void> = [];
  readonly size: number; readonly maxWaitMs: number;
  constructor(size: number, maxWaitMs: number) { this.size = size; this.maxWaitMs = maxWaitMs; }
  get inUse(): number { return this.busy; }
  get waiting(): number { return this.queue.length; }
  async run<T>(fn: string, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.busy >= this.size) await this.wait(fn, signal);
    else this.busy++;
    try { return await work(); } finally { this.release(); }
  }
  private wait(fn: string, signal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const give = () => { clearTimeout(timer); signal?.removeEventListener('abort', quit); resolve(); };
      const quit = () => {
        const i = this.queue.indexOf(give);
        if (i < 0) return;
        this.queue.splice(i, 1); clearTimeout(timer); signal?.removeEventListener('abort', quit);
        reject(new RpcError(`Database call ${fn} gave up: the database is busy`, DEADLINE_CODE));
      };
      const timer = setTimeout(quit, this.maxWaitMs);
      if (signal?.aborted) { clearTimeout(timer); reject(new RpcError(`Database call ${fn} gave up: the database is busy`, DEADLINE_CODE)); return; }
      signal?.addEventListener('abort', quit, { once: true });
      this.queue.push(give);
    });
  }
  /** the turn passes straight to the next waiter (busy stays the same), else it is freed */
  private release() { const next = this.queue.shift(); if (next) next(); else this.busy--; }
}

/** 0106: a public page's anonymous read gives up after this long (the database's own limit for anon is 2.5 s): a busy
 *  database (an import, a load spike) then fails the page fast, and the Worker answers from the last good copy
 *  (src/lib/edge/page-cache.ts serveEdge) instead of holding the visitor for 30 s or more. */
export const ANON_DEADLINE_MS = 6_000;
/** the code an abandoned call is reported with: the database's statement timeout, never tried again at run time */
export const DEADLINE_CODE = '57014';

/** REQ-1059: where a public page's call spent its deadline, as the words its error ends with. The server log that says it in
 *  numbers is gone at the next deploy; the error itself is kept. Late: the timer itself came late, so the website was stalled. */
export const gaveUpWhere = (start: number, turnAt: number, now: number, deadlineMs: number): string =>
  now - start > deadlineMs + 1_000 ? ' (the website was stalled)' : turnAt ? ' (no answer in time)' : ' (no turn in time)';

/** REQ-1523: a call made while an Admin views as somebody: sent as GET, which PostgREST runs in a read-only transaction, so the
 *  database itself refuses a write (25006), whatever the function is. An argument left null is left out, so its default counts:
 *  a function a page reads with gives an argument that may be null a default. */
export function readOnlyQuery(args: Record<string, unknown>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(args)) {
    if (v === undefined || v === null) continue;
    const list = Array.isArray(v) && v.every((x) => typeof x !== 'object');
    q.set(k, list ? `{${(v as unknown[]).map((x) => `"${String(x).replace(/["\\]/g, '\\$&')}"`).join(',')}}` : typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  return q.size ? `?${q}` : '';
}

export async function postgrestRpc(f: typeof fetch, t: RpcTarget, fn: string, args: Record<string, unknown>, o: RpcCaller, signal?: AbortSignal): Promise<unknown> {
  if (o.role === 'service_role' && !t.serviceKey) throw new RpcError('The service role key is not set', undefined);
  const key = o.role === 'service_role' ? t.serviceKey! : t.anonKey;
  const bearer = o.role === 'service_role' ? key : o.role === 'authenticated' && o.accessToken ? o.accessToken : t.anonKey;
  if (signal?.aborted) throw new RpcError(`Database call ${fn} gave up: the database is busy`, DEADLINE_CODE);
  let res: Response;
  try {
  res = await f(`${t.url.replace(/\/$/, '')}${t.direct ? '' : '/rest/v1'}/rpc/${encodeURIComponent(fn)}${o.readOnly ? readOnlyQuery(args ?? {}) : ''}`, {
    method: o.readOnly ? 'GET' : 'POST',
    headers: { apikey: key, Authorization: `Bearer ${bearer}`, 'content-type': 'application/json', accept: 'application/json',
      ...(o.requestId ? { 'x-request-id': o.requestId } : {}) },
    // no cache option, as supabase-js sends none: 'no-store' would make every public page dynamic in Next.js
    ...(o.readOnly ? { cache: 'no-store' as const } : { body: JSON.stringify(args ?? {}) }),
    ...(signal ? { signal } : {})
  });
  } catch (e) {
    if (signal?.aborted) throw new RpcError(`Database call ${fn} gave up: the database is busy`, DEADLINE_CODE);
    throw e;
  }
  let text: string;
  try { text = await res.text(); } catch (e) {
    if (signal?.aborted) throw new RpcError(`Database call ${fn} gave up: the database is busy`, DEADLINE_CODE);
    throw e;
  }
  if (!res.ok) {
    let e: { message?: string; code?: string; hint?: string | null } = {};
    // r27b: a gateway's own answer (Cloudflare's "error code: 504", an HTML error page) is never passed on as it is
    try { e = JSON.parse(text); } catch {
      e = { message: /^\s*(error code: \d+|<!doctype|<html)/i.test(text) || !text.trim()
        ? `The database server did not answer in time (HTTP ${res.status}). Try again in a moment.` : text.slice(0, 300) || res.statusText };
    }
    throw new RpcError(e.message ?? `Database call ${fn} failed (${res.status})`, e.code, e.hint ?? undefined, res.status);
  }
  // a function returning void answers 204 with no body: supabase-js gives null
  return text ? JSON.parse(text) : null;
}

// While `next build` pre-renders pages (the deploy's "Build the Worker"), a slow moment of the database must not fail
// the whole build: a statement timeout (57014), a pooler or network error, or a 5xx is tried again with a growing wait.
// At run time only an error from before the statement ran is tried again (below).
const RETRYABLE = new Set(['57014', '53300', '53400', '08000', '08003', '08006', '57P01', 'PGRST000', 'PGRST001', 'PGRST002', 'PGRST003']);
export function isRetryable(e: unknown): boolean {
  if (e instanceof RpcError) return (e.code !== undefined && RETRYABLE.has(e.code)) || (e.status !== undefined && (e.status >= 500 || e.status === 429));
  return e instanceof TypeError; // fetch failed: network
}
// At run time only an error raised before the statement ran is tried again (up to 5 more times, about 7.5 s): PostgREST reloading its
// schema cache right after a deploy's migrations (PGRST002, the 500s of the first car pages rendered after a deploy),
// or the server refusing connections. The statement never ran, so a write is safe to send again; a timeout or any other
// error is not repeated. REQ-561: no free connection in the pool (PGRST003) is not tried again either: PostgREST already
// waited its full acquisition timeout (10 s), and two more tries held each page 30 s and tripled the queue (2,200 failed
// calls a minute on Dec 3 at 23:58 UTC from about 20 staff).
// REQ-1059: also a plan made before a deploy's migration changed a table ("return type mismatch in function declared
// to return program_settings", 42P13: the statement failed while planning, so nothing ran; 8 errors at 03:31 UTC Dec 12)
// and a call that never reached the API (connection refused while it restarts: the "fetch failed" place pages at 03:49
// and 07:37 UTC Dec 12, both inside a deploy).
// 57P01: the session was ended (the deploy renews idle API sessions after its migrations, REQ-1059: one page met it at
// 11:41 UTC Dec 12, train 4x); its transaction was rolled back whole, so sending the call again is safe.
const NOT_RUN = new Set(['PGRST000', 'PGRST001', 'PGRST002', '53300', '08000', '08003', '08006', '57P01', '57P03', '42P13']);
export function didNotRun(e: unknown): boolean {
  return (e instanceof RpcError && e.code !== undefined && NOT_RUN.has(e.code)) || neverReached(e);
}
/** REQ-561: the staff pool was never reached (no such host, connection refused), so the call was not sent and may go to
 *  the public API instead. A connection that broke after sending is not (a write could run twice). */
/** REQ-1059 (Dec 19): the server's own PostgREST address for a call, or none (the public API). The staff pool for staff
 *  calls (REQ-561), else the Supabase stack's PostgREST on the Docker network (DB_REST_URL). The public API goes through
 *  Caddy, and a deploy reloads Caddy (web-vps-remote.sh): the reload reset the site's open connections, and a /buy render
 *  failed "fetch failed" at 23:30:05 UTC Dec 18, the second the 4z17 deploy reloaded it. Never while `next build` runs. */
export function directRest(pool: string | undefined, building: boolean, env: Record<string, string | undefined>): { url: string; name: string } | undefined {
  if (building) return undefined;
  if (pool === 'staff' && env.DB_STAFF_REST_URL) return { url: env.DB_STAFF_REST_URL, name: 'DB_STAFF_REST_URL' };
  if (env.DB_REST_URL) return { url: env.DB_REST_URL, name: 'DB_REST_URL' };
  return undefined;
}

export function neverReached(e: unknown): boolean {
  const code = (e as { cause?: { code?: string } } | null)?.cause?.code;
  return e instanceof TypeError && (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN');
}
export async function withBuildRetry<T>(run: () => Promise<T>, o: { building: boolean; tries?: number; waitMs?: number; sleep?: (ms: number) => Promise<void> }): Promise<T> {
  // REQ-1059 (Dec 13): at run time 6 tries over about 7.5 s. Three tries in 0.9 s were too few: PostgREST reloads its schema
  // cache for 1 s or more after a migration (10 errors at 01:56:57 UTC, train 4z3) and reconnects its pool after the
  // deploy renews idle sessions (57P01 and PGRST001 at 03:01:47 UTC). The call never ran, so waiting is the whole fix.
  const tries = o.building ? (o.tries ?? 5) : 6;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 1; ; i++) {
    try { return await run(); } catch (e) {
      if (i >= tries || !(o.building ? isRetryable(e) : didNotRun(e))) throw e;
      await sleep(o.building ? (o.waitMs ?? 1500) * 2 ** (i - 1) : Math.min(3000, 300 * 2 ** (i - 1)));
    }
  }
}
