// The cars sent to the home page's rail (REQ-318). The rail shows 7; sending every car's card put about 500 KB of page data on the
// phone (180 cars, Dec 22). The page is made again each hour: each hour takes the next 21 cars, so every car gets its turn and a
// visitor still sees a different 7 on each visit. When the listings are chosen by hand (not random) the featured ones come first.
// REQ-1017: cars whose first photo is a studio (edited) one lead: up to 7 of the pool, and the first 5 of the 7 shown.
// A car an Admin pinned (Admin > the car > Pin to the top, 0352) stands first, on every visit, as it does on /cars.
// REQ-197, REQ-1317: an example car never stands in the row, and a car with only a sample photo or none waits until no other is left.
export const RAIL_POOL = 21;
const LEAD_POOL = 7, LEAD_SHOWN = 5;

const turn = <T>(list: T[], hour: number, n: number): T[] => {
  if (list.length <= n) return list;
  const start = (hour * n) % list.length;
  return [...list.slice(start), ...list.slice(0, start)].slice(0, n);
};

export function railPool<T extends { is_featured: boolean; is_sample?: boolean; pinned?: boolean; cover?: { generated?: boolean; sample?: boolean; placeholder?: boolean } | null }>(all: T[], random: boolean, hour = Math.floor(Date.now() / 3600_000), size = RAIL_POOL): T[] {
  const real = all.filter((c) => !c.is_sample), shown = real.length >= 3 ? real : all;
  // the list comes pinned first in pin order (app.public_fleet_trending)
  const pinned = shown.filter((c) => c.pinned).slice(0, size), fleet = shown.filter((c) => !pinned.includes(c));
  size -= pinned.length;
  if (!random) return [...pinned, ...[...fleet.filter((c) => c.is_featured), ...fleet.filter((c) => !c.is_featured)].slice(0, size)];
  const edited = turn(fleet.filter((c) => c.cover?.generated), hour, LEAD_POOL);
  const rest = fleet.filter((c) => !c.cover?.generated), own = rest.filter((c) => c.cover && !c.cover.sample && !c.cover.placeholder);
  const seen = turn(own, hour, size - edited.length);
  return [...pinned, ...edited, ...seen, ...turn(rest.filter((c) => !own.includes(c)), hour, size - edited.length - seen.length)];
}

/** The cars shown, from the pool in the order given (shuffled on each visit): the pinned ones (in pool order), the first
 *  edited ones, then the rest. */
export function railPick(order: number[], edited: (i: number) => boolean, count: number, pinned: (i: number) => boolean = () => false): number[] {
  const top = order.filter(pinned).sort((a, b) => a - b), others = order.filter((i) => !pinned(i));
  const lead = others.filter(edited).slice(0, Math.max(0, LEAD_SHOWN - top.length));
  const rest = others.filter((i) => !edited(i)), more = others.filter((i) => edited(i) && !lead.includes(i));
  return [...top, ...lead, ...rest, ...more].slice(0, count);
}
