'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { poller } from '@/lib/poll/poll';
import { COUNTS_CHANGED } from './counts';

// REQ-1366: the bell's number. It reads the alerts of the page that opens, and again while someone uses the portal, so a
// number read on another device goes here too. Until the first answer it shows what the server drew (children).
export function BellLive({ children }: { children?: React.ReactNode }) {
  const path = usePathname() ?? '';
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    const due = poller(30_000);
    const read = () => fetch('/api/alerts/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ path: path + window.location.search }) })
      .then((r) => r.json()).then((r: { n: number | null }) => { if (live && typeof r.n === 'number') setN(r.n); }).catch(() => undefined);
    void read();
    const t = setInterval(() => { if (due()) void read(); }, 5_000);
    window.addEventListener(COUNTS_CHANGED, read);
    return () => { live = false; clearInterval(t); window.removeEventListener(COUNTS_CHANGED, read); };
  }, [path]);
  if (n === null) return children;
  return n > 0 ? <span className="al-bell__n" data-testid="alerts-bell-count">{n > 99 ? '99+' : n}</span> : null;
}
