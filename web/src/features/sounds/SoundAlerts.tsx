'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLive } from '@/features/live/realtime/useLive';
import { showPill } from '@/lib/pill';
import { cue, merge, MIN_GAP_MS, pick, PLAYED_KEY, playedId, READ_MS, type Marks, type Prefs, type Seen } from './sounds';
import { canPlay, loadPrefs, playSound, PREFS_EVENT, savePrefs, unlock } from './play';

// REQ-724: the Admin and staff header's sound switch, and the reads behind it. It reads the marks (migration 5540) when
// the person's alerts, leads or messages change (live topics) and every 15 seconds for visitors, which have no topic;
// a new mark plays its sound once, even with several tabs open. The switch mutes every sound in this browser; each
// kind is on Alerts, Settings (SoundSettings).
export function SoundAlerts({ userId, topics }: { userId: string; topics: readonly (string | null | undefined)[] }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const prefsRef = useRef<Prefs | null>(null);
  const seen = useRef<Seen | null>(null);
  const readRef = useRef<() => void>(() => {});
  useLive(topics, useCallback(() => readRef.current(), []));

  useEffect(() => {
    const sync = () => { const p = loadPrefs(userId); prefsRef.current = p; setPrefs(p); };
    sync();
    // browsers allow sound only after a click, a tap or a key press on the page (iPhone: the tap's end or the click)
    const first = () => unlock();
    const GESTURES = ['pointerdown', 'click', 'touchend', 'keydown'] as const;
    for (const g of GESTURES) window.addEventListener(g, first, { capture: true });
    window.addEventListener(PREFS_EVENT, sync);
    window.addEventListener('storage', sync);
    let live = true;
    let busy = false;
    let last = 0;
    let trailing: ReturnType<typeof setTimeout> | null = null;
    const read = async () => {
      // a burst of live changes reads once, then once more at the end of the gap
      const wait = last + MIN_GAP_MS - Date.now();
      if (busy || wait > 0) { if (!trailing) trailing = setTimeout(() => { trailing = null; void read(); }, Math.max(wait, 500)); return; }
      busy = true;
      last = Date.now();
      const m = await fetch('/api/alerts/sounds', { cache: 'no-store', credentials: 'same-origin' })
        .then((r) => (r.ok ? (r.json() as Promise<Marks>) : null)).catch(() => null);
      busy = false;
      if (!live || !m) return;
      const kind = pick(seen.current, m, prefsRef.current ?? { on: true, off: [] });
      seen.current = merge(seen.current, m);
      // the line on screen shows in every tab; a tab not clicked yet cannot play, it leaves the sound to a tab that can
      const c = cue(kind, canPlay());
      if (c.pill) showPill({ message: c.pill, tone: 'info', ms: 6000 });
      if (!kind || !c.sound) return;
      const id = playedId(kind, m);
      try {
        if (window.localStorage.getItem(PLAYED_KEY) === id) return; // another tab played it
        window.localStorage.setItem(PLAYED_KEY, id);
      } catch { /* private mode: play here */ }
      playSound(kind);
    };
    readRef.current = () => void read();
    void read();
    const t = setInterval(() => void read(), READ_MS);
    return () => {
      live = false;
      clearInterval(t);
      if (trailing) clearTimeout(trailing);
      for (const g of GESTURES) window.removeEventListener(g, first, { capture: true });
      window.removeEventListener(PREFS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [userId]);

  const on = prefs?.on ?? true;
  const label = on ? 'Sounds on' : 'Sounds off';
  const toggle = () => {
    const p = { ...(prefs ?? { on: true, off: [] }), on: !on };
    savePrefs(userId, p);
    if (p.on) { unlock(); setTimeout(() => playSound('alert'), 60); }
  };
  return (
    <button type="button" className="btn btn--quiet btn--sm hd-act" onClick={toggle} aria-pressed={on} title={label} aria-label={label} data-testid="sound-toggle">
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
        {on ? <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
      </svg>
      <span className="hd-lbl">Sound</span>
    </button>
  );
}
