// A car an Admin pinned to the top (0352) also leads the other lists no visitor sorted. `fleet` is the public fleet,
// which comes pinned first in pin order.
export function pinnedFirst<T extends { slug: string }>(cars: T[], fleet: ReadonlyArray<{ slug: string; pinned?: boolean }>): T[] {
  const place = new Map(fleet.filter((c) => c.pinned).map((c, i) => [c.slug, i]));
  const at = (c: T) => place.get(c.slug) ?? place.size;
  return place.size ? [...cars].sort((a, b) => at(a) - at(b)) : cars;
}
