import { createContext, useSyncExternalStore } from 'react';
import { Animated } from 'react-native';

// REQ-1323 (Abbas, Dec 25: "The headers still look ugly and not app like"): what a screen's bar (ui/bar.tsx) knows of the page
// under it, by route: how far it is scrolled, whether its large title is on the page, how far down its dark top reaches,
// and its search. The page's scroll view tells it (screen/pull-actions.tsx); the bar only draws it.
export interface Head { y: Animated.Value; at: number; /** the large title, or the dark top, has scrolled away */ past: boolean; bg: string; big: boolean; /** where the dark top ends, 0 when there is none */ dark: number; /** where the photo at the top of a dark top ends: the bar lies clear over it until then */ photo: number; search: (() => void) | null; v: number; subs: Set<() => void> }
const heads = new Map<string, Head>();
/** How far the large title moves before the small one stands in the bar. */
export const BIG_EDGE = 34;
export function headOf(key: string): Head {
  let h = heads.get(key);
  if (!h) { h = { y: new Animated.Value(0), at: 0, past: false, bg: '#FFFFFF', big: false, dark: 0, photo: 0, search: null, v: 0, subs: new Set() }; heads.set(key, h); }
  return h;
}
export const forgetHead = (key: string) => { heads.delete(key); };
const isPast = (h: Head) => h.at > (h.dark ? Math.max(0, h.dark - 8) : h.big ? BIG_EDGE : 4);
export function setHead(h: Head, p: Partial<Pick<Head, 'bg' | 'big' | 'dark' | 'photo' | 'search'>>) {
  if ((Object.keys(p) as Array<keyof typeof p>).every((k) => h[k] === p[k])) return;
  Object.assign(h, p); h.past = isPast(h); h.v += 1; h.subs.forEach((f) => f());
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
