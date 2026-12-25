'use client';
import { useCallback, useEffect, useState } from 'react';
import { when } from './model';

// The live Bookings screens (Now, Going out today): fresh data every 30 seconds while the page is visible (the Live map's
// pattern); the countdowns move every 30 seconds. `at` is the clock the page was drawn at, so the first render matches it.
const REFRESH_MS = 30_000;

export function useLive<T>(src: string, first: T | null, at: number): { data: T | null; now: number; err: string } {
  const [data, setData] = useState<T | null>(first);
  const [now, setNow] = useState(at);
  const [err, setErr] = useState('');
  // the page drawn again after an action (Mark picked up refreshes it): its fresh data replaces what the poll had
  const [seen, setSeen] = useState(first);
  if (first !== seen) { setSeen(first); if (first) setData(first); }

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(src, { cache: 'no-store', credentials: 'same-origin' });
      const j = (await r.json()) as T & { error?: string };
      if (!r.ok) throw new Error(j.error ?? 'Could not refresh');
      setData(j); setErr(''); setNow(Date.now());
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not refresh'); }
  }, [src]);
  useEffect(() => {
    const k = first ? null : setTimeout(() => void refresh(), 0);
    const t = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, REFRESH_MS);
    const shown = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', shown);
    return () => { if (k) clearTimeout(k); clearInterval(t); document.removeEventListener('visibilitychange', shown); };
  }, [refresh, first]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), REFRESH_MS); return () => clearInterval(t); }, []);
  return { data, now, err };
}

export function LiveLine({ err, now }: { err: string; now: number }) {
  return (
    <p className="bn-live" aria-live="polite" data-testid="bn-live">
      <span className="bn-live__dot" aria-hidden="true" />{err ? `Not refreshed: ${err}` : `Live, Toronto time. Updated ${when(new Date(now).toISOString(), now).replace('Today ', '')}`}
    </p>
  );
}
