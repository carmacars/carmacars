// REQ-572 (owner, Dec 3: "include all variations of all of the neighborhood names and the cities and the regions"): the other
// names of a place, read from GeoNames' alternate names (CC BY 4.0). No imports: the places build script and the unit test
// run it in Node. A row is a line of alternateNames-<country>.txt: id, geonameid, isolanguage, name, isPreferredName,
// isShortName, isColloquial, isHistoric. Codes and links in the language column ("iata", "link", "post", "abbr" ...) are not names.
const NOT_NAMES = /^(link|post|iata|icao|faac|abbr|wkdt|unlc|tcid|lauc|nuts|phon|piny|fr_1793|geoid|uicn|via|name)$/;
const MAX = 8;

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The names worth showing and matching for a place: English, French, or no language; current; not the place's own name;
 *  no number or code; each once; at most 8, preferred and colloquial names first. */
export function cleanAltNames(main: string, rows: string[][]): string[] {
  const seen = new Set([plain(main)]);
  const scored: Array<{ n: string; s: number }> = [];
  for (const c of rows) {
    const lang = c[2] ?? '', n = (c[3] ?? '').trim(), preferred = c[4] === '1', colloquial = c[6] === '1', historic = c[7] === '1';
    if (!n || historic || NOT_NAMES.test(lang) || (lang && lang !== 'en' && lang !== 'fr')) continue;
    if (n.length < 3 || n.length > 60 || /\d/.test(n) || /[,;|/]/.test(n)) continue;
    const k = plain(n);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    scored.push({ n, s: (preferred ? 2 : 0) + (colloquial ? 1 : 0) + (lang === 'en' ? 0.5 : 0) });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, MAX).map((x) => x.n);
}

/** True when a typed search matches the place's name or one of its other names (ignoring case, accents and punctuation). */
export function matchesPlace(q: string, name: string, alt: readonly string[]): boolean {
  const k = plain(q);
  return !!k && [name, ...alt].some((n) => plain(n).includes(k));
}
