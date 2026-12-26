// Dec 12 (the owner, 14:10 UTC: "None of these buttons work" on the Admin menu): his page was opened before the 14:03 deploy.
// A page of an older build asks the new server for parts it no longer has, and a tap on a link can then do nothing. Each
// build carries its own id (NEXT_PUBLIC_BUILD, next.config.ts) and /api/build answers the live one; components/NewVersion
// compares them when the tab comes back and every few minutes. Dec 25 (REQ-1343, "everything was flashing"): the page never
// reloads itself for a new version. While the site is slow the server may send a copy of the build before, so a page that
// reloaded itself got the old copy again, on every return to the tab.

export const CHECK_EVERY_MS = 3 * 60_000;
/** Sent on window when something on this page failed because the page is of an older build (client-error/recover.ts). */
export const STALE_EVENT = 'cc-stale-page';
/** Whether this page is of another build than the live one; unknown counts as no. */
export const isOld = (mine: string, live: string | null): boolean => !!mine && !!live && mine !== live;
