import { clampBox, type NBox } from './plate-cover.ts';

// The licence plate on every new listing photo is checked by itself (migration 2530). REQ-1393: the plates are found by our own
// server (infra/vps/web/rembg/plates.py, reached by server/plates.ts), not by a vision model. Here, without any I/O, what it
// found becomes one of three decisions: cover the plates, mark the photo "No plate visible", or leave it for a person. A wrong
// cover is undone with one click; a plate left readable is worse.

/** One plate as the finder answers it: fractions of the upright photo, its score 0 to 1, sure false when a person must look. */
export interface FoundPlate extends NBox { score: number; sure: boolean }
export interface Decided { decision: 'cover' | 'not_visible' | 'unsure'; confidence: number | null; boxes: NBox[] }
/** The room left around a plate's box on each side, as a share of its size: its frame and a slight miss are covered too. */
export const FOUND_PAD = 0.1;

export function decidePlate(found: readonly FoundPlate[], coverMin = 25): Decided {
  const confidence = found.length ? Math.round(Math.max(...found.map((b) => b.score)) * 100) : null;
  const pad = ({ x, y, w, h }: NBox): NBox => {
    const x0 = Math.max(0, x - w * FOUND_PAD), y0 = Math.max(0, y - h * FOUND_PAD);
    return { x: x0, y: y0, w: Math.min(1, x + w * (1 + FOUND_PAD)) - x0, h: Math.min(1, y + h * (1 + FOUND_PAD)) - y0 };
  };
  const cover = found.filter((b) => b.sure && b.score * 100 >= coverMin);
  if (cover.length) return { decision: 'cover', confidence, boxes: cover.map(pad) };
  return { decision: found.length ? 'unsure' : 'not_visible', confidence, boxes: found.map(pad) };
}

/** Boxes as the database keeps them (four decimals, inside the photo). */
export const boxesForSave = (boxes: NBox[]) => boxes.map((b) => { const c = clampBox(b); return { x: +c.x.toFixed(4), y: +c.y.toFixed(4), w: +c.w.toFixed(4), h: +c.h.toFixed(4) }; });
