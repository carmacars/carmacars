'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { markReleaseSeen } from '@/server/actions/whats-new';
import { prettyDate } from '@/lib/whats-new';
import { covers, endReached, mayDismiss, mustRead, mustWait, seenMark, WORDS } from './gate';

export interface WhatsNewProps { portal: string; who: string; release: string; date: string; summary: string; items: string[]; autoOpen: boolean; className: string }
const read = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const keep = (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* the server still has it */ } };

// The menu link and the pop-up: a native modal dialog (the page behind is inert, Tab stays inside, focus goes back after).
// Staff (REQ-1303) read to the end: Got it is off until the end of the list was in view, Esc, the backdrop, the back button and
// a reload do not get past it, and only Got it marks it seen. It opens as a page opens, never in the middle of one, and
// waits while something is under way (gate.ts). The other portals close it at any time; there it counts as seen when it opens.
export function WhatsNewClient({ portal, who, release, date, summary, items, autoOpen, className, phase = 'idle' }: WhatsNewProps & { /** the staff phone's state (WhatsNewStaff) */ phase?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const title = useId(), cue = useId();
  const path = usePathname() ?? '';
  const [seenEnd, setSeenEnd] = useState(false);
  const [own, setOwn] = useState(false); // opened from the menu
  const asked = useRef(autoOpen); // still to be shown by itself
  const must = mustRead(portal);
  const can = mayDismiss({ must, own, seenEnd });
  // the other portals: a renter about to approve, sign or pay is never stopped by it, it waits for their next page (REQ-1042)
  const held = must ? mustWait(path, phase) : /\/(offer|checkout|sign|pay|verify|extend|addons|pickup|check-in)(\/|$)/.test(path);
  const key = `cc-wn:${portal}:${who}`;

  const check = useCallback(() => { const l = list.current; if (l && endReached(l.scrollTop, l.clientHeight, l.scrollHeight)) setSeenEnd(true); }, []);
  const show = useCallback((byLink: boolean) => {
    const d = ref.current;
    if (!d || d.open) return;
    setOwn(byLink);
    d.showModal();
    list.current?.focus({ preventScroll: true });
    check();
  }, [check]);
  const save = useCallback(() => { asked.current = false; keep(key, seenMark(date, release)); void markReleaseSeen(portal, release).catch(() => null); }, [key, date, release, portal]);
  const hide = () => ref.current?.close();

  // as a page opens, unless this browser already has the Got it (a save that failed is sent again)
  useEffect(() => {
    if (!asked.current) return;
    if (covers(read(key), date, release)) { save(); return; }
    if (held) return;
    show(false);
    if (!must) save();
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  // a call or a check-in starts under it: it steps aside until the next page (`asked` first: onClose opens it again)
  const stepAside = useRef(false);
  useEffect(() => { if (held && ref.current?.open && !own) { stepAside.current = true; ref.current.close(); } }, [held, own]);
  // Got it in another tab closes this one
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === key && covers(e.newValue, date, release)) { asked.current = false; ref.current?.close(); } };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [key, date, release]);
  // the end marker comes into view; scrolling and a turned phone are measured too, for a browser without the observer
  useEffect(() => {
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((x) => { if (x.some((e) => e.isIntersecting)) check(); }, { root: list.current });
    if (end.current) io?.observe(end.current);
    window.addEventListener('resize', check);
    return () => { io?.disconnect(); window.removeEventListener('resize', check); };
  }, [check]);

  // Got it while it is off reads on by one screen, so a switch, a keyboard or a screen reader always gets to the end
  const gotIt = () => {
    if (!can) { const l = list.current; l?.scrollBy({ top: l.clientHeight * 0.8 }); return; }
    if (asked.current && (seenEnd || !must)) save();
    hide();
  };
  return (
    <>
      <button type="button" className={className} title={WORDS.title} onClick={() => show(true)} data-testid="whats-new-link">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z" /></svg>
        <span className="hd-lbl">{WORDS.title}</span>
      </button>
      <dialog
        ref={ref}
        className="wn"
        aria-labelledby={title}
        data-testid="whats-new"
        data-release={release}
        onCancel={(e) => { if (!can) e.preventDefault(); }}
        // a browser closes a dialog on the second Esc or back press whatever onCancel says: it opens again where it was
        onClose={() => { if (asked.current && !can && !stepAside.current) { const at = list.current?.scrollTop ?? 0; ref.current?.showModal(); list.current?.focus({ preventScroll: true }); list.current?.scrollTo({ top: at, behavior: 'instant' }); } stepAside.current = false; }}
        onClick={(e) => { if (e.target === ref.current && can) hide(); }}
      >
        <div className="wn__card">
          <div className="wn__scroll" ref={list} tabIndex={0} role="region" aria-label={WORDS.list} onScroll={check} data-testid="whats-new-list">
            <p className="wn__kicker small muted">{prettyDate(date)}</p>
            <h2 id={title} className="wn__title">{WORDS.title}</h2>
            <p className="wn__summary">{summary}</p>
            <ul className="wn__list">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
            <span ref={end} className="wn__end" />
          </div>
          <div className="wn__actions">
            <p id={cue} className="wn__cue small muted" role="status" data-testid="whats-new-cue">{can ? '' : WORDS.cue}</p>
            <button type="button" className="btn btn--primary" aria-disabled={!can} aria-describedby={can ? undefined : cue} onClick={gotIt} data-testid="whats-new-dismiss">{WORDS.done}</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
