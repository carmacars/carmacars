import { useCallback, useEffect, useState } from 'react';
import { getFlag, setFlag } from '@/native';
import { CAPS, parseList, pushRecent, toggle, type ListName } from '@/logic/book/web';

// Saved cars and Recently viewed (REQ-658) on this phone: the website keeps them in the browser; the app keeps the same
// lists (car slugs and nothing else) in the phone's own store. Nothing is sent to us.
const KEY: Record<ListName, string> = { saved: 'cars.saved', compare: 'cars.compare', recent: 'cars.recent' };
const cache = new Map<ListName, string[]>();
const subs = new Set<() => void>();
async function read(name: ListName): Promise<string[]> {
  if (!cache.has(name)) cache.set(name, parseList(await getFlag(KEY[name]), CAPS[name]));
  return cache.get(name)!;
}
async function write(name: ListName, list: string[]) {
  cache.set(name, list);
  for (const fn of subs) fn();
  await setFlag(KEY[name], JSON.stringify(list));
}

/** One of the phone's car lists, with flip (Save or take out) and clear. */
export function useCarList(name: ListName) {
  const [list, setList] = useState<string[]>(cache.get(name) ?? []);
  useEffect(() => {
    let live = true;
    const pull = () => { void read(name).then((l) => { if (live) setList(l); }); };
    pull(); subs.add(pull);
    return () => { live = false; subs.delete(pull); };
  }, [name]);
  const flip = useCallback(async (slug: string) => { const r = toggle(await read(name), slug, CAPS[name]); if (!r.full) await write(name, r.list); return !r.full; }, [name]);
  /** In or out of the list, whatever it held before: safe to call before the list has loaded. */
  const put = useCallback(async (slug: string, on: boolean) => { if ((await read(name)).includes(slug) !== on) await flip(slug); }, [name, flip]);
  const clear = useCallback(() => write(name, []), [name]);
  return { list, flip, put, clear };
}
/** A car page puts its car first in Recently viewed. */
export async function rememberCar(slug: string) {
  const cur = await read('recent');
  const next = pushRecent(cur, slug, CAPS.recent);
  if (next.join() !== cur.join()) await write('recent', next);
}
