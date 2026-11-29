// REQ-542: a read that fails and is caught (the page shows "could not be read", the Live map answers 503) is kept in the
// site's errors with the page and the read that failed, as instrumentation.ts keeps an uncaught one. Before, the Visitors
// page and the Live map caught every failure and left no trace (BR-442, Nov 29: no cause could be found). No imports: unit
// tested in Node; src/server/caught.ts gives it the database.
export type CaughtLog = (row: { path: string; message: string }) => Promise<unknown>;

/** The line kept for a caught read: where, what, and the error's own message, on one line, at most 500 characters. */
export function caughtMessage(path: string, what: string, e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return `GET read ${path}: ${what}: ${msg}`.replace(/\s+/g, ' ').slice(0, 500);
}

/** A .catch handler that keeps the failure and answers the fallback; a failed write is never the page's problem. */
export function caughtWith(log: CaughtLog) {
  return <T>(path: string, what: string, fallback: T) => (e: unknown): T => {
    try { void log({ path: path.slice(0, 200), message: caughtMessage(path, what, e) }).catch(() => undefined); } catch { /* never throws */ }
    return fallback;
  };
}
