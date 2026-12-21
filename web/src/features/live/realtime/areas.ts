// Live updates (hub.ts): which of the portal's live areas each screen watches, and when a refresh waits for typing.
// The portal frames get one token per area the person may read (server/live.ts); the frame's LivePortal picks the areas
// of the screen shown from its path. A booking's own page watches its booking instead (LiveBooking), so it is not read
// again for every other booking's change. No imports: unit tested in Node (areas.test.ts).

// r48: 'tasks' (the To do lists, Today and the overview; migration 2980)
// r48 (2995): calls is the caller pop-up's own topic (never a screen's refresh: no route lists it)
export type LiveArea = 'bookings' | 'requests' | 'leads' | 'messages' | 'field' | 'tasks' | 'me' | 'renter' | 'owner' | 'calls';

const STAFF_ROUTES: [RegExp, LiveArea[]][] = [
  // a booking's own page and its sub pages: LiveBooking (the booking's topic)
  [/^\/(admin|staff)\/bookings\/(?!new(\/|$)|past-trips(\/|$))[^/]+/, []],
  [/^\/(admin|staff)\/(bookings|past-trips|payments|deposit-reviews|money)(\/|$)/, ['bookings']],
  [/^\/(admin|staff)\/(requests|offers|quotes|unanswered)(\/|$)/, ['requests', 'bookings']],
  [/^\/(admin|staff)\/(leads|sales-leads|my-sales|owner-leads|game-leads|owner-pipeline|sales-start)(\/|$)/, ['leads']],
  [/^\/(admin|staff)\/(messages|chat|visitors)(\/|$)/, ['messages']],
  [/^\/(admin|staff)\/(today|overview)(\/|$)/, ['bookings', 'requests', 'field', 'tasks']],
  [/^\/(admin|staff)\/(calendar|live|live-map)(\/|$)/, ['bookings', 'requests', 'field']],
  [/^\/(admin|staff)\/(tasks|todo)(\/|$)/, ['tasks']],
  [/^\/(admin|staff)\/(field-jobs|field|schedule|schedules|field-hours|timesheet|hours|checks)(\/|$)/, ['field']],
  [/^\/(admin|staff)\/?$/, ['bookings', 'requests', 'leads', 'field', 'tasks']]
];

/** The areas a portal screen watches; 'me' (the person's own alerts and messages) is on every portal screen. */
export function areasFor(path: string): LiveArea[] {
  const p = (path.split(/[?#]/)[0] ?? '').replace(/\/+$/, '') || '/';
  if (p.startsWith('/account')) return ['me', 'renter'];
  if (p.startsWith('/owner')) return ['me', 'owner'];
  if (p.startsWith('/admin') || p.startsWith('/staff')) {
    for (const [re, areas] of STAFF_ROUTES) if (re.test(p)) return ['me', ...areas];
    return ['me'];
  }
  return [];
}

/** The tokens to watch: the areas' tokens that the server gave (an area the person may not read has none). */
export function topicsFor(path: string, tokens: Partial<Record<LiveArea, string>>): string[] {
  return areasFor(path).map((a) => tokens[a]).filter((t): t is string => typeof t === 'string' && t.length > 0);
}

/** Longest wait for someone typing before the refresh runs anyway (a refresh keeps what is typed, this only avoids a
 *  jump under the cursor). */
export const TYPING_WAIT_MS = 8000;
/** Refreshes closer together than this run once (the last change is never lost: a trailing refresh follows). */
export const REFRESH_GAP_MS = 1500;

/** REQ-148 (Nov 28: the Marketplace page failed 46 times in a minute): while the page shows its error panel, a live change
 *  never renders it again. The panel tries again by itself, waiting longer each time (lib/client-error/ErrorPanel.tsx);
 *  a live refresh every 1.5 seconds would send the failing page back to a busy server again and again. */
export function refreshPaused(doc: { querySelector(s: string): unknown } | null | undefined): boolean {
  // only a server failure (the panel then retries by itself); a page that failed on the device still refreshes
  return !!doc?.querySelector('[data-testid="error-panel"][data-cause="server"]');
}

type El = { tagName?: string; isContentEditable?: boolean; type?: string; readOnly?: boolean; disabled?: boolean } | null | undefined;
/** Whether the focused element is a field someone is typing in. */
export function typingIn(el: El): boolean {
  if (!el || el.disabled || el.readOnly) return false;
  if (el.isContentEditable) return true;
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'hidden'].includes((el.type ?? 'text').toLowerCase());
}
