/** How many lines an area of Admin > To do shows before its "Show N more", on the site and in the app (REQ-817: 76 lines due
 *  now made the page 15 screens long). */
export const AREA_SHOWS = 5;
/** The lines shown now; one line more than the limit is shown too, a button for it would take its place. */
export const linesShown = <T,>(lines: T[], shows: number, all: boolean): T[] => (all || lines.length <= shows + 1 ? lines : lines.slice(0, shows));
/** "3 now, 2 today" for an area's heading; the parts with nothing are left out. */
export function countWords(c: Record<1 | 2 | 3, number>): string {
  return ([[1, 'now'], [2, 'today'], [3, 'when you can']] as const).filter(([k]) => c[k] > 0).map(([k, w]) => `${c[k]} ${w}`).join(', ');
}
/** The heading's words for the lines it shows, so they follow the urgency and car filters (its count badge does). */
export const summaryOf = (lines: Array<{ when: 1 | 2 | 3 }>): string => countWords({ 1: lines.filter((l) => l.when === 1).length, 2: lines.filter((l) => l.when === 2).length, 3: lines.filter((l) => l.when === 3).length });
