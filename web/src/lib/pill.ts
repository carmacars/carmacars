'use client';
// The notification pill (REQ-842, source: the owner's reel link, Dec 7): ONE Dynamic Island style pill at the top of the
// screen replaces every stacked toast. A new message morphs the same pill (width and height spring to the new size); it
// never piles up. Success, error (with an action such as Retry), loading that turns into done, a progress bar, a link.
// No library: the spring is the CSS linear() easing, built here from a damped spring and run with the Web Animations API.
// Touch: swipe up to dismiss, tap to pin, hover or focus pauses the timer. Reduced motion: a fade only.
// Sounds: the pill sends a "cc:pill" window event with the tone, so the portal sounds (REQ-724) can listen without this file knowing them.
export type PillTone = 'ok' | 'error' | 'info' | 'loading';
export type PillOpts = {
  message: string;
  detail?: string;
  tone?: PillTone;
  ms?: number; // visible time; 0 keeps it until closed
  action?: { label: string; run: () => void };
  href?: string | null;
  progress?: number | null; // 0 to 100: a bar and rolling digits
};
export type PillHandle = { update: (o: Partial<PillOpts>) => void; close: () => void };

/** A damped spring settling from 0 to 1, as a CSS linear() easing string. Pure: the same string every time. */
export function springEasing(stiffness = 170, damping = 15, points = 24): string {
  const w = Math.sqrt(stiffness), z = damping / (2 * w), wd = w * Math.sqrt(Math.max(1 - z * z, 0.0001));
  const at = (t: number) => 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  const T = 4 / (z * w); // time to settle
  const out: string[] = [];
  for (let i = 0; i <= points; i++) out.push((i === points ? 1 : Math.round(at((i / points) * T) * 1000) / 1000).toString());
  return `linear(${out.join(', ')})`;
}

/** The visible time: errors and anything with an action stay longer; 0 never closes. */
export function pillMs(o: Pick<PillOpts, 'ms' | 'tone' | 'action'>): number {
  if (o.ms !== undefined) return o.ms;
  if (o.tone === 'loading') return 0;
  return o.action ? 8000 : o.tone === 'error' ? 6000 : 4200;
}

/** A pausable timer: pause keeps the time left, resume runs it again. */
export function pauseTimer(ms: number, fire: () => void) {
  let left = ms, started = 0, id: ReturnType<typeof setTimeout> | null = null;
  const run = () => { if (left <= 0 || id) return; started = Date.now(); id = setTimeout(() => { id = null; fire(); }, left); };
  const stop = () => { if (id) { clearTimeout(id); id = null; left -= Date.now() - started; } };
  return { start: run, pause: stop, resume: run, reset: (m: number) => { stop(); left = m; }, left: () => left };
}

const SPRING = springEasing();
let node: HTMLDivElement | null = null;
let live: { opts: PillOpts; timer: ReturnType<typeof pauseTimer>; pinned: boolean; id: number } | null = null;
let seq = 0;

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag: string, cls: string, text?: string) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };

function paint(root: HTMLDivElement, o: PillOpts) {
  const tone = o.tone ?? 'ok';
  root.dataset.tone = tone;
  root.replaceChildren();
  const icon = el('span', 'pill__icon'); icon.setAttribute('aria-hidden', 'true');
  const text = el('span', 'pill__text');
  text.append(el('span', 'pill__msg', o.message));
  if (o.detail) text.append(el('span', 'pill__detail', o.detail));
  root.append(icon, text);
  if (typeof o.progress === 'number') {
    const p = Math.max(0, Math.min(100, Math.round(o.progress)));
    const num = el('span', 'pill__num', `${p}%`);
    const bar = el('span', 'pill__bar'); const fill = el('span', 'pill__fill'); fill.style.width = `${p}%`; bar.append(fill);
    root.append(num); root.append(bar);
  }
  if (o.action) {
    const b = el('button', 'pill__act', o.action.label) as HTMLButtonElement; b.type = 'button';
    b.onclick = (e) => { e.stopPropagation(); const run = o.action!.run; close(); run(); };
    root.append(b);
  }
  if (o.href) {
    const a = el('a', 'pill__act', 'Open') as HTMLAnchorElement; a.href = o.href;
    a.onclick = () => close();
    root.append(a);
  }
  const x = el('button', 'pill__x', '×') as HTMLButtonElement; x.type = 'button'; x.setAttribute('aria-label', 'Dismiss'); x.onclick = (e) => { e.stopPropagation(); close(); };
  root.append(x);
}

