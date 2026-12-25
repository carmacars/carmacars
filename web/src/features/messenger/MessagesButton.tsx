'use client';
import Link from '@/components/Link';
import { useEffect, useState } from 'react';
import { poller } from '@/lib/poll/poll';
import { COUNTS_CHANGED } from '@/features/alerts/counts';
import { msgRead } from './client';

// REQ-982 (edit 30: "unread badges on menu"): the Messages button of the Admin and staff top bar, with the number of
// conversations that have something unread. Read after the page shows, then every 30 seconds while someone uses the page.
export function MessagesButton({ href }: { href: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const due = poller(30_000);
    const read = () => msgRead<{ n: number }>('staff', 'unread').then((r) => { if (live) setN(Number(r?.n) || 0); }).catch(() => undefined);
    void read();
    const t = setInterval(() => { if (due()) void read(); }, 5_000);
    window.addEventListener(COUNTS_CHANGED, read);
    return () => { live = false; clearInterval(t); window.removeEventListener(COUNTS_CHANGED, read); };
  }, []);
  const label = n > 0 ? `Messages, ${n} unread` : 'Messages';
  return (
    <Link prefetch={false} href={href} className="btn btn--quiet btn--sm hd-act hd-go" aria-label={label} title={label} data-testid="top-messages">
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z" /></svg>
      <span className="hd-lbl" aria-hidden="true">Messages</span>
      {n > 0 && <span className="al-bell__n" aria-hidden="true" data-testid="messages-badge">{n > 99 ? '99+' : n}</span>}
    </Link>
  );
}
