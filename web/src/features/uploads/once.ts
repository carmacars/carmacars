// REQ-1370: a file or a save whose answer was lost is sent again by the queue (the website's outbox, the app's photo queue)
// with the same key. What it answered the first time is given back, so nothing is attached twice. Pure: the store is handed
// in (server/once.ts keeps it in the database), tested in formats.test.ts.
export interface OnceStore { seen(key: string): Promise<{ result: unknown } | null>; record(key: string, result: unknown): Promise<void> }
/** What the database takes as a key. */
export const isOnceKey = (k: unknown): k is string => typeof k === 'string' && k.length >= 8 && k.length <= 60;
export async function once<T extends { ok: boolean }>(store: OnceStore, key: unknown, run: () => Promise<T>): Promise<T> {
  if (!isOnceKey(key)) return run();
  const before = await store.seen(key);
  if (before) return before.result as T;
  const r = await run();
  // a refusal is not kept: the next try may be accepted. Done is done: a key that could not be kept never reads as failed
  if (r.ok) await store.record(key, r).catch((e: unknown) => console.error('once', e instanceof Error ? e.message.slice(0, 200) : 'not kept'));
  return r;
}
