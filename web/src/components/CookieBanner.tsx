'use client';
import Link from '@/components/Link';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { keepClear } from '@/features/live/clear-of';
import type { CookieWording } from '@/lib/types';
import { browserRpc } from '@/lib/browser-rpc';
import { toast } from '@/lib/toast';

// Cookie consent (migration 0025): the wording and its version come from site content; the answer
// is kept in a first-party cookie for this browser and stored with public.record_cookie_choice.
// A new wording version asks again. "Cookie choices" in the footer reopens the preferences.
const CHOICE = 'cc_cookie_choice';
const VISITOR = 'cc_vid';
type Choice = { version: string; choice: 'accept_all' | 'necessary_only' | 'custom' | 'implied'; analytics: boolean; /** 7426: an implied choice not recorded yet */ wait?: true };
/** Where the visitor is browsing from (the Worker's cc_geo cookie, e.g. CA-ON); null when unknown. */
const geo = () => { const g = readCookie('cc_geo'); return g && /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/.test(g) ? g : null; };
/** Notice and opt out (0075) for the regions the wording lists; everyone else, and an unknown location, is asked first. */
export function noticeOnly(w: Pick<CookieWording, 'implied_regions' | 'implied_exceptions' | 'notice'>, g: string | null): boolean {
  if (!g || !w.notice) return false;
  const country = g.split('-')[0]!;
  if ((w.implied_exceptions ?? []).some((x) => x === g || x === country)) return false;
  return (w.implied_regions ?? []).some((x) => x === g || x === country);
}

const readCookie = (n: string) => document.cookie.split('; ').find((c) => c.startsWith(n + '='))?.split('=').slice(1).join('=');
const writeCookie = (n: string, v: string) => { document.cookie = `${n}=${v}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`; };
function current(version: string): Choice | null {
  try { const v = JSON.parse(decodeURIComponent(readCookie(CHOICE) ?? '')) as Choice; return v.version === version ? v : null; } catch { return null; }
}
function visitorId(): string {
  let v = readCookie(VISITOR);
  if (!v) { v = crypto.randomUUID(); writeCookie(VISITOR, v); }
  return v;
}

export function CookiePrefsButton() {
  return <button type="button" className="footer-btn" onClick={(e) => window.dispatchEvent(new CustomEvent('cc:cookie-prefs', { detail: e.currentTarget }))}>Cookie choices</button>;
}

