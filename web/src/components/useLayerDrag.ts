'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as RPE } from 'react';
import { clampOffset, freeCorner, readOff, type Off } from '@/lib/layer-drag';

/** REQ-1178: makes a fixed layer draggable by a handle. Put `style` on the layer and `handle` on its header; a drag that
 *  starts on a button or link is not a drag. The place is kept in this browser under `key` (null: not kept). The layer is
 *  brought back inside the screen, clear of the call controls, when it opens, grows, or `refit` changes. */
export function useLayerDrag<T extends HTMLElement = HTMLElement>(key: string | null, refit = '') {
  const el = useRef<T | null>(null);
  const k = `cc-layer:${key}`;
  // client-only layers (a pop-up that opens after the page loaded): the saved place is read once, at the first render
  const [off, setOff] = useState<Off>(() => { try { return typeof window === 'undefined' || !key ? { x: 0, y: 0 } : readOff(window.localStorage.getItem(k)); } catch { return { x: 0, y: 0 }; } });
  const start = useRef<{ px: number; py: number; o: Off } | null>(null);
  // the offset on the screen now (several moves can arrive before the next paint)
  const painted = useRef(off);
  useLayoutEffect(() => { painted.current = off; }, [off]);
  const fit = useCallback((o: Off): Off => {
    if (!el.current || (!o.x && !o.y)) return o;
    const b = el.current.getBoundingClientRect(), p = painted.current;
    const call = document.querySelector('.vc, .vc-bar')?.getBoundingClientRect() ?? null;
    const n = clampOffset(o, { left: b.left - p.x + o.x, top: b.top - p.y + o.y, width: b.width, height: b.height }, window.innerWidth, window.innerHeight, 8, freeCorner(window.innerWidth, call));
    return n.x === o.x && n.y === o.y ? o : n;
  }, []);
  // the observer also runs once when the layer opens: a place saved on a larger screen comes back inside this one
  const ref = useCallback((n: T | null) => {
    el.current = n;
    if (!n || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setOff((o) => fit(o)));
    ro.observe(n);
    return () => { ro.disconnect(); el.current = null; };
  }, [fit]);
  useEffect(() => { const t = setTimeout(() => setOff((o) => fit(o)), 250); return () => clearTimeout(t); }, [refit, fit]);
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
      if (key) try { window.localStorage.setItem(k, JSON.stringify(off)); } catch { /* private mode */ }
    },
    onDoubleClick: (e: React.MouseEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
      setOff({ x: 0, y: 0 });
      if (key) try { window.localStorage.removeItem(k); } catch { /* private mode */ }
    },
    style: { cursor: 'grab', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' } as CSSProperties,
    title: 'Drag to move, double click to put it back'
  };
  const style: CSSProperties = off.x || off.y ? { translate: `${off.x}px ${off.y}px` } : {};
  return { ref, style, handle };
}
