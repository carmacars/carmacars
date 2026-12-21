// A read that failed because the database was busy or slow (not because the record is missing): the message the door gives
// (src/lib/db/friendly.ts, the pool's own timeouts). The page shows its error panel with Try again instead of a 404.
export const isBusy = (e: unknown): boolean => e instanceof Error && /busy|gave up|timed out|connection pool|did not answer in time/i.test(e.message);
