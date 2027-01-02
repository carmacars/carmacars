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
  return inTurn(store, key, async () => {
    const r = await run();
    // a refusal is not kept: the next try may be accepted. Done is done: a key that could not be kept never reads as failed
    if (r.ok) await store.record(key, r).catch((e: unknown) => console.error('once', e instanceof Error ? e.message.slice(0, 200) : 'not kept'));
    return r;
  });
}

/** What a second try of the same key hears while the first still runs. A queue tries again by itself and then gets the first's answer. */
export const STILL = { ok: false, code: 'busy', message: 'This is still being saved. Try again in a minute.' } as const;
/** A try that never ended (the server stopped) holds the key this long. */
export const TURN_MS = 5 * 60_000;
/** One try of a key at a time. Each try takes a place, `<key>#0`, `#1`...: the store keeps the first record of a key only, so
 *  of two at the same moment one finds its own mark there and runs. A try that did not go through marks its place as ended. */
export async function inTurn<T extends { ok: boolean }>(store: OnceStore, key: unknown, run: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  // no room for the mark (60 characters at most): as before
  if (!isOnceKey(key) || key.length > 54) return run();
  const by = crypto.randomUUID();
  for (let n = 0; n < 100; n++) {
    const place = `${key}#${n}`;
    let at = (await store.seen(place))?.result as { by: string; at: number } | undefined;
    if (!at) {
      await store.record(place, { by, at: now() });
      at = (await store.seen(place))?.result as typeof at;
    }
    if (at && at.by !== by) {
      if (now() - at.at > TURN_MS || await store.seen(`${place}!`)) continue;
      break;
    }
    let done = false;
    try { const r = await run(); done = r.ok; return r; } finally {
      if (!done) await store.record(`${place}!`, {}).catch(() => undefined);
    }
  }
  return STILL as unknown as T;
}
