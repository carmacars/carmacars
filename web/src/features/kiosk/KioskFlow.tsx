'use client';
import './kiosk.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { FleetBrowser } from '@/features/fleet/FleetBrowser';
import { RequestWizard, type WizardProps } from '@/features/booking/RequestWizard';
import type { ListCar } from '@/features/fleet/list-car';
import { KIOSK as K } from './kiosk-copy';
import { dropTabletSession } from '@/server/actions/kiosk';
import { linkAct, quiet, resume, type Kept, type Screen } from './rules';

// Customer tablet mode (REQ-574, REQ-1306): the website's own car list and request form, one customer at a time, on a
// device a staff member handed over. Welcome, cars, form, sent, and back to welcome with nothing of the last customer left:
// after sending, after Start again and after a quiet time. The device holds no staff session here (server/actions/kiosk.ts).
const KEPT = 'cc.kiosk', FORM = 'cc.request.v2';
const RELOAD_AFTER_MS = 30 * 60_000;

/** Nothing one customer typed, chose or saved is there for the next: this site's storage and its readable cookies. */
function wipe() {
  try { sessionStorage.clear(); } catch { /* private mode */ }
  try { localStorage.clear(); } catch { /* private mode */ }
  for (const c of document.cookie.split('; ')) { const n = c.split('=')[0]; if (n) document.cookie = `${n}=; path=/; max-age=0`; }
}
const readKept = (): Kept | null => { try { return JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as Kept | null; } catch { return null; } };
const formWaits = () => { try { return (JSON.parse(sessionStorage.getItem(FORM) ?? 'null') as { wait?: boolean } | null)?.wait === true; } catch { return false; } };
const fresh = (): Kept => ({ screen: 'welcome', vid: crypto.randomUUID(), slug: '', query: '', at: Date.now() });

