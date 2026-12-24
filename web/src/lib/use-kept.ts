'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

// Typed answers kept on this device until they are saved for good, so a refresh, or leaving and coming back, loses
// nothing (Abbas, Dec 23 2026: "The entire request setup should save progress"). Never card details or codes.
const PREFIX = 'cc.kept.';
const DAYS = 30;

export function readKept<T>(key: string, now = Date.now()): T | undefined {
  try {
    const x = JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') as { at: number; v: T } | null;
    if (x && now - x.at < DAYS * 86_400_000) return x.v;
  } catch { /* private mode */ }
  return undefined;
}
export function writeKept<T>(key: string, v: T): void {
  try { localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v })); } catch { /* private mode */ }
}
export function dropKept(key: string): void {
  try { localStorage.removeItem(PREFIX + key); } catch { /* private mode */ }
}
const plain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** What was typed comes back only where the server still says what it said then: a value changed elsewhere wins. */
export function mergeKept<T>(initial: T, k: { v: T; base: T }): T {
  const { v, base } = k;
  if (!plain(initial) || !plain(v) || !plain(base)) return JSON.stringify(initial) === JSON.stringify(base) ? v : initial;
  const typed = Object.entries(v).filter(([f, x]) => x !== base[f] && initial[f] === base[f]);
  return { ...initial, ...Object.fromEntries(typed) } as T;
}
const without = <T,>(x: T, skip: string[]): T => (plain(x) && skip.length ? Object.fromEntries(Object.entries(x).filter(([f]) => !skip.includes(f))) as T : x);

/** useState that survives a refresh. A new key starts from that key's own answers; `skip` names fields never kept. */
export function useKept<T>(key: string, initial: T, skip: string[] = []): [T, (next: T | ((was: T) => T)) => void, () => void] {
  const [v, setV] = useState(initial);
  const now = useRef({ initial, skip });
  const base = useRef(initial);
  useEffect(() => { now.current = { initial, skip }; });
  useEffect(() => {
    base.current = now.current.initial;
    const k = readKept<{ v: T; base: T }>(key);
    setV(k ? mergeKept(base.current, k) : base.current);
  }, [key]);
  const set = useCallback((next: T | ((was: T) => T)) => setV((was) => {
    const n = typeof next === 'function' ? (next as (w: T) => T)(was) : next;
    writeKept(key, { v: without(n, now.current.skip), base: without(base.current, now.current.skip) });
    return n;
  }), [key]);
  const drop = useCallback(() => dropKept(key), [key]);
  return [v, set, drop];
}
