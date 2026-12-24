'use client';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPE } from 'react';
import { clampOffset, readOff, readPx, type Off } from '@/lib/layer-drag';

const HOME: Off = { x: 0, y: 0 };
const stored = (k: string): Off => { try { return typeof window === 'undefined' ? HOME : readOff(window.localStorage.getItem(k)); } catch { return HOME; } };

/** REQ-1178: makes a fixed layer draggable by a handle. Put `style` on the layer and `handle` on its header; a drag that
 *  starts on a button or link is not a drag. The place is kept in this browser under `key`.
 *  `beside`: a layer the page itself puts beside something (the guide card): a drag then lasts until `beside.id` changes and
 *  is not kept, and when the page moves the layer (`beside.at`) it stays inside the screen. */
export function useLayerDrag<T extends HTMLElement = HTMLElement>(key: string, beside?: { id: string; at: string }) {
  const ref = useRef<T>(null);
  const k = `cc-layer:${key}`;
  // client-only layers (a pop-up that opens after the page loaded): the saved place is read once, at the first render
  const kept = !beside;
  const id = beside?.id ?? '';
  const [saved, setSaved] = useState<{ id: string; off: Off }>(() => ({ id, off: kept ? stored(k) : HOME }));
  const off = saved.id === id ? saved.off : HOME;
  const setOff = useCallback((to: (o: Off) => Off) => setSaved((s) => ({ id, off: to(s.id === id ? s.off : HOME) })), [id]);
  const start = useRef<{ px: number; py: number; o: Off } | null>(null);
  // the box as it will be at the offset `o`: measured now, less the offset it is drawn with
  const fit = useCallback((o: Off): Off => {
    const el = ref.current;
    if (!el) return o;
    const r = el.getBoundingClientRect(), now = readPx(getComputedStyle(el).translate);
    return clampOffset(o, { left: r.left - now.x + o.x, top: r.top - now.y + o.y, width: r.width, height: r.height }, window.innerWidth, window.innerHeight);
  }, []);
  // the screen got smaller: bring the layer back inside it
  useEffect(() => {
    const f = () => setOff((o) => fit(o));
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, [fit, setOff]);
  // the page moved the layer (the element it stands beside scrolled): back inside the screen when it was dragged
  const at = beside?.at ?? '';
  useEffect(() => {
    const back = () => setOff((o) => (o.x || o.y ? fit(o) : o));
    const f = requestAnimationFrame(back);
    // the layer glides to its new place: measured again when it is there
    const el = ref.current;
    el?.addEventListener('transitionend', back);
    return () => { cancelAnimationFrame(f); el?.removeEventListener('transitionend', back); };
  }, [at, fit, setOff]);
  const handle = {
    onPointerDown: (e: RPE<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
      start.current = { px: e.clientX, py: e.clientY, o: off };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: RPE<HTMLElement>) => {
      const s = start.current;
      if (s) setOff(() => fit({ x: s.o.x + e.clientX - s.px, y: s.o.y + e.clientY - s.py }));
    },
    onPointerUp: () => {
      if (!start.current) return;
      start.current = null;
      if (!kept) return;
      try { window.localStorage.setItem(k, JSON.stringify(off)); } catch { /* private mode */ }
    },
    onDoubleClick: (e: React.MouseEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
      setOff(() => HOME);
      if (!kept) return;
      try { window.localStorage.removeItem(k); } catch { /* private mode */ }
    },
    style: { cursor: 'grab', touchAction: 'none' } as CSSProperties,
    title: 'Drag to move, double click to put it back'
  };
  const style: CSSProperties = off.x || off.y ? { translate: `${off.x}px ${off.y}px` } : {};
  return { ref, style, handle };
}
