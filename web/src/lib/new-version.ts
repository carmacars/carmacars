// Dec 12 (Abbas, 14:10 UTC: "None of these buttons work" on the Admin menu): his page was opened before the 14:03 deploy.
// A page of an older build asks the new server for parts it no longer has, and a tap on a link can then do nothing. Each
// build carries its own id (NEXT_PUBLIC_BUILD, next.config.ts) and /api/build answers the live one; components/NewVersion
// compares them when the tab comes back and every few minutes. Pure (tested in chunk-guard.test.ts).

export const CHECK_EVERY_MS = 3 * 60_000;

/** Where the build this tab already reloaded for is kept (REQ-1343): a kept copy of the page can still be the old build after
 *  the reload, and it then reloaded again on every tap. One reload for a live build, then the notice. */
export const TRIED_KEY = 'cc-build-tried';
/** What to do once the live build is known: nothing, reload now (nobody is typing, no dialog open), or show a notice and
 *  open the next tapped link as a full page load (the page stays as it is until then, so nothing typed is lost). */
export function decide(o: { mine: string; live: string | null; typing: boolean; dialog: boolean; hidden: boolean; tried?: string | null }): 'none' | 'reload' | 'notice' {
  if (!o.live || !o.mine || o.live === o.mine) return 'none';
  return o.typing || o.dialog || o.hidden || o.tried === o.live ? 'notice' : 'reload';
}