export function KioskFlow({ signedIn, wizard, fleet }: { signedIn: boolean; wizard: WizardProps; fleet: { cars: ListCar[]; labels: Record<string, string>; classes: string[]; maxDays: number } }) {
  const [now, setNow] = useState<Kept | null>(null);
  const [sent, setSent] = useState<{ number: string; first: string } | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const touched = useRef(0);
  const held = useRef(false);
  const born = useRef(0);
  const screen: Screen = now?.screen ?? 'welcome';

  // a reload goes on with the same customer inside the quiet time; anything older is wiped
  useEffect(() => {
    touched.current = born.current = Date.now();
    const k = resume(readKept(), Date.now(), formWaits());
    if (!k) wipe();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- this tab's own storage, read once after hydration
    setNow(k ?? fresh());
  }, []);
  useEffect(() => { if (signedIn) void dropTabletSession().catch(() => undefined); }, [signedIn]);
  const go = useCallback((to: Partial<Kept>) => {
    touched.current = Date.now();
    setNow((k) => ({ ...(k ?? fresh()), ...to, at: Date.now() }));
    window.scrollTo(0, 0);
  }, []);
  const next = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    wipe(); held.current = false;
    setSent(null); setLeft(null); setAsking(false); setReading(null);
    touched.current = Date.now();
    setNow(fresh());
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => { if (now && now.screen !== 'welcome' && now.screen !== 'sent') try { sessionStorage.setItem(KEPT, JSON.stringify(now)); } catch { /* private mode */ } }, [now]);

  // the quiet time, by the clock (a locked tablet stops timers): asked, then cleared. A request that waits for the
  // connection, or is on its way, is never cleared.
  useEffect(() => {
    if (screen === 'welcome') return;
    const tick = () => {
      if (held.current) { touched.current = Date.now(); setLeft(null); return; }
      const q = quiet(screen, Date.now() - touched.current);
      if (q === 0) next(); else setLeft(q);
    };
    let wrote = 0;
    const touch = () => {
      // time passed while the tablet slept: the clock decides before the touch counts
      tick();
      touched.current = Date.now(); setLeft(null);
      if (Date.now() - wrote > 5000) { wrote = Date.now(); const k = readKept(); if (k) try { sessionStorage.setItem(KEPT, JSON.stringify({ ...k, at: Date.now() })); } catch { /* private mode */ } }
    };
    const t = setInterval(tick, 1000);
    const evs = ['pointerdown', 'keydown', 'scroll', 'input'] as const;
    for (const e of evs) window.addEventListener(e, touch, { passive: true, capture: true });
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); for (const e of evs) window.removeEventListener(e, touch, { capture: true }); document.removeEventListener('visibilitychange', tick); };
  }, [screen, next]);

  // no link leaves the page (rules.ts linkAct); Back stays here; the long-press menu of a link or photo never opens
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a || a.closest('[data-kiosk-staff]')) return;
      const act = linkAct(a.getAttribute('href') ?? '', location.href);
      if (act.do === 'stay') return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (act.do === 'pick') go({ screen: 'form', slug: act.slug, query: act.query });
      if (act.do === 'read') setReading(act.path);
    };
    const menu = (e: Event) => { if (!(e.target as Element | null)?.matches?.('input, textarea')) e.preventDefault(); };
    const back = () => { history.pushState(history.state, '', location.href); };
    back();
    window.addEventListener('click', click, true); window.addEventListener('auxclick', click, true);
    document.addEventListener('contextmenu', menu); document.addEventListener('dragstart', menu);
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('click', click, true); window.removeEventListener('auxclick', click, true);
      document.removeEventListener('contextmenu', menu); document.removeEventListener('dragstart', menu);
      window.removeEventListener('popstate', back);
    };
  }, [go]);

  // the screen stays on; asked again when the page comes back (the browser lets go of it when hidden)
  useEffect(() => {
    type Lock = { release(): Promise<void> };
    let lock: Lock | null = null, gone = false;
    const hold = () => {
      if (document.visibilityState !== 'visible') return;
      void (navigator as { wakeLock?: { request(t: 'screen'): Promise<Lock> } }).wakeLock?.request('screen')
        .then((l) => { if (gone) void l.release(); else lock = l; }).catch(() => undefined);
    };
    hold();
    document.addEventListener('visibilitychange', hold); window.addEventListener('pointerdown', hold, { once: true });
    return () => { gone = true; document.removeEventListener('visibilitychange', hold); window.removeEventListener('pointerdown', hold); void lock?.release().catch(() => undefined); };
  }, []);

  // the welcome screen takes today's cars and prices (and a new build) every half hour, only while the site answers
  useEffect(() => {
    if (screen !== 'welcome') return;
    const t = setInterval(() => {
      if (Date.now() - born.current < RELOAD_AFTER_MS) return;
      void fetch('/api/build', { cache: 'no-store' }).then((r) => { if (r.ok) window.location.reload(); }).catch(() => undefined);
    }, 60_000);
    return () => clearInterval(t);
  }, [screen]);

  const onSent = useCallback((r: { number: string; first: string }) => { wipe(); held.current = false; setSent(r); go({ screen: 'sent', slug: '', query: '' }); }, [go]);
  const onWaiting = useCallback((on: boolean) => { held.current = on; }, []);
  const kiosk = useMemo(() => ({ vid: now?.vid ?? '', query: now?.query ?? '', onSent, onWaiting, onAgain: next }), [now?.vid, now?.query, onSent, onWaiting, next]);

  if (!now) return <div className="kiosk kiosk--hello on-dark" />;
  if (screen === 'welcome') return (
    <div className="kiosk kiosk--hello on-dark" data-kiosk data-testid="kiosk-welcome">
      <button type="button" className="kiosk__start" onClick={() => go({ screen: 'cars' })} data-testid="kiosk-start">
        <BrandMark size={88} /><h1 className="d1">{K.hello}</h1><span className="lead">{K.line}</span><span className="btn btn--primary btn--lg">{K.start}</span>
      </button>
      <StaffLink />
    </div>
  );
  if (screen === 'sent' && sent) return (
    <div className="kiosk kiosk--sent" data-kiosk data-testid="kiosk-sent" role="status">
      <h1 className="d1">{K.sentTitle(sent.first)}</h1>
      <p className="kiosk__no"><span className="muted">{K.number}</span> <b className="num">{sent.number}</b></p>
      <p className="lead">{K.sentBody}</p>
      <button type="button" className="btn btn--primary btn--lg" onClick={next} data-testid="kiosk-done">{K.done}</button>
    </div>
  );
  return (
    <div className="kiosk" data-kiosk data-testid={`kiosk-${screen}`}>
      <div className="kiosk__bar on-dark"><div className="wrap">
        <BrandMark size={32} />
        {screen === 'form' && <button type="button" className="btn btn--ghost" onClick={() => go({ screen: 'cars' })} data-testid="kiosk-cars">{K.cars}</button>}
        <button type="button" className="btn btn--ghost" onClick={() => (screen === 'form' ? setAsking(true) : next())} data-testid="kiosk-again">{K.again}</button>
      </div></div>
      {screen === 'cars'
        ? <div className="p-fleet"><h1 className="d2 wrap kiosk__h">{K.pick}</h1><FleetBrowser {...fleet} gate={null} inside /></div>
        : <div className="p-request" key={`${now.vid}|${now.slug}|${now.query}`}><RequestWizard {...wizard} initialSlug={now.slug || null} kiosk={kiosk} /></div>}
      {left !== null && <Over title={K.thereTitle} body={K.thereBody(left)} testId="kiosk-there"><button type="button" className="btn btn--primary btn--lg" onClick={() => { touched.current = Date.now(); setLeft(null); }}>{K.thereYes}</button></Over>}
      {asking && left === null && <Over title={K.againTitle} body={K.againBody} testId="kiosk-ask">
        <button type="button" className="btn btn--primary btn--lg" onClick={next} data-testid="kiosk-again-yes">{K.againYes}</button>
        <button type="button" className="btn btn--ghost btn--lg" onClick={() => setAsking(false)}>{K.againNo}</button></Over>}
      {reading && <Reader path={reading} onClose={() => setReading(null)} />}
    </div>
  );
}

