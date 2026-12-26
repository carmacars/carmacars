// REQ-845 pull-down actions (/mnt/project-files/pull-down-actions/spec.md) and the r50 branded pull to refresh. ONE copy for
// the website (PullToRefresh.tsx) and the app (apps/carmacars-native/src/logic/pull.ts re-exports it): the numbers and the stages, pure for the unit test. No imports.
//
// Pull a list down from its very top: a short pull on a list with a search field opens the search; past `trigger` a
// release refreshes (with a haptic tick); pulled past `tray` and held for `holdMs`, a tray of the list's actions slides in
// and a release over one runs it.
export const PULL = { search: 36, trigger: 72, tray: 120, max: 150, rest: 56, size: 40, holdMs: 280, leaveMs: 300, busyMs: 900 } as const;

/** How far the mark follows a finger dragged `dy` down: one to one at first, then stiffer, never past max (as the site's). */
export function pullDistance(dy: number): number {
  if (!(dy > 0)) return 0;
  const eased = dy <= 40 ? dy * 0.6 : 24 + (dy - 40) * 0.4;
  return Math.min(PULL.max, Math.round(eased));
}
/** The finger's raw travel for a shown distance (the inverse of pullDistance below max), for iOS's own bounce offset. */
export function dragFor(shown: number): number {
  if (!(shown > 0)) return 0;
  return shown <= 24 ? shown / 0.6 : 40 + (shown - 24) / 0.4;
}

export type Stage = 'none' | 'search' | 'refresh' | 'tray';
/** What a release does at this distance. `held`: the finger stayed past the tray line for holdMs. */
export function stageOf(dist: number, o: { hasSearch: boolean; hasTray: boolean; held: boolean }): Stage {
  if (o.hasTray && o.held && dist >= PULL.tray) return 'tray';
  if (dist >= PULL.trigger) return 'refresh';
  if (o.hasSearch && dist >= PULL.search) return 'search';
  return 'none';
}
/** Which tray action is under the finger: the tray spreads the actions evenly across the width. */
export function trayIndex(x: number, width: number, count: number): number {
  if (count <= 0 || !(width > 0)) return -1;
  return Math.max(0, Math.min(count - 1, Math.floor((Math.max(0, x) / width) * count)));
}
/** The mark's turn while pulling (0 to 270 degrees by the trigger), as the site's .ptr__dot. */
export const turnOf = (dist: number) => Math.round(Math.min(1, dist / PULL.trigger) * 270);

/** REQ-1059 (Dec 13, the owner: a visitor's refresh animation "isn't showing up for them"): the branded pull is on for every page
 *  of a touch phone (iPhone Safari's own pull is turned off where it is on), not only the app, a home-screen site and the
 *  portal lists; the action tray stays with the lists. */
export const pullOn = (o: { shell: boolean; touch: boolean }): boolean => o.shell || o.touch;
/** The fleet cutouts to load ahead: the car shown and the next one, never the whole fleet (every cutout loaded at once
 *  added memory on every page of a phone). */
export function aheadCars(count: number, shown: number, next: (count: number, last: number) => number): number[] {
  if (count <= 0 || shown < 0) return [];
  const n = next(count, shown);
  return n === shown ? [shown] : [shown, n];
}
