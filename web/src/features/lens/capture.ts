'use client';
// Lens (REQ-1096, REQ-1097): the recorder. Loaded after the page like the beacon (SiteAssist), only with analytics consent
// and only on public pages (model.ts lensSkip). It keeps where people click (and the kind of element, never its text),
// rage clicks (three clicks within a second and 40 pixels) and dead clicks (a click on something that looks clickable and
// nothing answers within 0.7 seconds), how far down the page they read, and a replay track of cursor and scroll. A masked
// copy of the page (snapshot.ts) goes only for a session the server picked (Program settings: sample), for a page where
// something went wrong, for a page no copy exists of yet, and while a staff member is watching that visitor live (poll
// every 8 seconds while the tab is shown; a frame every 2 seconds only while watched). Nothing a person types is read.
import { analyticsOn, sessionId, visitorId } from '@/features/live/beacon';
import { createHeartbeat } from '@/features/live/heartbeat';
import { createRage, lensSkip, signedInCookie, MAX_Z_CHARS, type LensBatch, type LensClick, type LensPos } from './model';
import { packHtml, snapshotHtml } from './snapshot';
import { storedPath } from '@/lib/track/shared';

// WHOLE_MS: a second person who starts to watch gets a picture of a page that does not change (the first watch had it already)
const POLL_MS = 8000, LIVE_MS = 2000, WHOLE_MS = 8000, FLUSH_MS = 6000, SETTLE_MS = 2000, DEAD_MS = 700;
const INTERACTIVE = 'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[tabindex]';
interface Reply { on?: boolean; rec?: boolean; want?: boolean; watch?: boolean }
interface View { pv: string; path: string; t0: number; clicks: LensClick[]; track: number[][]; depth: number; act: number; seen: number; flagged: boolean; snapped: boolean; wantSnap: boolean; noCopy: boolean }

let started = false;
/** the page before this one was opened by a private link (its address holds a token) */
let wasPrivate = false;
let cur: View | null = null;
let on = true;
let rec = false;
let watched = false;
let flushT: ReturnType<typeof setTimeout> | undefined;
let liveT: ReturnType<typeof setInterval> | undefined;
let lastHash = '', lastWhole = 0;
let lastMove = 0, lastScroll = 0;
let pos = { cx: 0, cy: 0 };
let responded = 0;
const rage = createRage();
const hb = createHeartbeat({ visible: () => document.visibilityState === 'visible', beat: () => void send({ poll: true }), intervalMs: () => POLL_MS });

const docH = () => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
const docW = () => Math.max(document.documentElement.clientWidth, 1);
const depthNow = () => Math.min(100, Math.round(((scrollY + innerHeight) / Math.max(docH(), 1)) * 100));

function selOf(el: Element): string {
  const id = el.getAttribute('data-testid');
  const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter((c) => c && !/^(is-|fx-|js-)/.test(c)).slice(0, 2).join('.') : '';
  return (el.tagName.toLowerCase() + (id ? `[${id}]` : '') + (cls ? '.' + cls : '')).slice(0, 80);
}
const looksClickable = (el: Element) => Boolean(el.closest(INTERACTIVE)) || getComputedStyle(el).cursor === 'pointer';

function batch(extra: Partial<LensBatch> = {}): LensBatch | null {
  if (!cur) return null;
  const dh = docH();
  return { sid: sessionId(), vid: visitorId(), pv: cur.pv, path: cur.path, dev: 'desktop', vw: innerWidth, vh: innerHeight, dh, depth: cur.depth, act: cur.act, clicks: [], ...extra };
}

async function send(o: { final?: boolean; poll?: boolean; start?: boolean; snap?: boolean; live?: boolean } = {}) {
  if (!on || !analyticsOn()) return;
  const v = cur;
  if (!v && !o.poll) return;
  // a private page never even asks: its address can hold a link token
  if (!v && lensSkip(location.pathname)) return;
  if (o.live && v?.noCopy) return;
  const b = batch(o.poll ? { poll: true, pv: v?.pv ?? sessionId(), path: v?.path ?? location.pathname } : { start: o.start, fin: o.final });
  if (!b) return;
  if (!o.poll && !o.start) {
    b.clicks = v!.clicks.splice(0, 40);
    if (rec || v!.flagged || watched) b.track = v!.track.slice(-400);
  }
  if ((o.snap || o.live) && !v!.noCopy && !signedInCookie(document.cookie)) {
    const html = snapshotHtml();
    if (html) {
      const h = `${html.length}:${html.slice(-200)}`;
      if (!o.live || h !== lastHash || Date.now() - lastWhole >= WHOLE_MS) { lastHash = h; lastWhole = Date.now(); const z = await packHtml(html, MAX_Z_CHARS); if (z) b.z = z; }
    }
    if (o.snap) v!.snapped = true;
  }
  if (o.live) { b.live = true; b.pos = { sx: Math.round(scrollX), sy: Math.round(scrollY), cx: pos.cx, cy: pos.cy, vw: innerWidth, vh: innerHeight, dh: docH(), path: v!.path } satisfies LensPos; }
  const body = JSON.stringify(b);
  try {
    if (o.final) {
      if (!navigator.sendBeacon?.('/api/lens', new Blob([body], { type: 'application/json' }))) void fetch('/api/lens', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body, credentials: 'same-origin' }).catch(() => undefined);
      return;
    }
    const r = await fetch('/api/lens', { method: 'POST', headers: { 'content-type': 'application/json' }, body, credentials: 'same-origin' });
    if (r.status !== 200) return;
    heard((await r.json()) as Reply, v);
  } catch { /* the next send carries on */ }
}

