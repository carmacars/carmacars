'use client';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { KIOSK as K } from './kiosk-copy';
import { SENT_FOR_MS } from './rules';

/** The sign-in page (and its second step) as the customer tablet's way out (REQ-1306, ?next=/kiosk): no site menu around it, a way back, and
 *  back to the tablet by itself when nobody touches it for a minute. Nothing on any other sign-in. */
export function TabletSignIn() {
  const on = useSearchParams().get('next') === '/kiosk';
  useEffect(() => {
    if (!on) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const t = setInterval(() => { if (Date.now() - last > SENT_FOR_MS && navigator.onLine) window.location.replace('/kiosk'); }, 1000);
    const evs = ['pointerdown', 'keydown', 'input'] as const;
    for (const e of evs) window.addEventListener(e, touch, { passive: true });
    return () => { clearInterval(t); for (const e of evs) window.removeEventListener(e, touch); };
  }, [on]);
  if (!on) return null;
  return (<>
    <style>{'.site-header, .site-footer, .ccw, .cookie, .auth .tabs, .oauth { display: none !important; }'}</style>
    {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load: nothing of the page before stays in memory */}
    <p><b>{K.modeTitle}</b>. <a className="link" href="/kiosk" data-testid="tablet-back">{K.back}</a></p>
  </>);
}
