'use client';
import { useEffect, useState } from 'react';
import { KIND_LABEL, KINDS, type Prefs, type SoundKind } from './sounds';
import { loadPrefs, playSound, PREFS_EVENT, savePrefs, unlock } from './play';

// REQ-724: Alerts, Settings: which sounds this browser plays (the header switch mutes them all). Kept in this browser,
// so a phone and a desk computer can differ.
export function SoundSettings({ userId, className = 'pt-card stack' }: { userId: string; className?: string }) {
  const [p, setP] = useState<Prefs | null>(null);
  useEffect(() => {
    const sync = () => setP(loadPrefs(userId));
    sync();
    window.addEventListener(PREFS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(PREFS_EVENT, sync); window.removeEventListener('storage', sync); };
  }, [userId]);
  const set = (next: Prefs) => { setP(next); savePrefs(userId, next); };
  const hear = (k: SoundKind) => { unlock(); setTimeout(() => playSound(k), 60); };
  return (
    <section className={className} aria-labelledby="snd-title" data-testid="sound-settings">
      <h2 className="d4" id="snd-title">Sounds in this browser</h2>
      <p className="small muted">A short sound plays while a CarmaCars tab is open. Nothing plays for your own actions.</p>
      <label className="option pa__opt as__switch">
        <input type="checkbox" role="switch" className="switch" checked={p?.on ?? true} disabled={!p} onChange={(e) => p && set({ ...p, on: e.target.checked })} data-testid="sound-on" />
        <span className="option__title">Play sounds</span>
        <span className="option__body">The speaker button at the top of every page does the same.</span>
      </label>
      {KINDS.map((k) => (
        <div className="as__row" key={k}>
          <label className="option pa__opt as__switch">
            <input type="checkbox" role="switch" className="switch" checked={p ? !p.off.includes(k) : true} disabled={!p || !p.on}
              onChange={(e) => p && set({ ...p, off: e.target.checked ? p.off.filter((x) => x !== k) : [...p.off, k] })} data-testid={`sound-kind-${k}`} />
            <span className="option__title">{KIND_LABEL[k]}</span>
          </label>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => hear(k)} data-testid={`sound-hear-${k}`}>Hear it</button>
        </div>
      ))}
    </section>
  );
}
