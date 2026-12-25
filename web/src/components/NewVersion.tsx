'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CHECK_EVERY_MS, TRIED_KEY, decide } from '@/lib/new-version';

const MINE = process.env.NEXT_PUBLIC_BUILD ?? '';
const typing = () => { const e = document.activeElement; return !!e && (e.matches('input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"]')); };
// no storage (private mode): counts as tried, so the page never reloads itself without a memory of it
const tried = (live: string | null) => { try { return sessionStorage.getItem(TRIED_KEY); } catch { return live; } };
const dialog = () => !!document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]');

/** A page of an older build after a deploy (lib/new-version.ts): it reloads itself when nothing would be lost; otherwise a
 *  bar says a new version is ready and the next tapped link opens as a full page load, so no button is ever dead. */
export function NewVersion() {
  const [stale, setStale] = useState(false);
  // REQ-1306: the customer tablet takes a new build on its welcome screen (features/kiosk/KioskFlow.tsx), never mid-form
  const off = (usePathname() ?? '').startsWith('/kiosk');
  useEffect(() => {
    if (!MINE || off) return;
    let gone = false;
    const check = async () => {
      if (gone) return;
      const live = await fetch('/api/build', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => (j?.build as string) ?? null).catch(() => null);
      const d = decide({ mine: MINE, live, typing: typing(), dialog: dialog(), hidden: document.visibilityState === 'hidden', tried: tried(live) });
      if (d === 'reload' && live) { gone = true; try { sessionStorage.setItem(TRIED_KEY, live); } catch { setStale(true); return; } window.location.reload(); } else if (d === 'notice') setStale(true);
    };
    const seen = () => { if (document.visibilityState === 'visible') void check(); };
    const t = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('focus', seen);
    return () => { gone = true; window.clearInterval(t); document.removeEventListener('visibilitychange', seen); window.removeEventListener('focus', seen); };
  }, [off]);
  useEffect(() => {
    if (!stale) return;
    // every link of this page now opens as a full page load of the new build
    const hard = (e: MouseEvent) => {
      if (e.defaultPrevented && !(e.target as Element)?.closest?.('a[href]')) return;
      const a = (e.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const to = new URL(a.href, window.location.href);
      if (to.origin !== window.location.origin) return;
      e.preventDefault(); e.stopImmediatePropagation();
      window.location.assign(to.href);
    };
    document.addEventListener('click', hard, true);
    return () => document.removeEventListener('click', hard, true);
  }, [stale]);
  if (!stale) return null;
  return (
    <div className="new-version" role="status" data-testid="new-version">
      <span>A new version is ready.</span>
      <button type="button" className="btn btn--primary btn--sm" onClick={() => window.location.reload()}>Refresh</button>
    </div>
  );
}
