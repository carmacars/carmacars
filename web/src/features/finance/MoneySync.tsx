'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { moneyDo } from '@/server/actions/money-edits';

// REQ-977 (co-owner doc 2 edit 27): the monthly money sync on the Finance overview and the Admin home: the month to sync, the
// unmatched payments still waiting, Mark synced, and a warning for a month that was never marked.
export interface MoneySyncState { sync_day: number; unmatched: number; latest: { month: string; label: string; raised_at: string; done_at: string | null; done_by: string | null } | null; missed: Array<{ month: string; label: string }> }

export function MoneySync({ s, page }: { s: MoneySyncState; page: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const mark = (month: string) => start(async () => {
    const r = await moneyDo('money_sync_done', { month }, [page]);
    setMsg(r.ok ? null : r.message);
    if (r.ok) router.refresh();
  });
  const open = s.latest && !s.latest.done_at;
  if (!open && s.missed.length === 0) return (
    <p className="small muted" data-testid="money-sync">Monthly money sync: {s.latest ? `${s.latest.label} synced${s.latest.done_by ? ` by ${s.latest.done_by}` : ''}` : 'not started yet'}. Next on day {s.sync_day} of the month.</p>);
  return (
    <section className={`alert ${s.missed.length ? 'alert--error' : 'alert--warn'}`} role="status" data-testid="money-sync">
      <div className="stack">
        {s.missed.length > 0 && <b>Not synced: {s.missed.map((m) => m.label).join(', ')}. Sync these months too.</b>}
        {open && <span>Sync {s.latest!.label}&apos;s company account transactions to the site. {s.unmatched} payments are not matched to a booking yet.</span>}
        <div className="row">
          <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${page}?tab=unmatched`}>Unmatched payments</Link>
          {[...s.missed, ...(open ? [{ month: s.latest!.month, label: s.latest!.label }] : [])].map((m) => (
            <button key={m.month} className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => mark(m.month)} data-testid={`money-sync-done-${m.month}`}>Mark {m.label} synced</button>))}
        </div>
        {msg && <span className="error" role="alert">{msg}</span>}
      </div>
    </section>);
}
