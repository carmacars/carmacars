// REQ-1444: the one rule of every drop-down's search, website and app. Pure, no imports: the app reads this file too.

/** A list with more choices than this gets a search box. Five or fewer (yes/no, a season, a status of three) are all in view
 *  already, so they open as before: a search box there is one more thing in the way. */
export const SEARCH_OVER = 5;

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every word typed must be found, in any order, accents or not ("montreal" finds Montréal); a code or plate typed with or
 *  without a dash or space also matches ("cc1234" finds CC-1234). */
export function searchHit(text: string, q: string): boolean {
  const t = fold(q);
  if (!t) return true;
  const h = fold(text);
  return t.split(' ').every((w) => h.includes(w)) || h.replace(/ /g, '').includes(t.replace(/ /g, ''));
}
