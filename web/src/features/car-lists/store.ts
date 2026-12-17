// Saved cars, compare (up to 4) and recently viewed (REQ-658, from the Ajar uRent list YP-22, YP-27, YP-41). The three
// lists live in this browser only (local storage, car slugs and nothing else); no account, no server, no tracker. No
// imports, so the unit tests run it as it is.

export const KEYS = { saved: 'cc_saved', compare: 'cc_compare', recent: 'cc_recent' } as const;
export type ListName = keyof typeof KEYS;
export const CAPS: Record<ListName, number> = { saved: 50, compare: 4, recent: 8 };

const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;

/** What local storage held, as a clean list: only slugs, no repeats, never past the cap. */
export function parseList(raw: string | null | undefined, cap: number): string[] {
  if (!raw) return [];
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) if (typeof x === 'string' && SLUG.test(x) && !out.includes(x)) out.push(x);
  return out.slice(0, cap);
}

/** Add the slug when it is not in the list, else take it out. A full list refuses the add (`full`), so the 5th compare is refused. */
export function toggle(list: string[], slug: string, cap: number): { list: string[]; full: boolean } {
  if (list.includes(slug)) return { list: list.filter((s) => s !== slug), full: false };
  if (!SLUG.test(slug)) return { list, full: false };
  if (list.length >= cap) return { list, full: true };
  return { list: [...list, slug], full: false };
}

/** The car just looked at goes first; the oldest drop off. */
export function pushRecent(list: string[], slug: string, cap: number): string[] {
  if (!SLUG.test(slug)) return list;
  return [slug, ...list.filter((s) => s !== slug)].slice(0, cap);
}

/** The cars of a list in the list's order; a car no longer on the site is left out. */
export function pick<T extends { slug: string }>(cars: T[], list: string[]): T[] {
  const by = new Map(cars.map((c) => [c.slug, c]));
  return list.map((s) => by.get(s)).filter((c): c is T => !!c);
}
