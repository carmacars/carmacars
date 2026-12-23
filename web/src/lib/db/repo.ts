import 'server-only';
import { env } from '@/lib/env';
import { hostingTarget } from '@/lib/platform/runtime';
import type { Database, Json } from './types';
import { staffPool } from './postgrest';

// The one way the app reaches the database: by calling a function in the public schema, as one
// of the three API roles, exactly as PostgREST would. Two backends:
//   supabase  supabase-js against the project's API (production, staging)
//   local     the Postgres driver against the local stack; each call is one transaction that sets
//             `role` and `request.jwt.claims` first, so row-level security and grants apply for real
// The money rules live in SQL; nothing here re-computes them.

export type DbRole = 'anon' | 'authenticated' | 'service_role';
export type Fns = Database['public']['Functions'];
export type FnName = keyof Fns;
type ArgsOf<F extends FnName> = Fns[F] extends { Args: infer A } ? ([A] extends [never] ? Record<string, never> : A) : never;
type ReturnsOf<F extends FnName> = Fns[F] extends { Returns: infer R } ? R : never;

export interface CallOptions {
  role?: DbRole;
  /** The signed-in user (authenticated role). */
  userId?: string;
  /** Supabase only: the user's access token, for the authenticated role. */
  accessToken?: string;
  requestId?: string;
  /** The view-as check itself (src/server/view-as.ts) reads the Admin gate without being checked again. */
  skipViewAs?: boolean;
  /** r50 hotfix 2: an anonymous read's own deadline (the shared reads: one call answers every visitor). */
  deadlineMs?: number;
  /** REQ-561: which connection pool answers (set by rpc() from the call; staffPool) */
  pool?: 'staff' | 'public';
}

export class DbError extends Error {
  constructor(message: string, public readonly code: string | undefined, public readonly hint?: string) {
    super(message);
    this.name = 'DbError';
  }
}

export interface Backend {
  call(fn: string, args: Record<string, unknown>, opts: Required<Pick<CallOptions, 'role'>> & CallOptions): Promise<unknown>;
}

let backend: Promise<Backend> | undefined;
async function getBackend(): Promise<Backend> {
  if (!backend) {
    backend = env().DATA_BACKEND === 'local'
      ? import('./local').then((m) => m.localBackend())
      : import('./supabase').then((m) => m.supabaseBackend());
  }
  return backend;
}

