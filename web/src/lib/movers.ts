// REQ-1160 (owner Dec 14: every car with a cutout joins the pull-to-refresh pool as well as the home cutouts): the pull's
// movers are every side cutout of the pool, with no cap. Pure, so a test can pin it (movers.test.ts).
import { isCutoutKey } from './cutout-sizes.ts';
import type { SiteCutout } from './slot-cars.ts';

export type PullMover = { url: string; width: number; height: number; facing: 'left' | 'right' };

/** REQ-318 (Dec 23): the band draws its car 34 px tall, and every phone page loaded two of the full files ahead (about 1.4 MB). */
export const moverUrl = (path: string, app: string, url: (path: string) => string) => (isCutoutKey(path) ? `${app}/cutout/480/${path}` : url(path));

export function moversOf(cutouts: SiteCutout[], url: (path: string) => string): PullMover[] {
  return cutouts.filter((x) => !x.shot || x.shot === 'left').map((c) => ({ url: url(c.path), width: c.width, height: c.height, facing: c.facing }));
}
