'use client';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPE } from 'react';
import { clampOffset, readOff, type Off } from '@/lib/layer-drag';

/** REQ-1178: makes a fixed layer draggable by a handle. Put `style` on the layer and `handle` on its header; a drag that
 *  starts on a button or link is not a drag. The place is kept in this browser under `key`. */
export function useLayerDrag(key: string) {
  const ref = useRef<HTMLElement>(null);
  const k = `cc-layer:${key}`;
  // client-only layers (a pop-up that opens after the page loaded): the saved place is read once, at the first render
  const [off, setOff] = useState<Off>(() => { try { return typeof window === 'undefined' ? { x: 0, y: 0 } : readOff(window.localStorage.getItem(k)); } catch { return { x: 0, y: 0 }; } });
  const start = useRef<{ px: number; py: number; o: Off } | null>(null);
  const fit = useCallback((o: Off): Off => {
    const el = ref.current;
    return el ? clampOffset(o, el.getBoundingClientRect(), window.innerWidth, window.innerHeight) : o;
  }, []);
  // the screen got smaller: bring the layer back inside it
  useEffect(() => {
    const f = () => setOff((o) => fit(o));
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, [fit]);
  const handle = {
    onPointerDown: (e: RPE<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
      start.current = { px: e.clientX, py: e.clientY, o: off };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: RPE<HTMLElement>) => {
      const s = start.current;
      if (s) setOff(fit({ x: s.o.x + e.clientX - s.px, y: s.o.y + e.clientY - s.py }));
    },
    onPointerUp: () => {
      if (!start.current) return;
      start.current = null;
      try { window.localStorage.setItem(k, JSON.stringify(off)); } catch { /* private mode */ }
    },
    onDoubleClick: (e: React.MouseEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
      setOff({ x: 0, y: 0 });
      try { window.localStorage.removeItem(k); } catch { /* private mode */ }
    },
    style: { cursor: 'grab', touchAction: 'none' } as CSSProperties,
    title: 'Drag to move, double click to put it back'
  };
  const style: CSSProperties = off.x || off.y ? { translate: `${off.x}px ${off.y}px` } : {};
  return { ref, style, handle };
}
