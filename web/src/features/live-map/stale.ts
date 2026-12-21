// REQ-719 (BR-442, 444, 445): when the database is busy every layer of the Live map fails at once and the route answered 503,
// so Visitors showed an empty map. A person who had a good answer a moment ago keeps it (up to STALE_MS old) instead.
// Never for a refusal (not an Admin, two-step sign-in): that is the same for every reader and is shown.
export const STALE_MS = 5 * 60_000;
const REFUSED = /only|two-step|second|Admin/i;

export function staleKeeper<T>(now: () => number = Date.now) {
  const kept = new Map<string, { at: number; data: T }>();
  return {
    remember(key: string, data: T) { kept.set(key, { at: now(), data }); if (kept.size > 50) kept.delete(kept.keys().next().value!); },
    /** The kept answer for a failed read, or null (none, too old, or the failure was a refusal). */
    fallback(key: string, error: unknown): T | null {
      if (REFUSED.test(error instanceof Error ? error.message : '')) return null;
      const k = kept.get(key);
      return k && now() - k.at < STALE_MS ? k.data : null;
    }
  };
}
