'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { aheadCars, pullDistance, pullOn, stageOf, trayIndex, PULL } from './model';
import { pullListFor } from './lists';
import { BAND, carWidth, carX, nextCar, type PullCar } from './cars';
import { haptic, inApp } from '@/lib/native/bridge';
import './pull-refresh.css';

// r50: drag down from the top to refresh, where the browser gives none: the CarmaCars app (<html data-shell="app">, whose
// body turns the bounce off) and the site added to a home screen (display-mode standalone). REQ-845 (one gesture, many
// responses): on a touch phone every page takes the pull in a browser (REQ-1059, Dec 13), and on a list named in lists.ts,
// pulled further and held it shows a tray of that list's actions; a short pull on a list with a search opens the search.
// Branded (the owner Dec 7: "nicer and more appealing pull down to refresh"): a car cutout drives in with the pull, idles while
// the page loads, then drives off to the right; reduced motion, or no cutout yet, shows the red ring. The numbers and the
// stages are model.ts, shared with the app. The page's data is fetched again in place (router.refresh), never a full reload.
// REQ-1002 (the owner, Dec 12: "the entire page should go down, kind of like revealing like a hidden backdrop"): the page
// slides down and a red band with a road opens above it; the car drives on that road, never over the page; every pull
// shows the next car of the fleet (cars.ts, the same rules as the app).
// Touch only; one finger; vertical; from the very top; not while a dialog, a menu or a scrolled inner list has the touch.
const noop = () => () => undefined;
const touchy = () => 'ontouchstart' in window || navigator.maxTouchPoints > 0;
function shell(): boolean {
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return touchy() && (document.documentElement.dataset.shell === 'app' || !!standalone);
}
// the fleet's cutouts, read once a visit; the last car shown, so the next pull shows the next one
let fleet: PullCar[] | null = null;
let lastCar = -1;
const NO_ACTIONS: readonly never[] = [];

