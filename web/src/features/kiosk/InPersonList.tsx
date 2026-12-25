'use client';
import './kiosk.css';
import { useEffect, useState } from 'react';
import Link from '@/components/Link';
import { shortDate, torontoParts } from '@/lib/dates';
import { poller } from '@/lib/poll/poll';
import { waitWords } from '@/lib/wait-words';
import { readInPersonBoard } from '@/server/actions/kiosk';
import { sentStep, startedHref, type InPersonBoard } from './board';

const day = (iso: string) => torontoParts(iso).date;
const span = (a?: string, b?: string) => (a && b ? `${shortDate(a.slice(0, 10))} to ${shortDate(b.slice(0, 10))}` : '');

/** The tablet's requests, newest first, asked again every 5 seconds while someone uses the page (REQ-1306). */
export function InPersonList({ first, base, at }: { first: InPersonBoard; base: string; at: number }) {
  const [b, setB] = useState(first);
  const [now, setNow] = useState(at);
  useEffect(() => {
    const due = poller(5000);
    const t = setInterval(() => { if (due()) void readInPersonBoard().then((r) => { if (r) setB(r); setNow(Date.now()); }).catch(() => undefined); }, 1000);
    return () => clearInterval(t);
  }, []);
  const ago = (iso: string) => `${waitWords((now - Date.parse(iso)) / 60_000)} ago`;
  if (!b.sent.length && !b.started.length) return <p className="muted" data-testid="in-person-empty">No customer has used the tablet today. A request sent from it shows here at once.</p>;
  return (<>
    {b.sent.length > 0 && <ul className="kb-rows" data-testid="in-person-sent">
      {/* order: the database gives the newest first */ /* cars: today's few tablet requests */ b.sent.map((r) => { const s = sentStep(base, r); return (
        <li key={r.number}>
          <div><b>{r.name ?? 'Customer'}</b> <span className="num muted small">{r.number}</span><span>{[r.car, span(day(r.pickup_at), day(r.return_at))].filter(Boolean).join(', ')}</span><span className="small muted">{s.status}, sent {ago(r.at)}</span></div>
          {s.href && <Link prefetch={false} className={`btn btn--sm ${r.status === 'requested' || r.status === 'pending_payment' ? 'btn--primary' : 'btn--ghost'}`} href={s.href}>{s.label}</Link>}
        </li>); })}
    </ul>}
    {b.started.length > 0 && <section className="stack" aria-labelledby="ip-started"><h2 className="d4" id="ip-started">Started, not sent</h2>
      <ul className="kb-rows" data-testid="in-person-started">
        {/* order: the database gives the newest first */ /* cars: today's few tablet requests */ b.started.map((r) => (
          <li key={r.id}>
            <div><b>{r.name ?? r.contact}</b><span>{[r.car, span(r.from, r.to)].filter(Boolean).join(', ')}</span><span className="small muted">{[r.name ? r.contact : null, ago(r.at)].filter(Boolean).join(', ')}</span></div>
            <Link prefetch={false} className="btn btn--sm btn--ghost" href={startedHref(base, r)}>Send an offer</Link>
          </li>))}
      </ul></section>}
  </>);
}
