import { staleKeeper } from '../live-map/stale.ts';

// A read that failed because the database was busy or slow (not because the record is missing): the message the door gives
// (src/lib/db/friendly.ts, the pool's own timeouts). The page shows its error panel with Try again instead of a 404.
export const isBusy = (e: unknown): boolean => e instanceof Error && /busy|gave up|timed out|connection pool|did not answer in time/i.test(e.message);

/** REQ-716 (BR-453 to BR-459: the Leads page turned into the busy card when the pool ran out): the person's last good list
 *  (5 minutes at most, per person and query) is shown with a note instead, and the page asks again by itself. Only a busy
 *  read falls back; any other error is the error panel as before. */
export function keptReader<T>(now: () => number = Date.now) {
  const keeper = staleKeeper<{ at: number; data: T }>(now);
  return async (key: string, read: () => Promise<T>): Promise<{ data: T; keptAt: number | null }> => {
    try {
      const data = await read();
      keeper.remember(key, { at: now(), data });
      return { data, keptAt: null };
    } catch (e) {
      const old = isBusy(e) ? keeper.fallback(key, e) : null;
      if (!old) throw e;
      return { data: old.data, keptAt: old.at };
    }
  };
}