/** REQ-1306: the customer tablet runs no analytics and belongs to no one visitor, so it asks nothing. */
export function CookieBanner({ w }: { w: CookieWording | null }) {
  return (usePathname() ?? '').startsWith('/kiosk') ? null : <CookieChoice w={w} />;
}
function CookieChoice({ w }: { w: CookieWording | null }) {
  const [show, setShow] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [analytics, setAnalytics] = useState(false);
  const [notice, setNotice] = useState(false);
  const [chip, setChip] = useState(false);
  const chipBox = useRef<HTMLButtonElement>(null);
  const path = usePathname();
  // the chip moves up off a button or a field it would cover, as the chat button does
  useEffect(() => (chip && !show && chipBox.current ? keepClear(chipBox.current, ', main h1, main h2, main h3, main legend, main label') : undefined), [chip, show, path]);
  const firstPath = useRef(path);

  useEffect(() => {
    if (!w) return;
    const have = current(w.version);
    // the stored choice lives in a cookie this static page can only read after it loads
    if (!have && noticeOnly(w, geo())) {
      // notice and opt out: analytics on now; the notice fades after a few seconds
      const v: Choice = { version: w.version, choice: 'implied', analytics: true, wait: true };
      writeCookie(CHOICE, encodeURIComponent(JSON.stringify(v)));
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAnalytics(true); setNotice(true); setShow(true);
      window.dispatchEvent(new CustomEvent('cc:consent', { detail: { analytics: true } }));
    } else if (!have) setShow(true); else setAnalytics(have.analytics);
    const open = (e: Event) => { opener.current = (e as CustomEvent<HTMLElement>).detail ?? null; setAnalytics(current(w.version)?.analytics ?? false); dialog.current?.showModal(); };
    window.addEventListener('cc:cookie-prefs', open);
    return () => window.removeEventListener('cc:cookie-prefs', open);
  }, [w]);

  // REQ-367: the implied choice is recorded once a person scrolls, taps or types, on this page or a later one. A crawler does
  // none of these; one record a crawler visit was most of the database's daily growth.
  useEffect(() => {
    if (!w) return;
    const signs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    const off = () => signs.forEach((e) => window.removeEventListener(e, record));
    // a second later, so a tap or key on "Opt out" is recorded as that choice alone; a page left sooner records on the next one
    function record() { off(); setTimeout(store, 1000); }
    function store() {
      const have = current(w!.version);
      if (have?.choice !== 'implied' || !have.wait) return;
      writeCookie(CHOICE, encodeURIComponent(JSON.stringify({ version: have.version, choice: have.choice, analytics: have.analytics })));
      browserRpc('record_cookie_notice', { p_visitor_id: visitorId(), p_wording_version: w!.version, p_region: geo(), p_user_agent: navigator.userAgent.slice(0, 300) }).catch(() => { /* kept in the browser */ });
    }
    signs.forEach((e) => window.addEventListener(e, record, { passive: true }));
    return off;
  }, [w]);

  // REQ-843: the bar never lingers. Notice regions: scrolling, moving to another page or a few seconds
  // count as implied consent and close it. Ask-first regions: no choice is
  // assumed; after a few seconds it shrinks to a small chip that reopens it.
  useEffect(() => {
    if (!show) return;
    const close = () => { if (notice) setShow(false); else { setShow(false); setChip(true); } };
    const t = setTimeout(close, notice ? Math.min(6, Math.max(3, w?.notice_seconds ?? 6)) * 1000 : 8000);
    const y0 = window.scrollY;
    const onScroll = () => { if (Math.abs(window.scrollY - y0) > 120) close(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { clearTimeout(t); window.removeEventListener('scroll', onScroll); };
  }, [notice, show, w]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (path !== firstPath.current && show) { firstPath.current = path; if (notice) setShow(false); else { setShow(false); setChip(true); } }
  }, [path, show, notice]);

  if (!w) return null;
  const save = (choice: Choice['choice'], on: boolean) => {
    const v: Choice = { version: w.version, choice, analytics: on };
    writeCookie(CHOICE, encodeURIComponent(JSON.stringify(v)));
    setShow(false); setChip(false); dialog.current?.close();
    // the site's own beacon (Live visitors, 0060) follows the choice at once
    window.dispatchEvent(new CustomEvent('cc:consent', { detail: { analytics: on } }));
    browserRpc('record_cookie_choice', { p_visitor_id: visitorId(), p_choice: choice, p_wording_version: w.version, p_analytics: on, p_user_agent: navigator.userAgent.slice(0, 300) })
      .catch(() => { /* the choice is kept in the browser; the record is retried on the next change */ });
    toast(on ? 'Saved. Analytics cookies are on.' : 'Saved. Only necessary cookies are used.');
  };

  return (
    <>
      {show && notice && (
        <section className="cookie cookie--compact cookie--notice on-dark" aria-labelledby="ck-n" data-testid="cookie-notice">
          <h2 className="vh" id="ck-n">{w.title}</h2>
          <p className="cookie__line small">{w.notice}</p>
          <p className="cookie__notice-btns">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => setShow(false)} data-testid="cookie-ok">{w.ok ?? 'OK'}</button>
            <button type="button" className="cookie__link" onClick={() => save('necessary_only', false)} data-testid="cookie-optout">{w.optout ?? w.necessary}</button>
            <Link prefetch={false} className="cookie__link" href="/privacy#cookies-and-analytics" aria-label="Details: how we use cookies">Details</Link>
          </p>
        </section>
      )}
      {chip && !show && !notice && (
        <button type="button" ref={chipBox} className="cookie-chip" onClick={() => { setChip(false); setShow(true); }} data-testid="cookie-chip">Cookies</button>
      )}
      {show && !notice && (
        <section className="cookie cookie--compact on-dark" aria-labelledby="ck-t" data-testid="cookie-banner">
          <h2 className="vh" id="ck-t">{w.title}</h2>
          <p className="cookie__line small">{w.text}</p>
          <button type="button" className="btn btn--primary cookie__accept" onClick={() => save('accept_all', true)} data-testid="cookie-accept">{w.accept}</button>
          <p className="cookie__more small">
            <button type="button" className="cookie__link" onClick={() => save('necessary_only', false)} data-testid="cookie-necessary">{w.necessary}</button>
            <span aria-hidden="true"> · </span>
            <button type="button" className="cookie__link" onClick={(e) => { opener.current = e.currentTarget; dialog.current?.showModal(); }}>{w.prefs}</button>
            <span aria-hidden="true"> · </span>
            <Link prefetch={false} className="cookie__link" href="/privacy#cookies-and-analytics" aria-label="Details: how we use cookies">Details</Link>
          </p>
        </section>
      )}
      <dialog className="modal" id="cookie-prefs" aria-labelledby="ck-pt" ref={dialog}
        onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}
        onClose={() => { if (opener.current && document.contains(opener.current)) opener.current.focus(); }}>
        <div className="modal__head"><h2 className="d3" id="ck-pt">{w.title}</h2><button type="button" className="modal__close" aria-label="Close" onClick={() => dialog.current?.close()}>×</button></div>
        <div className="modal__body stack">
          <p className="small">{w.text}</p>
          {w.groups.map((g) => (
            <label key={g.code} className="check cookie__opt">
              <input type="checkbox" role="switch" className="switch" name={g.code} checked={g.always ? true : analytics} disabled={g.always} onChange={(e) => setAnalytics(e.target.checked)} />
              <span><b>{g.name}</b><br /><span className="small muted">{g.text}</span></span>
            </label>
          ))}
        </div>
        <div className="modal__foot">
          <button type="button" className="btn btn--ghost" onClick={() => save('necessary_only', false)}>{w.necessary}</button>
          <button type="button" className="btn btn--primary" onClick={() => save('custom', analytics)}>{w.save}</button>
        </div>
      </dialog>
    </>
  );
}