export async function rpc<F extends FnName>(fn: F, args: ArgsOf<F>, opts: CallOptions = {}): Promise<ReturnsOf<F>> {
  // r50 hotfix2: the Node image is built with no database (docker build on the deploy runner, deploy-vps 45661107743:
  // api.carmacars.ca refused, every page with a read waited out the retries below and the 60 s limit three times). On
  // that target a read while `next build` pre-renders makes the page render per request instead: connection() marks it
  // dynamic at once, and throws where there is no page to defer (fails fast). Pages with no read stay static.
  if (process.env.NEXT_PHASE === 'phase-production-build' && hostingTarget() === 'node') {
    await (await import('next/server')).connection();
  }
  const b = await getBackend();
  const role = opts.role ?? (opts.userId ? 'authenticated' : 'anon');
  let accessToken = opts.accessToken;
  const a = (args ?? {}) as Record<string, unknown>;
  // An Admin viewing as someone (src/server/view-as.ts): calls made for that person read with their identity, and
  // anything else made for them is refused. Only calls tied to a person are looked at, so a public page never
  // reads cookies here (it would stop being static).
  if (!opts.skipViewAs && (role === 'authenticated' || 'p_by' in a || 'p_user' in a)) {
    const va = await import('@/server/view-as');
    const v = await va.viewAs();
    if (v) {
      if (va.refusedForViewAs(v, fn, a, opts.userId)) throw new va.ViewAsReadOnly();
      if (role === 'authenticated' && !accessToken && opts.userId === v.target.id) accessToken = (await va.viewAsToken()) ?? undefined;
    }
  }
  // The database API decides who the caller is from the session's access token, never from a user id
  // the server passes along: a call as the signed-in user carries their token (on Supabase a call without
  // it runs as anon and every row-level-security read is refused: React error #441 on /account).
  if (role === 'authenticated' && !accessToken) {
    accessToken = (await (await (await import('@/lib/auth')).auth()).accessToken()) ?? undefined;
    if (!accessToken) throw new DbError('Sign in first', '42501');
  }
  const rest: CallOptions = { ...opts, pool: opts.pool ?? (staffPool(fn, role, a) ? 'staff' : 'public') };
  delete rest.skipViewAs;
  // While `next build` pre-renders the public pages, each build worker reads the same public rows (settings, page
  // texts, the fleet, the footer links) once instead of once per page: about 145 reads became about 35, so a slow
  // moment of the database touches fewer of them (deploy run 39310793167). Never used for a visitor's request.
  if (role === 'anon' && !accessToken && process.env.NEXT_PHASE === 'phase-production-build') {
    const key = `${fn}:${JSON.stringify(a)}`;
    let p = buildReads.get(key);
    // a busy database cancels a public read after 2.5 s (0106): the build waits and tries again instead of failing
    if (!p) { p = buildRetry(() => b.call(fn, a, { ...rest, role })); buildReads.set(key, p); p.catch(() => buildReads.delete(key)); }
    return (await p) as ReturnsOf<F>;
  }
  // Site-wide public reads (settings, facts, footer links, sitemap lists): the same answer for every visitor, so each
  // Worker instance keeps it for SHARED_TTL_MS, shares one call among concurrent requests, and keeps serving the last
  // good answer for up to a day when the database errors or is too busy. Before this, every page render read them
  // again (seo_links and site_facts were about 0.5 s each), and a crawl made the database fall over (2026-10-22).
  if (role === 'anon' && !accessToken && SHARED_READS.has(fn) && env().DATA_BACKEND !== 'local') {
    return (await sharedRead(`${fn}:${JSON.stringify(a)}`, () => b.call(fn, a, { ...rest, role, deadlineMs: SHARED_DEADLINE_MS }), Date.now(), SHARED_TTL[fn])) as ReturnsOf<F>;
  }
  try {
    return (await b.call(fn, a, { ...rest, role, accessToken })) as ReturnsOf<F>;
  } catch (e) {
    // REQ-613 (5690): a message the database refused for a phone number or email address of someone else is logged for Admins
    if (e instanceof DbError && /^Not sent: the message has (a phone number|an email address)/.test(e.message) && fn !== 'server_log_contact_block') {
      const by = String(a.p_by ?? a.p_user ?? a.p_staff ?? opts.userId ?? '');
      b.call('server_log_contact_block', { p_by: /^[0-9a-f-]{36}$/.test(by) ? by : null, p_channel: fn, p_detail: e.message }, { ...rest, role: 'service_role' }).catch(() => undefined);
    }
    throw e;
  }
}
const buildReads = new Map<string, Promise<unknown>>();
async function buildRetry(load: () => Promise<unknown>): Promise<unknown> {
  for (let i = 0; ; i++) {
    try { return await load(); } catch (e) {
      if (i >= 7) throw e;
      await new Promise((r) => setTimeout(r, Math.min(30_000, 2_000 * 2 ** i)));
    }
  }
}

