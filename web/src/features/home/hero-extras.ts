// REQ-894: the home hero reads "Book with an extra" and the extras (the add-ons) change as the page scrolls, not on a timer.
// Pure, so the hero and its unit test share the rule (hero-extras.test.ts).
export const HERO_HEAD = 'Book with an extra';

/** The extra to show: scroll 0 shows the first, the end of the hero's range shows the last, in even steps. */
export function extraIndex(scrollY: number, range: number, count: number): number {
  if (count <= 1 || !(range > 0)) return 0;
  const p = Math.min(1, Math.max(0, scrollY / range));
  return Math.min(count - 1, Math.floor(p * count));
}

/** The names the hero lists: the add-ons the catalogue returns for a car, once each, at most 6 (a longer name is left out). */
export function heroExtras(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const names = list.map((a) => (a && typeof a === 'object' && typeof (a as { name?: unknown }).name === 'string' ? ((a as { name: string }).name).trim() : '')).filter((n) => n && n.length <= 28);
  return [...new Set(names)].slice(0, 6);
}
