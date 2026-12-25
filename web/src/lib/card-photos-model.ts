import { wrapIndex } from './carousel-loop.ts';
// The car card's photo and drive-off rules (release 50, 5030; src/lib/card-photos.ts). Pure, unit tested.

/** How long the mouse rests on a card before its photo list is read (a pass across the page reads nothing). */
export const INTENT_MS = 60;
/** a mouse left still on a card's photo: the next photo comes by itself after this long (REQ-420) */
export const AUTO_MS = 1200;
/** The drive-off (car-card.css car-drive-*; the app's CarCard.tsx): only the car cut-out moves. REQ-1032 (Abbas, Dec 7: "the animation needs to be
 *  quick ... less than a second"): one constant for the website and the app, set on the card as --drive-ms. */
export const DRIVE_MS = 450;
/** The car page opens when the drive-off's animation ends (card-photos.ts, animationend); this is the fallback when the event
 *  never comes. Dec 11: it opened at 540 ms and the owner saw the page jump before the car had driven out; now all of DRIVE_MS
 *  plays first, with the car page fetched ahead meanwhile. */
export const DRIVE_NAV_MS = DRIVE_MS + 80;
/** A click on a car whose drive-off pictures are still decoding waits this long for them before the page simply opens. */
export const READY_WAIT_MS = 450;
/** REQ-144: after the drive-off, the link has this long to open the car page before the page goes there itself. */
export const OPEN_FALLBACK_MS = 1500;
/** Still on the page this long after a drive-off (the navigation was refused or slow): the car comes back. */
export const DRIVE_RESET_MS = 1600;

/** The photo a pointer at x (from the photo's left edge) picks: the photo is cut into n equal segments. */
export function segmentAt(x: number, width: number, n: number): number {
  if (!(width > 0) || n <= 1 || !Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(n - 1, Math.floor((x / width) * n)));
}

/** The photo a swiped track rests on (one photo a snap). */
export function snapIndex(scrollLeft: number, width: number, n: number): number {
  if (!(width > 0) || n <= 1) return 0;
  return Math.max(0, Math.min(n - 1, Math.round(scrollLeft / width)));
}

/** The next photo for an arrow key, round the ends (REQ-979: after the last comes the first). */
export function stepIndex(at: number, key: string, n: number): number | null {
  if (n <= 1) return null;
  if (key === 'ArrowRight') return wrapIndex(at + 1, n);
  if (key === 'ArrowLeft') return wrapIndex(at - 1, n);
  return null;
}

export interface Box { x: number; y: number; w: number; h: number }
/** The car's box from the card's data-box ("x,y,w,h", fractions); null when it is not one. */
export function parseBox(s: string | null | undefined): Box | null {
  const v = (s ?? '').split(',').map(Number);
  if (v.length !== 4 || v.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) return null;
  const [x, y, w, h] = v as [number, number, number, number];
  return w > 0.1 && h > 0.05 ? { x, y, w, h } : null;
}

/** Where the body pivots as it squats: its rear wheel on the floor (the nose leads, so the rear is the far side). */
export function rearPivot(b: Box, facing: 'left' | 'right'): { x: string; y: string } {
  const x = facing === 'left' ? b.x + b.w * 0.8 : b.x + b.w * 0.2;
  return { x: `${(x * 100).toFixed(1)}%`, y: `${((b.y + b.h) * 100).toFixed(1)}%` };
}

/** Whether a click opens the car with the drive-off: the main button with no modifier (a new tab opens at once). */
export function plainClick(e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

/** The photos after the cover for a card of n photos (the gallery's order, the cover and any placeholder left out). */
export function slidePhotos<T extends { path: string; sample?: boolean; placeholder?: boolean }>(list: T[], cover: string | null, n: number): T[] {
  return list.filter((p) => p && typeof p.path === 'string' && !p.sample && !p.placeholder && p.path !== cover).slice(0, Math.max(0, n - 1));
}
