import type { SlotPhoto } from './types.ts';
import { SLOT_CARS, type SlotCarBox } from './slot-cars-data.ts';
import type { AppScene } from '../features/mobile-api/contract.ts';

// Release 48 O (3080). The owner (Nov 15): the decorative sections and the home hero (not the listings or the car cards)
// show a real fleet car as a background-removed cutout at the exact angle, size and position of the sample car of the
// section photo, over the section's own background (no dealership background), the hero rotating through real cars.
//   * The section photo must still be the stand-in that has the sample car (its file name); the plate is that photo
//     without the car (scripts/slot-plates.mjs), the boxes are where the sample car stood (src/lib/slot-cars-data.ts).
//   * The cutouts (app.site_cutouts: side profiles, made once by the local cut-out step and kept in Storage) stand in those
//     boxes: as long as the sample car, on the same ground line, centred on it; mirrored when the nose points the other way.
//   * Nothing matches (a section photo replaced in Site content, or no cutout yet): null, and the section shows its photo
//     as before (the sample stays).
// Pure (unit tested); the page reads the cutouts once when it is built.
export interface SiteCutout { vehicle_id: string; path: string; width: number; height: number; facing: 'left' | 'right'; alt?: string | null;
  /** REQ-144 (5270): the angle of the render the cutout was cut from (app.site_cutouts) */
  shot?: string | null }
export interface SceneCar { path: string; width: number; height: number; mirror: boolean; alt: string }
export interface SceneFrame { width: number; height: number; plate: string; boxes: SlotCarBox[] }
/** One section: the wide frame (48rem and up) and the tall frame, and for each position the cars it shows (in turn when
 *  more than one: the hero). */
export interface SlotScene { slot: string; /** every car with a cutout in one slow line across the middle spot (the owner band) */ parade?: boolean; /** -1: the nose points left (the cars drive off to the left), 1: right */ dir: -1 | 1; wide: SceneFrame; tall: SceneFrame; cars: SceneCar[][] }

/** REQ-144 (5270), the owner (Nov 28): "The cutout photos should be going on the angles of the sample photos on the home
 *  pages." The angle of the sample car in every section, the hero and the sample cards (features/car/studio.ts carShot and
 *  the section stand-ins of slot-cars-data.ts are all drawn as side profiles; only the facing differs, and a cutout facing
 *  the other way is mirrored). A real car stands in only with its render of this angle, never another angle. */
export const SAMPLE_SLOT_SHOT = 'left';

/** The most cars the hero shows in turn. */
export const HERO_MAX = 6;
const base = (p: string) => p.split('/').pop() ?? '';

/** The section photo is still the stand-in of this slot (site/<slot>-wide.svg and -tall.svg). */
export function isStandIn(slot: string, p: SlotPhoto | null): boolean {
  if (!p) return false;
  const b = slot.replace('.', '-');
  return base(p.wide.path) === `${b}-wide.svg` && base(p.tall.path) === `${b}-tall.svg`;
}

/** How far a cutout's proportions may be from the sample car's (the share of the sample's length by height). A car shot
 *  at another angle (more front-on, more from above) is a different shape in the frame, so it never stands in the sample's
 *  spot (the owner, Dec 4: the cutouts must be at the exact correct angles, site-wide). */
export const ANGLE_TOLERANCE = 0.22;
/** The cutouts whose length-to-height is within ANGLE_TOLERANCE of the sample car's, nearest first. When none is that
 *  close, the nearest few: the section still shows our own cars, the closest angle first. */
export function fitAngle(pool: readonly SiteCutout[], box: SlotCarBox, frame: { width: number; height: number }, keep = 3): SiteCutout[] {
  const want = (box.width * frame.width) / Math.max(1e-6, box.height * frame.height);
  const off = (c: SiteCutout) => Math.abs(c.width / c.height / want - 1);
  const ranked = [...pool].sort((a, b) => off(a) - off(b));
  const near = ranked.filter((c) => off(c) <= ANGLE_TOLERANCE);
  return near.length ? near : ranked.slice(0, keep);
}

/** The scene of one section, or null when the section keeps its photo. `rotate`: the one position shows every car in turn
 *  (the hero); otherwise each position shows one car, the sections starting at different cars. */
