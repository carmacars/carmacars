/** How many lines an area of Admin > To do shows before its "Show N more", on the site and in the app (REQ-817: 76 lines due
 *  now made the page 15 screens long). */
export const AREA_SHOWS = 5;
/** The lines shown now; one line more than the limit is shown too, a button for it would take its place. */
export const linesShown = <T,>(lines: T[], shows: number, all: boolean): T[] => (all || lines.length <= shows + 1 ? lines : lines.slice(0, shows));
