// The site-wide public reads this server keeps in memory (repo.ts SHARED_READS), apart so a test can run them.
export const SHARED_TTL_MS = 5 * 60_000;
const SHARED_STALE_MS = 24 * 3600_000;

/** REQ-318 (Dec 23): counts the changes that reach public pages (instrumentation.ts). On globalThis: each of Next.js's bundles has
 *  its own copy of this module. */
const changes = () => (globalThis as { __ccPublicChanges?: number }).__ccPublicChanges ?? 0;
export const publicChanged = () => { (globalThis as { __ccPublicChanges?: number }).__ccPublicChanges = changes() + 1; };
// lists of addresses, not what a page says: large reads, kept their full time
const KEPT_THROUGH = /sitemap|tier|place|^stored_|^seo_(hub_)?links|^owner_calc_data/;

interface Entry { at: number; seen: number; value?: unknown; pending?: Promise<unknown>; pendingSeen?: number }
const shared = new Map<string, Entry>();

/** One shared read: fresh for ttlMs, refreshed by one caller at a time, the last good value on an error. After a change to the public
 *  site (publicChanged) the kept value no longer answers: the next caller waits for a new read, so a saved change shows at once. */
export async function sharedRead(key: string, load: () => Promise<unknown>, now = Date.now(), ttlMs = SHARED_TTL_MS): Promise<unknown> {
  const seen = KEPT_THROUGH.test(key.split(':')[0]!) ? 0 : changes();
  const e = shared.get(key);
  const has = e !== undefined && 'value' in e && e.seen === seen;
  if (has && now - e.at < ttlMs) return e.value;
  if (e?.pending && e.pendingSeen === seen) return has ? e.value : e.pending;
  const entry: Entry = e ?? { at: 0, seen };
  const mine = () => entry.pendingSeen === seen;
  const p = load().then(
    (v) => { if (mine()) { entry.at = Date.now(); entry.seen = seen; entry.value = v; entry.pending = undefined; } return v; },
    (err) => { if (mine()) entry.pending = undefined; if ('value' in entry && Date.now() - entry.at < SHARED_STALE_MS) return entry.value; if (!('value' in entry)) shared.delete(key); throw err; }
  );
  entry.pending = p; entry.pendingSeen = seen;
  if (has) p.catch(() => {});
  shared.set(key, entry);
  if (shared.size > 2000) shared.delete(shared.keys().next().value as string);
  return has ? entry.value : p;
}
