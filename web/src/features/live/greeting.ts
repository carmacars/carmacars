// The chat greeting (migration 0100): where it may open, and when. Pure functions (no browser) so they are unit tested;
// the database answers the words for the page (public.chat_greeting) and refuses the same pages again.

/** Never in the portals, sign-in, booking, checkout, pay or sign pages. */
const NO_GREET = /^\/(account|owner|admin|va|field|investor|partner|portal|staff|suspended-pay|sign|sign-in|sign-document|create-account|reset-password|update-password|two-step|choose-portal|read-only|link-expired|guide-pdf|files|d|r|auth|book|my-request|continue|checkout|pay|payment)(\/|$)/;
const PAYSIGN = /\/(pay|payment|sign|checkout)(\/|$)/;
export const greetingAllowed = (path: string) => !NO_GREET.test(path) && !PAYSIGN.test(path);

/** REQ-1501: at most four in a visit, each this long after the one before (ms). */
export const GREETINGS = 4;
const GAPS = [0, 2, 4, 6].map((m) => m * 60_000);

/** How long until the next greeting opens (ms from now): the first one its seconds after the visit's first page, the
 *  others a few minutes after the one before; null when none opens any more in this visit (off, No thanks, four shown, a chat going). */
export function greetingWait(a: { after: number; start: number; now: number; done?: boolean; chatting?: boolean; shown?: number; last?: number }): number | null {
  const shown = a.shown ?? 0;
  if (!(a.after > 0) || a.done || a.chatting || shown >= GREETINGS) return null;
  return Math.max(0, (shown ? (a.last ?? a.now) + GAPS[shown]! : a.start + a.after * 1000) - a.now);
}
