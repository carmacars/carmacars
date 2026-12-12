// A sitemap lastmod (release 35, part M; migration 1100): the later of a page's own date and the content epoch (when
// the facts every programmatic page shows, or its template, last changed), so a page's lastmod moves when its content
// does. Pure (the unit test runs it in Node).
export function withEpoch(d: string | null, epoch: number): string | null {
  const t = d ? Date.parse(d) : NaN;
  const m = Math.max(Number.isFinite(t) ? t : 0, epoch);
  return m > 0 ? new Date(m).toISOString() : null;
}

// REQ-1093 (Google rater guidelines, Dec 10 2026: a fake "updated" date that makes old content look new is rated Low):
// the "Updated" day on an answer block is the last day the facts it shows really changed: the content epoch (site facts,
// fuel, fees or the template), a car going live, and the pages' and guides' own content dates. Never a car row's
// updated_at, which moves on any write (a photo, a status) and so showed today on almost every visit.
const day = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);
export function factsUpdated(cars: ReadonlyArray<{ published_at: string | null }>, epoch: string | null, more: ReadonlyArray<string | null | undefined> = []): string | null {
  return [epoch, ...cars.map((c) => c.published_at), ...more].map(day).filter((x): x is string => !!x).sort().pop() ?? null;
}
