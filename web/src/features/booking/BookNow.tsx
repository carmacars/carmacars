'use client';
import './book-now.css';
import { useEffect, useId, useRef, useState } from 'react';
import Link from '@/components/Link';
import { requestBookNow, sentPath } from '@/server/actions/book-now';
import { useAct } from '@/features/portal/useAct';
import { BOOK_NOW as W, bookNowWords, itemLabel, itemState, popupDue, popupKey, type InstantPath } from './book-now';
import { SENT } from './sent-copy';

// REQ-1420: "Book right away", the final step of a request: the steps left with one button, on the page after the request
// (SentBookNow), over the renter's open request (BookNowPopup) and at the top of the page that finishes it.
const verifyHref = (n: string) => `/account/bookings/${encodeURIComponent(n)}/verify`;

/** Request sent, what is left, then the offer: a tick or an empty circle for each. */
export function BookNowSteps({ path }: { path: InstantPath }) {
  return (
    <ol className="bnw__steps" data-testid="book-now-steps">
      <li className="is-done"><span className="bnw__mark" aria-hidden="true">✓</span><span>{W.sent}<span className="vh">, done</span></span></li>
      {path.items.map((i) => (
        <li key={i.key} className={i.state === 'done' ? 'is-done' : ''} data-testid={`book-now-${i.key}`}>
          <span className="bnw__mark" aria-hidden="true">{i.state === 'done' ? '✓' : ''}</span>
          <span>{itemLabel(i)}{i.state === 'again' || i.state === 'checking' ? <small className="muted">, {itemState(i)}</small> : <span className="vh">, {itemState(i)}</span>}</span>
        </li>))}
      <li><span className="bnw__mark" aria-hidden="true" /><span>{W.offer}</span></li>
    </ol>
  );
}

/** Finish (opens the page with what is left), or get the offer when nothing is left. */
export function BookNowButton({ number, path, signedIn = true }: { number: string; path: InstantPath; signedIn?: boolean }) {
  const a = useAct<{ offer: boolean }>();
  const w = bookNowWords(path);
  if (!w?.cta) return null;
  if (path.state === 'todo' || !signedIn) return <Link prefetch={false} className="btn btn--primary btn--lg" href={verifyHref(number)} data-testid="book-now-go" data-guide="book-now-go">{w.cta}</Link>;
  return (
    <>
      <button type="button" className="btn btn--primary btn--lg" disabled={a.pending} onClick={() => a.run(() => requestBookNow(number))} data-testid="book-now-get">{a.pending ? W.working : w.cta}</button>
      {a.res && !a.res.ok && <p className="alert" role="alert"><span>{a.res.message}</span></p>}
    </>
  );
}

/** The page after a request: the first thing under its heading. The page is cached, so what is left is asked for once here. */
export function SentBookNow({ number }: { number: string }) {
  const [s, setS] = useState<{ path: InstantPath | null; signedIn: boolean } | null>(null);
  useEffect(() => { let live = true; sentPath(number).catch(() => ({ path: null, signedIn: false })).then((x) => { if (live) setS(x); }); return () => { live = false; }; }, [number]);
  const w = bookNowWords(s?.path);
  if (!s) return <section className="bnw bnw--wait" aria-busy="true" aria-label={W.kicker} />;
  // back on this page later: the offer is out, or it went further
  if (s.path?.status && s.path.status !== 'requested') {
    const offered = s.path.status === 'offered';
    return (
      <section className="bnw" aria-labelledby="sent-now" data-testid="sent-moved-on">
        <h2 className="d2" id="sent-now">{offered ? W.readyTitle : W.booked}</h2>
        <p>{offered ? W.readyText : W.bookedText}</p>
        <p><Link prefetch={false} className="btn btn--primary btn--lg" href={`/account/bookings/${encodeURIComponent(number)}${offered ? '/offer' : ''}`}>{offered ? W.see : W.open}</Link></p>
      </section>
    );
  }
  if (!s.path || !w) return (
    <section className="bnw bnw--plain" aria-labelledby="sent-lic" data-testid="sent-licence">
      <h2 className="d3" id="sent-lic">{s.path ? W.no : SENT.licence}</h2>
      <p>{s.path ? W.noText : SENT.licenceBody}</p>
      <p><Link prefetch={false} className="btn btn--primary" href={verifyHref(number)} data-testid="sent-licence-link">{SENT.licenceButton}</Link></p>
      {!s.signedIn && <p className="small muted">{SENT.licenceNote}</p>}
    </section>
  );
  return (
    <section className="bnw" aria-labelledby="sent-now" data-testid="sent-book-now">
      <p className="bnw__kicker">{W.kicker}</p>
      <h2 className="d2" id="sent-now">{s.path.state === 'checking' ? w.title : W.title}</h2>
      <p>{w.text}</p>
      <BookNowSteps path={s.path} />
      <div className="bnw__go"><BookNowButton number={number} path={s.path} signedIn={s.signedIn} /></div>
      {!s.signedIn && <p className="small" data-testid="sent-book-now-email">{W.signIn}</p>}
      <p className="small muted">{W.depends} {W.skipNote}</p>
    </section>
  );
}

const read = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const keep = (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* private mode: it shows again on the next visit */ } };

/** The pop-up over an open request: at most once a day for each request, never over another pop-up, closed with one tap. */
export function BookNowPopup({ number, path, car }: { number: string; path: InstantPath; car: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [ask] = useState(path); // the pop-up keeps what it opened with while the page behind refreshes
  useEffect(() => {
    const t = setTimeout(() => {
      const d = ref.current;
      if (!d || d.open || !popupDue(ask, read(popupKey(number)), Date.now())) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return; // What's new or the terms first: this one waits for the next page
      keep(popupKey(number), String(Date.now()));
      d.showModal();
    }, 600);
    return () => clearTimeout(t);
  }, [ask, number]);
  const w = bookNowWords(ask);
  if (!w?.cta) return null;
  const close = () => ref.current?.close();
  return (
    <dialog ref={ref} className="bnp" aria-labelledby={title} data-testid="book-now-popup" onClick={(e) => { if (e.target === ref.current) close(); }}>
      <div className="bnp__card">
        <button type="button" className="bnp__x" onClick={close} aria-label="Close" data-testid="book-now-close"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        <p className="bnw__kicker">{W.kicker}</p>
        <h2 className="d2" id={title}>{W.title}</h2>
        <p className="small muted">{car} · {number}</p>
        <p>{w.text}</p>
        <BookNowSteps path={ask} />
        <div className="bnw__go"><BookNowButton number={number} path={ask} /><button type="button" className="btn btn--ghost" onClick={close} data-testid="book-now-later">{W.skip}</button></div>
      </div>
    </dialog>
  );
}