function ensure(): HTMLDivElement {
  if (node && node.isConnected) return node;
  const p = document.createElement('div');
  p.className = 'pill'; p.setAttribute('role', 'status'); p.setAttribute('aria-live', 'polite'); p.setAttribute('data-testid', 'pill');
  let y0 = 0, dy = 0, drag = false;
  p.addEventListener('pointerenter', () => live?.timer.pause());
  p.addEventListener('pointerleave', () => { if (live && !live.pinned) live.timer.resume(); });
  p.addEventListener('focusin', () => live?.timer.pause());
  p.addEventListener('focusout', () => { if (live && !live.pinned) live.timer.resume(); });
  p.addEventListener('pointerdown', (e) => { y0 = e.clientY; dy = 0; drag = true; try { p.setPointerCapture(e.pointerId); } catch { /* not capturable */ } });
  p.addEventListener('pointermove', (e) => { if (!drag) return; dy = Math.min(0, e.clientY - y0); p.style.transform = `translateY(${dy}px)`; p.style.opacity = String(1 + dy / 120); });
  const end = () => {
    if (!drag) return; drag = false;
    if (dy < -28) { close(); return; }
    p.style.transform = ''; p.style.opacity = '';
    if (Math.abs(dy) < 6 && live) { live.pinned = !live.pinned; p.classList.toggle('is-pinned', live.pinned); if (live.pinned) live.timer.pause(); else live.timer.resume(); }
  };
  p.addEventListener('pointerup', (e) => { if ((e.target as HTMLElement).closest('button, a')) { drag = false; p.style.transform = ''; return; } end(); });
  p.addEventListener('pointercancel', () => { drag = false; p.style.transform = ''; p.style.opacity = ''; });
  document.body.appendChild(p);
  node = p;
  return p;
}

function close() {
  const p = node; if (!p) return;
  live?.timer.pause(); live = null;
  p.classList.add('is-out');
  const gone = p; setTimeout(() => { if (!live && gone === node) { gone.remove(); node = null; } }, 240);
}

function morph(p: HTMLDivElement, o: PillOpts, fresh: boolean) {
  const from = fresh ? null : p.getBoundingClientRect();
  p.style.width = ''; p.style.height = '';
  paint(p, o);
  p.classList.remove('is-out');
  if (reduced() || typeof p.animate !== 'function') return;
  const to = p.getBoundingClientRect();
  const ease = typeof CSS !== 'undefined' && CSS.supports?.('animation-timing-function', SPRING) ? SPRING : 'cubic-bezier(0.2, 0.7, 0.1, 1)';
  if (!from) { p.animate([{ transform: 'translateY(-140%) scale(0.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: ease }); return; }
  p.animate([{ width: `${from.width}px`, height: `${from.height}px` }, { width: `${to.width}px`, height: `${to.height}px` }], { duration: 300, easing: ease });
}

export function showPill(o: PillOpts): PillHandle {
  if (typeof document === 'undefined' || !o.message) return { update() {}, close() {} };
  const p = ensure();
  const fresh = !live;
  const id = ++seq;
  live?.timer.pause();
  const timer = pauseTimer(pillMs(o), () => { if (live?.id === id) close(); });
  live = { opts: o, timer, pinned: false, id };
  p.classList.remove('is-pinned');
  morph(p, o, fresh || p.classList.contains('is-out'));
  timer.start();
  try { window.dispatchEvent(new CustomEvent('cc:pill', { detail: { tone: o.tone ?? 'ok' } })); } catch { /* sounds are optional */ }
  return {
    update: (n) => {
      if (live?.id !== id) return;
      live.opts = { ...live.opts, ...n }; morph(p, live.opts, false);
      if (n.ms !== undefined || n.tone || n.action) { timer.reset(pillMs(live.opts)); if (!live.pinned) timer.start(); }
    },
    close: () => { if (live?.id === id) close(); },
  };
}

/** The pill's short calls: pill.ok("Saved"), pill.error("Payment failed", { action }), pill.promise(p, words). */
export const pill = {
  ok: (message: string, o: Partial<PillOpts> = {}) => showPill({ ...o, message, tone: 'ok' }),
  error: (message: string, o: Partial<PillOpts> = {}) => showPill({ ...o, message, tone: 'error' }),
  info: (message: string, o: Partial<PillOpts> = {}) => showPill({ ...o, message, tone: 'info' }),
  loading: (message: string, o: Partial<PillOpts> = {}) => showPill({ ...o, message, tone: 'loading' }),
  /** loading, then done or failed in the same pill. */
  promise<T>(p: Promise<T>, w: { loading: string; success: string | ((v: T) => string); error: string | ((e: unknown) => string); retry?: () => void }): Promise<T> {
    const h = showPill({ message: w.loading, tone: 'loading' });
    return p.then((v) => { h.update({ message: typeof w.success === 'function' ? w.success(v) : w.success, tone: 'ok', ms: 4200 }); return v; }, (e) => {
      h.update({ message: typeof w.error === 'function' ? w.error(e) : w.error, tone: 'error', ms: 6000, action: w.retry ? { label: 'Retry', run: w.retry } : undefined }); throw e;
    });
  },
  close,
};
