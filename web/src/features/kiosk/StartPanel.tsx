'use client';
import './kiosk.css';
import { useState } from 'react';
import { leaveKiosk, startKiosk } from '@/server/actions/kiosk';
import { KIOSK as K } from './kiosk-copy';

// What a signed-in staff member sees on /kiosk (REQ-1306): start the mode, or, after signing in on a tablet that is in it,
// go back to the customers or leave it.
export function StartPanel({ on, back }: { on: boolean; back: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    setBusy(true); setError('');
    const r = await startKiosk().catch(() => null);
    if (!r?.ok) { setBusy(false); setError(r?.message ?? 'No connection. Try again.'); return; }
    // nothing of the staff member stays in this browser: its storage, and the pages Back would show again
    try { localStorage.clear(); sessionStorage.clear(); } catch { /* private mode */ }
    window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.replace('/kiosk'); });
    window.location.replace('/kiosk');
  }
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
