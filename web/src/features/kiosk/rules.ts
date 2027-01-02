// Customer tablet mode's rules (REQ-1306), pure: what a tapped link does, when a quiet screen clears itself, and what of a
// reload is kept. features/kiosk/KioskFlow.tsx acts on them.

/** Nobody touched the screen for this long: "Still there?" */
export const ASK_AFTER_MS = 120_000;
/** then this long until it clears */
export const CLEAR_AFTER_MS = 30_000;
/** The sent screen goes back to the start by itself. */
export const SENT_FOR_MS = 60_000;

export type LinkAct = { do: 'pick'; slug: string; query: string } | { do: 'read'; path: string } | { do: 'stay' } | { do: 'nothing' };
const READ = new Set(['/terms', '/privacy', '/cancellation-policy', '/delete-account', '/credit-card-rental-coverage']);
/** A link on the tablet never leaves it: a car is chosen, a policy opens over the page, a mark on this page scrolls, the
 *  rest does nothing. */
export function linkAct(href: string, here: string): LinkAct {
  let u: URL, h: URL;
  try { h = new URL(here); u = new URL(href, h); } catch { return { do: 'nothing' }; }
  if (u.origin !== h.origin) return { do: 'nothing' };
  if (u.hash && u.pathname === h.pathname && u.search === h.search) return { do: 'stay' };
  const car = /^\/(?:cars|book)\/([a-z0-9-]+)\/?$/.exec(u.pathname);
  if (car) {
    const q = new URLSearchParams();
    for (const k of ['from', 'to', 'tf', 'tt']) { const v = u.searchParams.get(k); if (v) q.set(k, v); }
    return { do: 'pick', slug: car[1]!, query: q.toString() };
  }
  const path = u.pathname.replace(/(.)\/$/, '$1');
  return READ.has(path) ? { do: 'read', path } : { do: 'nothing' };
}

export type Screen = 'welcome' | 'cars' | 'form' | 'sent';
/** Seconds left on "Still there?", null while it is not asked, 0 when the screen must clear. */
export function quiet(screen: Screen, idleMs: number): number | null {
  if (screen === 'welcome') return null;
  if (screen === 'sent') return idleMs >= SENT_FOR_MS ? 0 : null;
  if (idleMs < ASK_AFTER_MS) return null;
  return Math.max(0, Math.ceil((ASK_AFTER_MS + CLEAR_AFTER_MS - idleMs) / 1000));
}

export interface Kept { screen: Screen; vid: string; slug: string; query: string; at: number }
/** After a reload the same customer goes on; a screen left longer than the quiet time is a new customer's. A request that
 *  waits for the connection is kept however long that takes. */
export function resume(k: Kept | null, now: number, waiting: boolean): Kept | null {
  if (!k || !k.vid || (k.screen !== 'cars' && k.screen !== 'form')) return null;
  return waiting || (now >= k.at && now - k.at < ASK_AFTER_MS + CLEAR_AFTER_MS) ? k : null;
}
