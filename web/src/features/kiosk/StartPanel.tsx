'use client';
import './kiosk.css';
import { useEffect, useRef, useState } from 'react';
import { leaveKiosk, startKiosk } from '@/server/actions/kiosk';
import { unsubscribePush } from '@/server/actions/push';
import { KIOSK as K } from './kiosk-copy';
import { SENT_FOR_MS } from './rules';

// What a signed-in staff member sees on /kiosk (REQ-1306): start the mode, or, after signing in on a tablet that is in it,
// go back to the customers or leave it.
export function StartPanel({ on, back }: { on: boolean; back: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    setBusy(true); setError('');
    // staff alerts stop on this device before it is handed over (while still signed in)
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await unsubscribePush({ endpoint: sub.endpoint, signout: true }); await sub.unsubscribe(); }
      for (const n of (await reg?.getNotifications()) ?? []) n.close();
    } catch { /* no push on this device */ }
    const r = await startKiosk().catch(() => null);
    if (!r?.ok) { setBusy(false); setError(r?.message ?? 'No connection. Try again.'); return; }
    // nothing of the staff member stays in this browser: its storage, and the pages Back would show again
    try { localStorage.clear(); sessionStorage.clear(); } catch { /* private mode */ }
    window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.replace('/kiosk'); });
    window.location.replace('/kiosk');
  }
  // signed in on a tablet that is in the mode and then left alone: back to the customers, signed out again
  const again = useRef(start);
  useEffect(() => { again.current = start; });
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => void again.current(), SENT_FOR_MS);
    return () => clearTimeout(t);
  }, [on]);
  async function leave() {
    setBusy(true); setError('');
    const r = await leaveKiosk().catch(() => null);
    if (!r?.ok) { setBusy(false); setError(r?.message ?? 'No connection. Try again.'); return; }
    window.location.replace(r.data.to);
  }
  return (
    <div className="kiosk kiosk--sent" data-testid="kiosk-panel">
      <h1 className="d1">{K.modeTitle}</h1>
      <p className="lead">{K.modeBody}</p>
      {error && <p className="alert alert--error" role="alert"><span>{error}</span></p>}
      <button type="button" className="btn btn--primary btn--lg" disabled={busy} onClick={start} data-testid="kiosk-begin">{busy ? K.modeStarting : on ? K.modeKeep : K.modeStart}</button>
      {on ? <button type="button" className="btn btn--ghost btn--lg" disabled={busy} onClick={leave} data-testid="kiosk-leave">{K.modeLeave}</button>
        : <a className="btn btn--ghost btn--lg" href={back}>{K.back}</a>}
    </div>
  );
}
