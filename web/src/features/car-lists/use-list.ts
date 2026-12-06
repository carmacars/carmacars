'use client';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { CAPS, KEYS, parseList, pushRecent, toggle, type ListName } from './store';

const EVENT = 'cc-car-lists';
const read = (name: ListName): string => { try { return window.localStorage.getItem(KEYS[name]) ?? ''; } catch { return ''; } };
const write = (name: ListName, list: string[]) => {
  try { window.localStorage.setItem(KEYS[name], JSON.stringify(list)); } catch { /* private mode: the list lasts until the page closes */ }
  window.dispatchEvent(new Event(EVENT));
};
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb); window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
};

/** One of the three lists of this browser (empty on the server, so the page and the first paint agree). */
export function useCarList(name: ListName) {
  const raw = useSyncExternalStore(subscribe, () => read(name), () => '');
  const list = useMemo(() => parseList(raw, CAPS[name]), [raw, name]);
  /** Returns false when the list is full (the 5th compare). */
  const flip = useCallback((slug: string) => {
    const r = toggle(parseList(read(name), CAPS[name]), slug, CAPS[name]);
    if (!r.full) write(name, r.list);
    return !r.full;
  }, [name]);
  const clear = useCallback(() => write(name, []), [name]);
  return { list, flip, clear };
}

export function rememberCar(slug: string) {
  const cur = parseList(read('recent'), CAPS.recent);
  const next = pushRecent(cur, slug, CAPS.recent);
  if (next.join() !== cur.join()) write('recent', next);
}
