// REQ-251, REQ-445 (migration 5811): a listing photo made again on our server, with no image service and no paid call.
//   * The light touch-up (enhance.ts values, applied by the same tone() pass as the local steps): exposure, contrast, colour,
//     sharpening; never a hue shift. On a studio view only the car is touched up, so the dealership stays the same image for
//     every car (REQ-001).
//   * A studio view or extra keeps its keyed car (the car alone, its plates already blurred, before any touch-up): staff move
//     and size the car on the room, or switch "Use original colours", and the photo is drawn again from it here.
//   * Any other photo the image model made keeps its plain file (before the touch-up): the switch draws it again from that.
// Pure: unit tested in recompose.test.ts.
import { enhanceValues, statsOf, type Enhance } from './enhance.ts';
import { tone } from '../../integrations/photos/local.ts';
import { composeStudio, type Composite } from './studio-composite.ts';
import type { Adjust, Rgba } from './subject-frame.ts';
import type { FBox } from './studio-gate.ts';

/** The touch-up of a keyed car (only its own pixels are measured; the clear part stays clear). */
export function touchUpCar(cut: Rgba): { img: Rgba; values: Enhance | null } {
  const values = enhanceValues(statsOf(cut, 200), { exterior: true });
  return values ? { img: tone(cut, values), values } : { img: cut, values: null };
}

/** The touch-up of a whole photo (an inside view, a photo the model made in one piece). */
export function touchUpWhole(img: Rgba): { img: Rgba; values: Enhance | null } {
  const values = enhanceValues(statsOf(img, 1), { exterior: false });
  return values ? { img: tone(img, values), values } : { img, values: null };
}

/** Staff's move, kept inside sane limits: half the frame either way, 0.5 to 1.5 times the size. */
export function cleanAdjust(a: Partial<Adjust> | null | undefined): Adjust | null {
  if (!a) return null;
  const n = (v: unknown, lo: number, hi: number, d: number) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  const out = { dx: n(a.dx, -0.5, 0.5, 0), dy: n(a.dy, -0.5, 0.5, 0), scale: n(a.scale, 0.5, 1.5, 1) };
  return out.dx === 0 && out.dy === 0 && out.scale === 1 ? null : out;
}

/** Plates as shares of the car's own box (kept with the keyed car), placed again where the car now stands. */
export function platesOnCar(plates: readonly FBox[], car: FBox): FBox[] {
  return plates.map((b) => ({ x: (b.x - car.x) / car.w, y: (b.y - car.y) / car.h, w: b.w / car.w, h: b.h / car.h }));
}
export function platesInFrame(rel: readonly FBox[], car: FBox): FBox[] {
  const r4 = (v: number) => +v.toFixed(4);
  return rel.map((b) => ({ x: r4(car.x + b.x * car.w), y: r4(car.y + b.y * car.h), w: r4(b.w * car.w), h: r4(b.h * car.h) }));
}

/** A studio view drawn again from its keyed car: moved (adjust) and touched up when `enhance` is on. */
export function recomposeStudio(cut: Rgba, shot: string, o: { adjust: Adjust | null; enhance: boolean; model?: string | null }): (Composite & { values: Enhance | null }) | null {
  const t = o.enhance ? touchUpCar(cut) : { img: cut, values: null };
  const c = composeStudio(t.img, shot, o.adjust, o.model ?? null);
  return c ? { ...c, values: t.values } : null;
}

/** A photo drawn again from its plain file: touched up when `enhance` is on. */
export function recomposePlain(img: Rgba, o: { enhance: boolean }): { img: Rgba; values: Enhance | null } {
  return o.enhance ? touchUpWhole(img) : { img, values: null };
}
