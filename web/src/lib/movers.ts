// REQ-1160 (Abbas Dec 14: every car with a cutout joins the pull-to-refresh pool as well as the home cutouts): the pull's
// movers are every side cutout of the pool, with no cap. Pure, so a test can pin it (movers.test.ts).
import type { SiteCutout } from './slot-cars.ts';

export type PullMover = { url: string; width: number; height: number; facing: 'left' | 'right' };

export function moversOf(cutouts: SiteCutout[], url: (path: string) => string): PullMover[] {
  return cutouts.filter((x) => !x.shot || x.shot === 'left').map((c) => ({ url: url(c.path), width: c.width, height: c.height, facing: c.facing }));
}