export function PullToRefresh() {
  const router = useRouter();
  const path = usePathname() ?? '/';
  const list = pullListFor(path);
  const inShell = useSyncExternalStore(noop, shell, () => false);
  const touch = useSyncExternalStore(noop, () => touchy(), () => false);
  const on = pullOn({ shell: inShell, touch }) && !path.startsWith('/kiosk');
  const reduce = useSyncExternalStore(noop, () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true || document.documentElement.dataset.motion === 'paused', () => true);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [tray, setTray] = useState(false);
  const [hover, setHover] = useState(-1);
  const [mover, setMover] = useState<PullCar | null>(null);
  const [pending, start] = useTransition();
  const from = useRef<{ x: number; y: number; vertical: boolean | null } | null>(null);
  const pullRef = useRef(0);
  const heldSince = useRef(0);
  const busyAt = useRef(0);
  const hoverRef = useRef(-1);
  const trayRef = useRef<HTMLUListElement>(null);
  const acts = list?.actions ?? NO_ACTIONS;

  useEffect(() => {
    if (!on) return;
    const d = document.documentElement;
    d.dataset.ptr = 'on';
    return () => { delete d.dataset.ptr; };
  }, [on]);

  // one cutout, read once the first time the pull is on, and kept warm. REQ-939 (Dec 23): only once the page has loaded, so it
  // never competes with what the page shows first (/list-your-car missed Google's 2.5 s by 23 ms); a pull before that has no car yet
  useEffect(() => {
    if (!on || reduce || mover) return;
    let dead = false;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const read = () => fetch('/api/pull-mover').then((r) => (r.ok ? r.json() : null)).then((j: { mover?: PullCar | null; movers?: PullCar[] } | null) => {
      if (dead) return;
      fleet = (j?.movers?.length ? j.movers : j?.mover ? [j.mover] : []).filter((c) => c && typeof c.url === 'string');
      lastCar = nextCar(fleet.length, -1);
      for (const i of aheadCars(fleet.length, lastCar, nextCar)) { const c = fleet?.[i]; if (c) { const img = new Image(); img.src = c.url; } }
      setMover(fleet[lastCar] ?? null);
    }).catch(() => undefined);
    const loaded = () => { wait = setTimeout(read, 1500); };
    if (document.readyState === 'complete') loaded(); else window.addEventListener('load', loaded, { once: true });
    return () => { dead = true; clearTimeout(wait); window.removeEventListener('load', loaded); };
  }, [on, reduce, mover]);

  useEffect(() => {
    if (!pending && busy) {
      // REQ-1343: a quick refresh still shows the car idling (it was gone in a third of a second)
      const t = setTimeout(() => { setLeaving(true); setBusy(false); }, Math.max(350, PULL.busyMs - (Date.now() - busyAt.current)));
      return () => clearTimeout(t);
    }
  }, [pending, busy]);
  useEffect(() => { if (leaving) { const t = setTimeout(() => setLeaving(false), PULL.leaveMs); return () => clearTimeout(t); } }, [leaving]);

  useEffect(() => {
    if (!on) return;
    const blocked = (t: EventTarget | null) => {
      const el = t instanceof Element ? t : null;
      if (!el) return true;
      if (el.closest('dialog[open], [role="dialog"], [aria-modal="true"], .menu-panel.is-open, input, textarea, select, [contenteditable="true"], [data-no-ptr]')) return true;
      for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 0) return true;
      return false;
    };
    const reset = () => { from.current = null; pullRef.current = 0; heldSince.current = 0; hoverRef.current = -1; setPull(0); setTray(false); setHover(-1); };
    const down = (e: TouchEvent) => {
      if (busy || e.touches.length !== 1 || window.scrollY > 0 || document.documentElement.style.overflow === 'hidden' || blocked(e.target)) { from.current = null; return; }
      from.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, vertical: null };
    };
    const move = (e: TouchEvent) => {
      const f = from.current;
      if (!f || e.touches.length !== 1) return;
      const dx = e.touches[0]!.clientX - f.x, dy = e.touches[0]!.clientY - f.y;
      if (f.vertical === null && Math.abs(dx) + Math.abs(dy) > 8) {
        f.vertical = Math.abs(dy) > Math.abs(dx) && dy > 0;
        // a new pull: the next car of the fleet
        if (f.vertical && fleet && fleet.length > 1) {
          lastCar = nextCar(fleet.length, lastCar); setMover(fleet[lastCar] ?? null);
          const fl = fleet; for (const i of aheadCars(fl.length, lastCar, nextCar)) { const c = fl[i]; if (c) { const img = new Image(); img.src = c.url; } }
        }
      }
      if (!f.vertical || window.scrollY > 0) { if (pullRef.current) reset(); return; }
      if (e.cancelable) e.preventDefault();
      pullRef.current = pullDistance(dy);
      setPull(pullRef.current);
      // held past the tray line: the tray of this list's actions, and the one under the finger
      if (acts.length > 0 && pullRef.current >= PULL.tray) {
        if (!heldSince.current) heldSince.current = Date.now();
        if (!tray && Date.now() - heldSince.current >= PULL.holdMs) { setTray(true); if (inApp()) haptic('success'); }
      } else if (pullRef.current < PULL.tray) { heldSince.current = 0; if (tray) setTray(false); }
      if (tray) {
        const i = trayIndex(e.touches[0]!.clientX, window.innerWidth, acts.length);
        if (i !== hoverRef.current) { hoverRef.current = i; setHover(i); if (inApp()) haptic('light'); }
      }
    };
    const up = () => {
      const p = pullRef.current;
      const held = heldSince.current > 0 && Date.now() - heldSince.current >= PULL.holdMs;
      const stage = stageOf(p, { hasSearch: !!list?.search, hasTray: acts.length > 0, held });
      const pick = hoverRef.current;
      reset();
      if (stage === 'tray') {
        const a = acts[pick]; if (a) router.push(a.to);
      } else if (stage === 'refresh') {
        busyAt.current = Date.now(); setBusy(true);
        // r50: the app's own haptic tap (the native bridge); a browser's vibration elsewhere
        if (inApp()) haptic('light'); else try { navigator.vibrate?.(8); } catch { /* not every phone */ }
        start(() => router.refresh());
      } else if (stage === 'search') {
        const box = document.querySelector<HTMLInputElement>('input[type="search"], input[name="q"], [data-ptr-search]');
        if (box) { box.scrollIntoView({ block: 'center' }); box.focus(); }
      }
    };
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', up, { passive: true });
    window.addEventListener('touchcancel', up, { passive: true });
    return () => {
      window.removeEventListener('touchstart', down); window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', up); window.removeEventListener('touchcancel', up);
    };
  }, [on, busy, router, list, acts, tray]);

  const drive = !reduce && !!mover;
  // how far the page is down: the pull itself, then the band's resting height while it reloads and the car leaves
  const open = reduce ? 0 : pull > 0 ? pull : busy || leaving ? (drive ? BAND.busy : PULL.rest) : 0;
  useEffect(() => {
    if (!on) return;
    const d = document.documentElement;
    if (open > 0) { d.style.setProperty('--ptr-y', `${open}px`); d.dataset.ptrPull = pull > 0 ? 'drag' : 'rest'; return; }
    d.style.setProperty('--ptr-y', '0px');
    if (!d.dataset.ptrPull) return;
    d.dataset.ptrPull = 'back';
    const t = setTimeout(() => { delete d.dataset.ptrPull; }, 260);
    return () => clearTimeout(t);
  }, [on, open, pull]);

  if (!on) return null;
  const shown = busy ? PULL.rest : pull;
  const ready = pull >= PULL.trigger;
  const vw = typeof window === 'undefined' ? 375 : window.innerWidth;
  const cw = mover ? carWidth(mover) : 0;
  const x = leaving ? vw + 8 : busy ? Math.round((vw - cw) / 2) : carX(vw, cw, pull, PULL.trigger);
  return (
    <>
      <div className={`ptr-stage${open > 0 ? ' is-open' : ''}${busy ? ' is-busy' : ''}`} aria-hidden="true" data-testid="ptr-stage">
        {pull > 0 && !busy && !tray ? <span className="ptr-stage__hint">{ready ? 'Release to refresh' : 'Pull to refresh'}</span> : null}
        <span className="ptr-stage__road" />
        {drive && mover ? (
          <span className={`ptr-stage__car${leaving ? ' is-leaving' : ''}${pull > 0 ? ' is-drag' : ''}`} data-testid="ptr-car" style={{ width: cw, height: BAND.car, transform: `translateX(${x}px)` }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- preloaded cutouts, moved by transform only */}
            <img src={mover.url} alt="" width={cw} height={BAND.car} style={mover.facing === 'left' ? { transform: 'scaleX(-1)' } : undefined} />
          </span>
        ) : null}
      </div>
      {!drive ? (
        <div className={`ptr${shown > 0 ? ' is-shown' : ''}${busy ? ' is-busy' : ''}${ready ? ' is-ready' : ''}${reduce ? '' : ' is-band'}`} data-testid="ptr" aria-hidden={!busy}
          style={{ transform: `translate(-50%, ${reduce ? Math.round(shown - PULL.size) : Math.round((open - PULL.size) / 2)}px)` }}>
          <span className="ptr__dot" style={{ transform: busy ? undefined : `rotate(${Math.round(Math.min(1, pull / PULL.trigger) * 270)}deg)` }} aria-hidden="true" />
        </div>
      ) : null}
      <span className="vh" role="status">{busy ? 'Refreshing' : ''}</span>
      {tray && acts.length > 0 && (
        <ul ref={trayRef} className="ptr-tray" data-testid="ptr-tray" aria-label="Quick actions">
          {acts.map((a, i) => <li key={a.key} className={hover === i ? 'is-hover' : undefined}><span aria-hidden="true">{a.glyph}</span>{a.label}</li>)}
        </ul>
      )}
    </>
  );
}
