import { color } from '@/theme';
import { createContext, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { Animated } from 'react-native';
import { useRoute } from 'expo-router';
import type { BarKey } from '@/logic/bar-map';
import type { IconName } from '@/ui/icons';

// REQ-1323: what a screen's bar knows of the page under it, by route: how far it is scrolled, how far down its dark top
// reaches, its search and its buttons. The page tells it (screen/pull-actions.tsx, useBarAct); the bar only draws it: the
// system's own on an iPhone (ui/system-bar.ios.tsx), ui/bar.tsx on Android.
export interface BarItem { label: string; icon?: IconName; /** the SF Symbol on an iPhone */ sf?: string; onPress?: () => void; items?: BarItem[]; badge?: number; on?: boolean; danger?: boolean; disabled?: boolean }
export interface BarSearch { placeholder: string; value: string; onChange: (v: string) => void; onSubmit?: () => void }
interface Kept { key: BarKey; id: string; item: BarItem; /** every screen's own (ui/bar-items.tsx), shown when the page has none of that name */ base: boolean }
export interface Head { y: Animated.Value; at: number; /** the large title, or the dark top, has scrolled away */ past: boolean; bg: string; big: boolean; /** where the dark top ends, 0 when there is none */ dark: number; /** where the photo at the top of a dark top ends: the bar lies clear over it until then */ photo: number; search: (() => void) | null; /** the search field of the list */ field: BarSearch | null; /** the portal page shown, which decides its buttons */ path: string | null; acts: Map<string, Kept>; /** the page's list runs on under the bar */ under: boolean; /** how far down the system's bar reaches now (an iPhone's gets lower as its large title goes into it) */ bar: number; v: number; subs: Set<() => void> }
const heads = new Map<string, Head>();
/** How far the large title moves before the small one stands in the bar. */
export const BIG_EDGE = 34;
export function headOf(key: string): Head {
  let h = heads.get(key);
  if (!h) { h = { y: new Animated.Value(0), at: 0, past: false, bg: color.white, big: false, dark: 0, photo: 0, search: null, field: null, path: null, acts: new Map(), under: false, bar: 0, v: 0, subs: new Set() }; heads.set(key, h); }
  return h;
}
export const forgetHead = (key: string) => { heads.delete(key); };
const isPast = (h: Head) => h.at > (h.dark ? Math.max(0, h.dark - 8) : h.big ? BIG_EDGE : 4);
export function setHead(h: Head, p: Partial<Pick<Head, 'bg' | 'big' | 'dark' | 'photo' | 'search' | 'field' | 'path' | 'under'>>) {
  if ((Object.keys(p) as Array<keyof typeof p>).every((k) => h[k] === p[k])) return;
  Object.assign(h, p); h.past = isPast(h); h.v += 1; h.subs.forEach((f) => f());
}
const bump = (h: Head) => { h.v += 1; h.subs.forEach((f) => f()); };
/** what a bar shows of a button: a new function alone draws nothing again */
const face = (i: BarItem): string => [i.label, i.icon, i.sf, i.badge, i.on, i.danger, i.disabled, !!i.onPress, ...(i.items ?? []).map(face)].join('\u0001');
/** A page's own button in its bar, for as long as the part that calls this is on screen; null: none. Which of them a
 *  screen shows, and where, is logic/bar-map.ts. */
export function useBarAct(key: BarKey, item: BarItem | null, base = false): void {
  const h = headOf(useRoute().key);
  const id = useId();
  const now = useRef(item); now.current = item;
  const look = item ? face(item) : '';
  useLayoutEffect(() => {
    if (!now.current) return;
    // the bar calls the newest function: the items are read through the ref
    const live = (at: () => BarItem | undefined): BarItem => { const i = at()!; return { ...i, onPress: i.onPress ? () => at()?.onPress?.() : undefined, items: i.items?.map((_, n) => live(() => at()?.items?.[n])) }; };
    h.acts.set(id, { key, id, base, item: live(() => now.current ?? undefined) }); bump(h);
    return () => { h.acts.delete(id); bump(h); };
  }, [h, id, key, look, base]);
}
/** The search of the page's list in its bar: the system's field on an iPhone. The words typed do not draw the bar again. */
export function useBarSearch(search: BarSearch | null): void {
  const h = headOf(useRoute().key);
  const now = useRef(search); now.current = search;
  const placeholder = search?.placeholder;
  useLayoutEffect(() => {
    if (placeholder === undefined) return;
    const field: BarSearch = { placeholder, get value() { return now.current?.value ?? ''; }, onChange: (v) => now.current?.onChange(v), onSubmit: () => now.current?.onSubmit?.() };
    setHead(h, { field });
    return () => { if (h.field === field) setHead(h, { field: null }); };
  }, [h, placeholder]);
}
export function scrollHead(h: Head, y: number) {
  h.at = y; h.y.setValue(y);
  const past = isPast(h);
  if (past !== h.past) { h.past = past; h.v += 1; h.subs.forEach((f) => f()); }
}
export function useHead(key: string): Head {
  const h = headOf(key);
  useSyncExternalStore((f) => { h.subs.add(f); return () => { h.subs.delete(f); }; }, () => h.v, () => h.v);
  return h;
}

/** The large title a tab's page starts with (its tab's name); null where the bar holds the title. */
export const BigTitleCtx = createContext<string | null>(null);
/** True under a large title: a page's own first line is its subtitle there. */
export const UnderBig = createContext(false);
/** Inside a screen's page or a sheet: a waiting or failed state there is a part of it, elsewhere it is the whole screen (kit's Busy, Failed). */
export const InPage = createContext(false);
/** Inside a sheet, or a list inside a page: its scrolling is not the page's. */
export const HeadOff = createContext(false);

// the phone's clock and battery: white over a dark top, black over a light one
let tone: 'light' | 'dark' = 'light';
const toneSubs = new Set<() => void>();
export function setTone(t: 'light' | 'dark') { if (t !== tone) { tone = t; toneSubs.forEach((f) => f()); } }
export const useTone = () => useSyncExternalStore((f) => { toneSubs.add(f); return () => { toneSubs.delete(f); }; }, () => tone, () => tone);
