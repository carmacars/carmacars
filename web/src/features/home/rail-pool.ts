// The cars sent to the home page's rail (REQ-318). The rail shows 7; sending every car's card put about 500 KB of page data on the
// phone (180 cars, Dec 22). The page is made again each hour: each hour takes the next 21 cars, so every car gets its turn and a
// visitor still sees a different 7 on each visit. When the listings are chosen by hand (not random) the featured ones come first.
export const RAIL_POOL = 21;

export function railPool<T extends { is_featured: boolean }>(fleet: T[], random: boolean, hour = Math.floor(Date.now() / 3600_000), size = RAIL_POOL): T[] {
  if (!random) return [...fleet.filter((c) => c.is_featured), ...fleet.filter((c) => !c.is_featured)].slice(0, size);
  if (fleet.length <= size) return fleet;
  const start = (hour * size) % fleet.length;
  return [...fleet.slice(start), ...fleet.slice(0, start)].slice(0, size);
}