export function slotScene(slot: string, p: SlotPhoto | null, cutouts: readonly SiteCutout[], { rotate = false, offset = 0, parade = false }: { rotate?: boolean; offset?: number; parade?: boolean } = {}): SlotScene | null {
  const place = SLOT_CARS[slot];
  if (!place || !p || !isStandIn(slot, p)) return null;
  const usable = cutouts.filter((c) => c.path && c.width > 0 && c.height > 0);
  // Dec 12 (Abbas: "it should be a slow carousel of every car that has a cutout"): the parade takes every car, one each
  if (parade) {
    const seen = new Set<string>(); const all = usable.filter((c) => (seen.has(c.vehicle_id) ? false : (seen.add(c.vehicle_id), true)));
    if (!all.length) return null;
    const b = slot.replace('.', '-'); const mid = Math.floor(place.wide.length / 2);
    return { slot, parade: true, dir: place.facing === 'left' ? -1 : 1,
      cars: [all.map((c) => ({ path: c.path, width: c.width, height: c.height, mirror: c.facing !== place.facing, alt: c.alt ?? '' }))],
      wide: { width: p.wide.width, height: p.wide.height, plate: `/site-plates/${b}-wide-plate.svg`, boxes: [place.wide[mid]!] },
      tall: { width: p.tall.width, height: p.tall.height, plate: `/site-plates/${b}-tall-plate.svg`, boxes: [place.tall[mid] ?? place.wide[mid]!] } };
  }
  const pool = fitAngle(usable, place.wide[0]!, p.wide);
  if (!pool.length) return null;
  const b = slot.replace('.', '-');
  const car = (c: SiteCutout): SceneCar => ({ path: c.path, width: c.width, height: c.height, mirror: c.facing !== place.facing, alt: c.alt ?? '' });
  const n = place.wide.length;
  const k = [...slot].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % pool.length;
  // rotate: every position shows the cars in turn; `offset` starts the reel at another car (the 10th is offset 9), so two
  // sections never show the same car together, and each further position starts one car on
  const turn = (i: number) => { const s = (offset + i) % pool.length; return [...pool.slice(s), ...pool.slice(0, s)].slice(0, HERO_MAX).map(car); };
  const cars = rotate
    ? Array.from({ length: n }, (_, i) => turn(i))
    : Array.from({ length: n }, (_, i) => [car(pool[(k + i) % pool.length]!)]);
  return {
    slot, cars, dir: place.facing === 'left' ? -1 : 1,
    wide: { width: p.wide.width, height: p.wide.height, plate: `/site-plates/${b}-wide-plate.svg`, boxes: place.wide },
    tall: { width: p.tall.width, height: p.tall.height, plate: `/site-plates/${b}-tall-plate.svg`, boxes: place.tall }
  };
}

/** Where a car stands in its box, in percent of the frame: as long as the sample car, its wheels on the sample's ground
 *  line, centred on the sample car. */
export function carPlace(box: SlotCarBox): { left: number; width: number; bottom: number } {
  const r = (v: number) => Math.round(v * 100) / 100;
  return { left: r(box.left), width: r(box.width), bottom: r(100 - box.top - box.height) };
}

/** Seconds a car of the parade takes to cross one car length: slow, so a person can read each car (Dec 12). */
export const PARADE_STEP = 5;

/** REQ-1039: a section's scene for the phone app (the tall frame, as the site's phone layout): the plate, then each spot
 *  with where it stands (percent of the frame) and its cars. `url` turns a Storage path into an address. */
export function appScene(sc: SlotScene | null, url: (path: string) => string, mode: 'fade' | 'drive' = 'fade', step = 6, fade = 1): AppScene | null {
  if (!sc) return null;
  return { plate: sc.tall.plate, width: sc.tall.width, height: sc.tall.height, mode: sc.parade ? 'parade' : mode, dir: sc.dir, step: sc.parade ? PARADE_STEP : step, fade,
    spots: sc.cars.map((cars, i) => ({ ...carPlace(sc.tall.boxes[i] ?? sc.wide.boxes[i]!), cars: cars.map((c) => ({ url: url(c.path), width: c.width, height: c.height, mirror: c.mirror })) })) };
}
