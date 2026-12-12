// r50 (5050): the addresses of a private shift calendar feed. Pure: the card and the unit test read it.
export type FeedScope = 'all' | 'mine';
export interface Feed { scope: FeedScope; token: string | null; created_at: string | null }
export interface FeedState { scopes: FeedScope[]; feeds: Feed[] }

const TOKEN = /^[0-9a-f]{64}$/;

/** The https address of a feed (what a calendar app downloads). */
export function feedUrl(site: string, token: string, cal: FeedCal = 'shifts'): string {
  if (!TOKEN.test(token)) throw new Error('Not a feed token');
  return `${site.replace(/\/$/, '')}/api/shift-feed/${token}.ics${cal === 'shifts' ? '' : `?cal=${cal}`}`;
}

/** REQ-876: three calendars on one private link, never one mixed calendar. */
export type FeedCal = 'shifts' | 'calls' | 'tasks';
export const CALS: { cal: FeedCal; name: string; what: string }[] = [
  { cal: 'shifts', name: 'My shifts', what: 'Your field shifts.' },
  { cal: 'calls', name: 'My calls', what: 'The weekly townhall, booked meetings and calls and, for an Admin, interview calls and the weekly Admin call.' },
  { cal: 'tasks', name: 'My tasks', what: 'Your field jobs and the to dos you have with a due time.' }
];
/** The address of one calendar made from the shifts address. */
export const calUrl = (shiftsUrl: string, cal: FeedCal) => (cal === 'shifts' ? shiftsUrl : `${shiftsUrl}?cal=${cal}`);

/** The same address as webcal://, which calendar apps open as a subscription. */
export const webcalUrl = (url: string) => url.replace(/^https?:\/\//, 'webcal://');

/** Google Calendar's "add by URL" page with the feed filled in: one click, then Add. */
export const googleAddUrl = (url: string) => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl(url))}`;

/** REQ-322: Apple Calendar (Mac, iPhone, iPad) opens a webcal:// address as a subscription. */
export const appleAddUrl = (url: string) => webcalUrl(url);

/** REQ-322: Outlook on the web's "add from web" page with the feed and its name filled in. */
export const outlookAddUrl = (url: string, name = 'CarmaCars') =>
  `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name)}`;

export const SCOPE_WORDS: Record<FeedScope, { title: string; lead: string }> = {
  all: { title: 'Add my shifts, calls and tasks to my calendar', lead: 'Three separate calendars, 14 days back to 60 days ahead. Shifts: every field shift, who claimed it or Open. Calls: the weekly townhall, meetings, interview calls and the weekly Admin call. Tasks: your jobs and to dos.' },
  mine: { title: 'Add my shifts, calls and tasks to my calendar', lead: 'Three separate calendars, 14 days back to 60 days ahead. Shifts: your shifts with the jobs given to you. Calls: the weekly townhall and your meetings. Tasks: your jobs and to dos.' }
};