function heard(j: Reply, v: View | null) {
  if (j.on === false) { on = false; hb.stop(); stopLive(); return; }
  if (typeof j.rec === 'boolean') rec = j.rec;
  if (v && j.want) v.wantSnap = true;
  if (j.watch && !watched) startLive();
  else if (!j.watch && watched) stopLive();
  if (v && v === cur && !v.snapped && (rec || v.wantSnap) && Date.now() - v.t0 >= SETTLE_MS) void send({ snap: true });
}

function startLive() {
  watched = true;
  // REQ-1245: the server drops the stored frame when a watch starts, so the first live frame always carries the page, even when the
  // page has not changed since the last copy (an unchanged page was skipped by hash, and staff waited on "Connecting" for ever)
  lastHash = '';
  void send({ live: true });
  liveT = setInterval(() => { if (document.visibilityState === 'visible') void send({ live: true }); }, LIVE_MS);
}
function stopLive() { watched = false; if (liveT) { clearInterval(liveT); liveT = undefined; } }

function begin(viaBack = false) {
  const path = location.pathname;
  if (cur && cur.path === path) return;
  if (cur) endView(false);
  if (lensSkip(path)) { cur = null; wasPrivate = storedPath(path) !== path; return; }
  // Back changes the address before the page is drawn again: the private page may still be on screen, so this view takes no copy
  const noCopy = viaBack && wasPrivate;
  wasPrivate = false;
  cur = { pv: crypto.randomUUID(), path, t0: Date.now(), clicks: [], track: [], depth: depthNow(), act: 0, seen: Date.now(), flagged: false, snapped: false, wantSnap: false, noCopy };
  lastHash = '';
  void send({ start: true });
  setTimeout(() => { const v = cur; if (v && !v.snapped && (rec || v.wantSnap)) void send({ snap: true }); }, SETTLE_MS + 400);
}
function endView(closing: boolean) {
  const v = cur;
  if (!v) return;
  if (document.visibilityState === 'visible') v.act += Date.now() - v.seen;
  v.depth = Math.max(v.depth, depthNow());
  if (flushT) { clearTimeout(flushT); flushT = undefined; }
  void send({ final: true });
  if (!closing) cur = null;
}
function later() { if (!flushT) flushT = setTimeout(() => { flushT = undefined; void send(); }, FLUSH_MS); }

function onClick(e: MouseEvent) {
  const v = cur, t = e.target as Element | null;
  if (!v || !t || !t.closest) return;
  const t0 = Date.now() - v.t0;
  const x = Math.round((e.pageX / docW()) * 1000), y = Math.round(e.pageY);
  const sel = selOf(t);
  v.track.push([t0, 2, Math.round(e.clientX), Math.round(e.clientY)]);
  v.clicks.push({ k: 'c', x, y, sel, t: t0 });
  if (rage.hit(e.pageX, e.pageY, Date.now())) {
    const last = v.clicks[v.clicks.length - 1]!;
    if (last.k === 'c' && v.clicks.filter((c) => c.k === 'r').length < 6) { last.k = 'r'; v.flagged = true; if (!v.snapped) void send({ snap: true }); }
  }
  const a = t.closest('a[href]');
  const plainLink = a && !/^#?$|^javascript:/i.test(a.getAttribute('href') ?? '');
  if (!plainLink && !t.closest('input,select,textarea,label,summary') && looksClickable(t)) {
    const mark = responded, path = location.pathname, before = Date.now();
    setTimeout(() => {
      if (!cur || cur !== v || responded !== mark || location.pathname !== path || String(getSelection() ?? '')) return;
      if (document.visibilityState !== 'visible' || Date.now() - before < DEAD_MS - 50) return;
      v.clicks.push({ k: 'd', x, y, sel, t: t0 });
      v.flagged = true;
      if (!v.snapped) void send({ snap: true });
      later();
    }, DEAD_MS);
  }
  later();
}

export function startLens() {
  if (started) return;
  started = true;
  const go = (viaBack = false) => {
    if (!analyticsOn()) return;
    begin(viaBack);
    hb.start();
  };
  // anything the page does in answer to a click counts as an answer (a dead click is a click that gets none)
  new MutationObserver(() => { responded++; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  addEventListener('focusin', () => { responded++; }, true);
  document.addEventListener('click', onClick, true);
  addEventListener('pointermove', (e) => {
    pos = { cx: Math.round(e.clientX), cy: Math.round(e.clientY) };
    const now = Date.now();
    if (!cur || now - lastMove < 250) return;
    lastMove = now;
    cur.track.push([now - cur.t0, 0, pos.cx, pos.cy]);
    if (cur.track.length > 600) cur.track.splice(0, 200);
  }, { passive: true });
  addEventListener('scroll', () => {
    responded++;
    hb.activity();
    const now = Date.now();
    if (!cur || now - lastScroll < 150) return;
    lastScroll = now;
    cur.depth = Math.max(cur.depth, depthNow());
    cur.track.push([now - cur.t0, 1, Math.round(scrollY), 0]);
  }, { passive: true });
  for (const k of ['pushState', 'replaceState'] as const) {
    const orig = history[k].bind(history);
    history[k] = (...a: Parameters<History['pushState']>) => { const r = orig(...a); queueMicrotask(() => go()); return r; };
  }
  addEventListener('popstate', () => queueMicrotask(() => go(true)));
  addEventListener('pagehide', () => endView(true));
  document.addEventListener('visibilitychange', () => {
    if (cur) { if (document.visibilityState === 'hidden') cur.act += Date.now() - cur.seen; else cur.seen = Date.now(); }
    hb.visibility();
  });
  // the visitor says yes to analytics after the page opened
  addEventListener('cc:consent', () => go());
  go();
}
