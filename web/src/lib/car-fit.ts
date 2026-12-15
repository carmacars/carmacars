// REQ-144 (owner Nov 28 22:15: "the cars should be the same size as the sample vehicle"): the transform that shows a real
// car's studio render with the car at the sample car's size and place, and facing the sample's way. Pure, unit tested
// (car-fit.test.ts). The sample car is the side profile of features/car/studio.ts (carShot 'side': the large SUV shape,
// scaled 0.8 into the 1800 x 1200 frame, centred, its wheels on the floor line at 80% of the height plus its 6 unit lift).
// Every frame here is 3:2 (the renders and the drawings), so a box in fractions of the render is a box in the card's photo.

export interface CarBox { x: number; y: number; w: number; h: number }
/** The sample car's box in its frame (fractions): its width, its centre and its baseline (where the wheels stand). */
export const SAMPLE_CAR = { w: 0.5824, cx: 0.5, base: 0.8072 } as const;
/** The scale is held within these, so a wrong box never blows a photo up. REQ-1154: never below 1: a render shrunk under 1 leaves
 *  the card's dark background showing round it (the A-Class card of Dec 14: a wide black border, the car small), so every
 *  card photo fills its frame edge to edge. */
export const FIT_MIN = 1, FIT_MAX = 1.6;

export interface CarFit { s: number; mirror: boolean; tx: number; ty: number; css: string }

/** The transform (CSS, about the image's centre) that puts the car of `box` at the sample car's width, centre and baseline,
 *  mirrored when its nose points the other way. null when there is nothing to change (no box and no mirror). */
export function carFit(box: CarBox | null | undefined, mirror = false): CarFit | null {
  const ok = !!box && [box.x, box.y, box.w, box.h].every((n) => Number.isFinite(n)) && box.w > 0.1 && box.h > 0.05 && box.x >= 0 && box.y >= 0
    && box.x + box.w <= 1.001 && box.y + box.h <= 1.001;
  if (!ok) return mirror ? { s: 1, mirror, tx: 0, ty: 0, css: 'scaleX(-1)' } : null;
  const b = box!;
  const s = Math.min(FIT_MAX, Math.max(FIT_MIN, SAMPLE_CAR.w / b.w));
  // mirrored, the car's centre is at 1 - its centre; its baseline does not change
  const cx = mirror ? 1 - (b.x + b.w / 2) : b.x + b.w / 2;
  // x' = 0.5 + s (x - 0.5) + tx about the centre: the car's centre to the sample's, its baseline to the sample's
  // REQ-1154: the shift is held so the scaled photo still covers the frame (no empty edge), the car as near the sample's place as that allows
  const room = (s - 1) / 2, hold = (n: number) => Math.min(room, Math.max(-room, n));
  const tx = hold(SAMPLE_CAR.cx - 0.5 - s * (cx - 0.5));
  const ty = hold(SAMPLE_CAR.base - 0.5 - s * (b.y + b.h - 0.5));
  const r = (n: number, d = 4) => +n.toFixed(d);
  const css = `translate(${r(tx * 100, 2)}%, ${r(ty * 100, 2)}%) scale(${mirror ? -r(s) : r(s)}, ${r(s)})`;
  return { s: r(s), mirror, tx: r(tx), ty: r(ty), css };
}

/** REQ-144 (5360): the fit of a public photo: its own box, else its matte's box; mirrored when the render faces the other way. */
export function carFitOf(p: { box?: CarBox | null; mirror?: boolean; cutout?: { kind?: string; box?: CarBox | null } | null }): CarFit | null {
  return carFit(p.box ?? (p.cutout?.kind === 'matte' ? p.cutout.box : null), !!p.mirror);
}
