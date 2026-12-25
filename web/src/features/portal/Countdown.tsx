'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

// "Offer held until ..." with the time left, updated every 30 seconds. The deadline text is the
// server's (Toronto time); only the remaining time is computed here.
// REQ-1313: when it reaches zero the page is read again, so an ended offer shows Ask to reopen, never a dead Approve button.
export function Countdown({ until, label }: { until: string; label: string }) {
  const router = useRouter();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const first = setTimeout(() => setNow(Date.now()), 0); const t = setInterval(() => setNow(Date.now()), 30_000); return () => { clearTimeout(first); clearInterval(t); }; }, []);
  useEffect(() => {
    const ms = new Date(until).getTime() - Date.now();
    if (ms <= 0 || ms > 24 * 3600e3) return;
    const t = setTimeout(() => { setNow(Date.now()); router.refresh(); }, ms + 1000);
    return () => clearTimeout(t);
  }, [until, router]);
  const left = now === null ? null : new Date(until).getTime() - now;
  const text = left === null ? '' : left <= 0 ? 'Expired' : left < 3600e3 ? `${Math.max(1, Math.round(left / 60e3))} min left` : left < 48 * 3600e3 ? `${Math.floor(left / 3600e3)} h ${Math.floor((left % 3600e3) / 60e3)} min left` : `${Math.round(left / 86400e3)} days left`;
  return (
    <div className={`pt-timer${left !== null && left < 3 * 3600e3 ? ' pt-timer--late' : ''}`} data-testid="offer-countdown">
      <span>{label}</span>
      <b suppressHydrationWarning>{text}</b>
    </div>
  );
}