/** Leaving the mode needs the staff member's own sign-in; the address is the sign-in page, never a code. */
function StaffLink() {
  // eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load: nothing of the page before stays in memory
  return <a className="kiosk__staff" href="/sign-in?next=/kiosk" data-kiosk-staff data-no-transition data-testid="kiosk-staff">{K.staff}</a>;
}

function Over({ title, body, testId, children }: { title: string; body: string; testId: string; children: React.ReactNode }) {
  return (
    <div className="kiosk-over" role="alertdialog" aria-modal="true" aria-label={title} data-testid={testId}>
      <div className="kiosk-over__box stack"><h2 className="d2">{title}</h2><p className="lead" aria-live="polite">{body}</p>{children}</div>
    </div>
  );
}

/** A policy page read over the form: its text only (no menu, no links), fetched as a visitor with no cookies. */
function Reader({ path, onClose }: { path: string; onClose: () => void }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(path, { credentials: 'omit' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error('read')))).then((t) => {
      const m = new DOMParser().parseFromString(t, 'text/html').querySelector('main');
      if (!m) throw new Error('read');
      m.querySelectorAll('script, style, link, iframe, form, nav, button, video, .page-head__media').forEach((x) => x.remove());
      m.querySelectorAll('a').forEach((a) => { const s = document.createElement('span'); s.append(...a.childNodes); a.replaceWith(s); });
      if (live) setHtml(m.innerHTML);
    }).catch(() => { if (live) setHtml(''); });
    return () => { live = false; };
  }, [path]);
  return (
    <div className="kiosk-over kiosk-over--read" role="dialog" aria-modal="true" aria-label={path.slice(1).replaceAll('-', ' ')} data-testid="kiosk-reader">
      <div className="kiosk-read__bar"><button type="button" className="btn btn--primary btn--lg" onClick={onClose} data-testid="kiosk-read-close">{K.close}</button></div>
      {html === '' ? <p className="lead wrap">{K.readFail}</p> : html === null ? <p className="lead wrap" role="status">...</p>
        // our own public page, its scripts and links taken out
        : <div className="kiosk-read" dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  );
}