const SHARED_READS = new Set<string>([
  'search_available',
  'site_settings_public', 'site_facts', 'site_content', 'vehicle_classes', 'seo_links', 'seo_pages_public', 'seo_page', 'articles_public',
  'place_roots', 'place_terms_public', 'shop_services_public', 'hiring_roles_public',
  'sitemap_all', 'place_sitemap_files', 'vehicle_tiers', 'vehicle_tier_files_count', 'vehicle_sitemap_index',
  // REQ-847 (Dec 11): the fleet and the small reads every public page makes, the same for every visitor. The fleet was read
  // again for every render (15,557 of the database's 23,756 statements over 2 s in 96 h) and filled its cores.
  'fleet', 'fleet_popular_ids', 'app_links', 'site_studio_covers', 'site_cutouts', 'stock_photos_generic', 'review_summary', 'public_reviews',
  // REQ-939 (Dec 12): the earnings calculator's numbers on /list-your-car, read on every render (first byte 1.2 s, LCP 10.8 s)
  'owner_calc_data',
  // REQ-318 (Dec 23): /book priced the whole fleet for its car list on every render (0.85 s, first byte 1.2 s), and /cars read its make lists
  'booking_cars', 'coverage_affiliate_public', 'vehicle_makes', 'vehicle_fleet_makes',
  // REQ-899: a car page's calendar, read through /api/availability when the browser's own read failed twice
  'public_vehicle_calendar'
]);
const SHARED_TTL_MS = 5 * 60_000;
/** REQ-847: a car published, priced or taken off shows within a minute (the other shared reads: SHARED_TTL_MS) */
// REQ-899: the cars free for a pair of dates, the same for every visitor: kept 60 s (search_available prices every car, 2.5 s on an idle database)
const SHARED_TTL: Partial<Record<string, number>> = { fleet: 60_000, booking_cars: 60_000, search_available: 60_000, public_vehicle_calendar: 60_000, owner_calc_data: 3600_000 };
/** r50 hotfix 2 (Nov 25: hundreds of "site_settings_public gave up" and "vehicle_tiers gave up" after each restart of the
 *  website): a shared read is one call for every visitor, and with no copy yet in memory (a restart) every page waits on
 *  it. It gets longer than a page's own read (ANON_DEADLINE_MS) to come back while the database is busy, so one slow
 *  moment does not fail every page at once; the front serves kept copies to visitors meanwhile (ORIGIN_WAIT_MS). */
const SHARED_DEADLINE_MS = 20_000;
const SHARED_STALE_MS = 24 * 3600_000;
const shared = new Map<string, { at: number; value?: unknown; pending?: Promise<unknown> }>();
/** One shared read: fresh for SHARED_TTL_MS, refreshed by one caller at a time, the last good value on an error. */
export async function sharedRead(key: string, load: () => Promise<unknown>, now = Date.now(), ttlMs = SHARED_TTL_MS): Promise<unknown> {
  const e = shared.get(key);
  const has = e !== undefined && 'value' in e;
  if (has && now - e.at < ttlMs) return e.value;
  if (e?.pending) return has ? e.value : e.pending;
  const entry = e ?? { at: 0 };
  const p = load().then(
    (v) => { entry.at = Date.now(); entry.value = v; entry.pending = undefined; return v; },
    (err) => { entry.pending = undefined; if ('value' in entry && Date.now() - entry.at < SHARED_STALE_MS) return entry.value; if (!('value' in entry)) shared.delete(key); throw err; }
  );
  entry.pending = p;
  if (has) p.catch(() => {});
  shared.set(key, entry);
  if (shared.size > 2000) shared.delete(shared.keys().next().value as string);
  return has ? entry.value : p;
}

/** Functions the browser may call through the local bridge (the same set anon may execute). */
export const BROWSER_FUNCTIONS = new Set<FnName>([
  'public_vehicle_calendar', 'quote_booking', 'addons_for_car', 'search_available', 'record_cookie_choice', 'record_cookie_notice', 'cookie_choice', 'handover_places', 'chat_poll', 'chat_typing',
  // discount games (0069): the settings, a play and its reveal
  'game_cfg', 'game_start', 'game_reveal',
  // live updates (2500): the versions of the topics a portal screen watches, by their names
  'live_poll',
  // the chat's greeting for a page (0100)
  'chat_greeting',
  // the request form's car when another one is chosen, and the real car for a sample car's dates (0102)
  'booking_car', 'sample_car_match',
  // the car card's photos on hover or swipe (src/lib/card-photos.ts)
  'vehicle_photos_public',
  // the earnings calculator at the start of the owner application (0354)
  'owner_calc_data',
  // REQ-899: a car page's calendar, read through /api/availability when the browser's own read failed twice
  'public_vehicle_calendar'
]);

export type { Json };
