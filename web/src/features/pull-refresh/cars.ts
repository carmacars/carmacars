// REQ-1002 (Abbas, Dec 12: "the entire page should go down, kind of like revealing like a hidden backdrop ... make that
// like a red background ... make sure that the car is changed each time"): the pull to refresh backdrop of the website
// (PullToRefresh.tsx) and the app (apps/carmacars-native src/ui/screen/pull-actions.tsx), one set of rules for both.
// Pure, no imports: the app reads it through src/shared.ts.
//
// The page slides down as it is pulled and a red band opens above it. A real car (a side cutout of our own fleet, the
// car cards' drive-off art) drives in along a road line in that band, idles while the page reloads, then drives off to
// the right. The car never draws over the page: it stays inside the band. Each pull shows the next car of the fleet.

export interface PullCar { url: string; width: number; height: number; facing: 'left' | 'right' }

/** The band's numbers (px): the band stays `busy` tall while the page reloads; the car is `car` tall and rides `road` above the band's bottom edge. */
export const BAND = { busy: 72, car: 34, road: 12, dash: 18, gap: 14 } as const;

/** The next car to show: a different one on every pull while the fleet has more than one, round the list in order. */
export function nextCar(count: number, last: number): number {
  if (count <= 0) return -1;
  if (last < 0 || last >= count) return Math.floor(Math.random() * count);
  return (last + 1) % count;
}

/** The car's width for its height, from the cutout's own size. */
export const carWidth = (c: Pick<PullCar, 'width' | 'height'>, h: number = BAND.car) => Math.round((c.width / Math.max(1, c.height)) * h);

/** Where the car's left edge is: off screen at the left with no pull, centred once the pull reaches the trigger. */
export function carX(width: number, carW: number, pull: number, trigger: number): number {
  const f = Math.max(0, Math.min(1, pull / Math.max(1, trigger)));
  return Math.round(-carW + ((width - carW) / 2 + carW) * f);
}
