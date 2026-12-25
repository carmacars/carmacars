'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { portalOf } from '@/components/HeaderClient';
import { keepInputs } from '@/lib/client-error/keep-input';
import { CHECK_EVERY_MS, STALE_EVENT, isOld } from '@/lib/new-version';

const MINE = process.env.NEXT_PUBLIC_BUILD ?? '';

/** A page of an older build after a deploy (lib/new-version.ts). It stays as it is and never reloads itself (REQ-1343): the
 *  next tapped link opens as a full page load of the new build, so no button is ever dead. A bar with Refresh shows in the
 *  portals, where a page stays open all day, and on any page once something on it needed the new version. */
export function NewVersion() {
  const path = usePathname() ?? '';
  const portal = portalOf(path);
  const [stale, setStale] = useState(false);
  // REQ-1306: the customer tablet takes a new build on its welcome screen (features/kiosk/KioskFlow.tsx), never mid-form
  const off = path.startsWith('/kiosk');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (off) return;
    let gone = false;
    const check = async () => {
      if (gone || !MINE) return;
      const live = await fetch('/api/build', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => (j?.build as string) ?? null).catch(() => null);
      if (!gone && isOld(MINE, live)) setStale(true);
    };
    const seen = () => { if (document.visibilityState === 'visible') void check(); };
    const broke = () => { setStale(true); setFailed(true); };
    const t = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('focus', seen);
    window.addEventListener(STALE_EVENT, broke);
    return () => { gone = true; window.clearInterval(t); document.removeEventListener('visibilitychange', seen); window.removeEventListener('focus', seen); window.removeEventListener(STALE_EVENT, broke); };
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
  if (!failed && !(stale && portal)) return null;
  return (
    <div className="new-version" role="status" data-testid="new-version">
      <span>{failed ? 'The site was just updated.' : 'A new version is ready.'}</span>
      <button type="button" className="btn btn--primary btn--sm" onClick={() => { keepInputs(); window.location.reload(); }}>Refresh</button>
    </div>
  );
}
