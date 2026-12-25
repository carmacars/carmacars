// REQ-1178: one place for how a floating layer (the call panel with its notes, the guide card) moves. The layer stays
// inside the screen, remembers where the person put it, and goes home on a double click. Pure maths here; the hook is in
// components/useLayerDrag.ts.
export interface Off { x: number; y: number }
export interface Box { left: number; top: number; width: number; height: number }

/** The offset that keeps the box (measured WITH the offset it has now) inside the screen, 8px from every edge at most. */
export function clampOffset(off: Off, box: Box, vw: number, vh: number, edge = 8): Off {
  const homeLeft = box.left - off.x, homeTop = box.top - off.y;
  const x = Math.min(Math.max(off.x, edge - homeLeft), vw - edge - box.width - homeLeft);
  const y = Math.min(Math.max(off.y, edge - homeTop), vh - edge - box.height - homeTop);
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
}
export const readOff = (raw: string | null): Off => {
  try { const j = JSON.parse(raw ?? '') as Partial<Off>; return { x: Number(j.x) || 0, y: Number(j.y) || 0 }; } catch { return { x: 0, y: 0 }; }
};
/** The offset a layer is drawn with, from its computed `translate` ("none", "12px", "12px -30px"). */
export const readPx = (translate: string): Off => {
  const [x, y] = translate.split(' ').map((v) => parseFloat(v));
  return { x: x || 0, y: y || 0 };
};
