import { useCallback, useEffect, useRef, useState } from 'react';
import { File, Paths } from 'expo-file-system';

// Typed answers kept on this phone until they are saved for good (the website's lib/use-kept.ts), so a closed app loses
// nothing. Never card details or codes.
const DAYS = 30;
const file = (key: string) => new File(Paths.document, `kept-${key.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120)}.json`);
async function read<T>(key: string): Promise<T | undefined> {
  try {
    const f = file(key);
    if (!f.exists) return undefined;
    const x = JSON.parse(await f.text()) as { at: number; v: T };
    return Date.now() - x.at < DAYS * 86_400_000 ? x.v : undefined;
  } catch { return undefined; }
}
function write<T>(key: string, v: T): void {
  try { const f = file(key); if (!f.exists) f.create(); f.writeSync(JSON.stringify({ at: Date.now(), v })); } catch { /* storage full */ }
}
const plain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** What was typed comes back only where the server still says what it said then: a value changed elsewhere wins. */
export function mergeKept<T>(initial: T, k: { v: T; base: T }): T {
  const { v, base } = k;
  const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
  if (!plain(initial) || !plain(v) || !plain(base)) return same(initial, base) ? v : initial;
  const typed = Object.entries(v).filter(([f, x]) => !same(x, base[f]) && same(initial[f], base[f]));
  return { ...initial, ...Object.fromEntries(typed) } as T;
}
const without = <T,>(x: T, skip: string[]): T => (plain(x) && skip.length ? Object.fromEntries(Object.entries(x).filter(([f]) => !skip.includes(f))) as T : x);

/** `follow`: when the server's answer changes while the form is open (a kept copy replaced by the fresh one), its new values
 *  come in and only what was typed over an unchanged value stays. */
export function useKept<T>(key: string, initial: T, skip: string[] = [], follow = false): [T, (next: T | ((was: T) => T)) => void, () => void] {
  const [v, setV] = useState(initial);
  const now = useRef({ initial, skip });
  const base = useRef(initial);
  useEffect(() => { now.current = { initial, skip }; });
  useEffect(() => {
    let live = true;
    base.current = now.current.initial;
    setV(base.current);
    void read<{ v: T; base: T }>(key).then((k) => { if (live && k) setV(mergeKept(base.current, k)); });
    return () => { live = false; };
  }, [key]);
  const seen = follow ? JSON.stringify(initial) : '';
  useEffect(() => {
    const was = base.current; const next = now.current.initial;
    if (!follow || JSON.stringify(was) === seen) return;
    base.current = next;
    setV((v) => mergeKept(next, { v, base: was }));
  }, [follow, seen]);
  const set = useCallback((next: T | ((was: T) => T)) => setV((was) => {
    const n = typeof next === 'function' ? (next as (w: T) => T)(was) : next;
    write(key, { v: without(n, now.current.skip), base: without(base.current, now.current.skip) });
    return n;
  }), [key]);
  const drop = useCallback(() => { try { const f = file(key); if (f.exists) f.delete(); } catch { /* nothing kept */ } }, [key]);
  return [v, set, drop];
}
