// REQ-1303 (the owner, Dec 24: "staff have to scroll through the what's new in order to move forward so they can see the changes"):
// the rules of the What's new pop-up, for the website (WhatsNewClient.tsx) and the phone app (clients/sframe/WhatsNew.tsx).
// Pure: no DOM, no React.
import { opensWhileOnboarding } from '../academy/gate.ts';

export const WORDS = { title: 'What\'s new', done: 'Got it', cue: 'Scroll to the end', list: 'The changes' } as const;

/** Every staff role reads to the end. Admin, owner, partner, investor and renter keep a pop-up they can close at any time. */
export const mustRead = (portal: string): boolean => portal === 'staff';

/** Room for rounded pixels and a zoomed page: the last line is in view. */
const SLACK = 8;
/** The end of the list is in view: scrolled there, or the list is short enough to fit. A list with no size (closed) is not. */
export const endReached = (top: number, view: number, full: number): boolean => view > 0 && full > 0 && full - view - top <= SLACK;

/** May it be dismissed (Got it, Esc, the backdrop, the back button)? Opened from the menu it always may. */
export const mayDismiss = (o: { must: boolean; own: boolean; seenEnd: boolean }): boolean => !o.must || o.own || o.seenEnd;

// Pages where something is under way: a check-in or check-out, a signature, an ID check, the customer tablet, a camera, a meeting
const BUSY_PAGE = [
  /^\/kiosk(\/|$)/, /\/sign(-now)?(\/|$)/, /\/handover\//,
  /^\/staff\/field\/(jobs\/|help\/|check-ins\/|camera)/, /^\/staff\/(check-ins|verify|interview|meetings)\//, /^\/staff\/townhall\/live(\/|$)/
];
/** It waits (and leaves the screen if it was open): a call that rings or runs, a page where something is under way, and the
 *  onboarding pages, the only ones a person held by the Academy can open. `phase` is the staff phone's (features/phone/voice.ts). */
export function mustWait(path: string, phase = 'idle'): boolean {
  const p = path.split('?')[0]!;
  return (phase !== 'idle' && phase !== 'problem') || BUSY_PAGE.some((r) => r.test(p)) || opensWhileOnboarding(p);
}

/** What Got it leaves in the browser or phone ("<date> <release>"): other tabs close, and a failed save does not ask again. */
export const seenMark = (date: string, release: string): string => `${date} ${release}`;
export const covers = (mark: string | null | undefined, date: string, release: string): boolean =>
  !!mark && (mark === seenMark(date, release) || mark.slice(0, 10) > date);
