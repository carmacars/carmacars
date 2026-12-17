// r50 (5050): the addresses of a private shift calendar feed. Pure: the card and the unit test read it.
export type FeedScope = 'all' | 'mine';
export interface Feed { scope: FeedScope; token: string | null; created_at: string | null }
export interface FeedState { scopes: FeedScope[]; feeds: Feed[] }

const TOKEN = /^[0-9a-f]{64}$/;

/** The https address of a feed (what a calendar app downloads). */
export function feedUrl(site: string, token: string): string {
  if (!TOKEN.test(token)) throw new Error('Not a feed token');
  return `${site.replace(/\/$/, '')}/api/shift-feed/${token}.ics`;
}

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
  all: { title: 'Add shifts, townhalls, interviews and Admin calls to my calendar', lead: 'Every field shift, 14 days back to 60 days ahead: who claimed it or Open, the tasks on it, and a link to it. Also the weekly townhall and, for an Admin, every booked interview call with its link and the weekly Admin call.' },
  mine: { title: 'Add my shifts and townhalls to my calendar', lead: 'Your shifts, 14 days back to 60 days ahead, with the tasks given to you, and the weekly townhall. For an Admin, also every booked interview call and the weekly Admin call.' }
};
