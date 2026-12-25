'use client';
import { newestFirst } from '@/lib/sort';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { offersDo, startCardRequest } from '@/server/actions/offers';

// REQ-978 (the co-owner doc 2 edit 28): every card pay link of the booking with where it stands: sent, opened, paid, expired,
// cancelled or failed (the database's opened_at and completed_at, 6461), and Resend: the same amount and purpose again by
// text or email (an open link is cancelled first, so only one link can be paid).
export interface PayLinkRow { id: string; kind: string; covers: string; amount_cents: number; channel: string; status: string; created_at: string; expires_at: string; last_error: string | null;
  opened_at?: string | null; completed_at?: string | null; expired?: boolean }
const BADGE: Record<'ok' | 'warn' | 'muted' | 'error', string> = { ok: 'badge', warn: 'badge badge--outline', muted: 'badge badge--grey', error: 'badge badge--red' };
const PURPOSE: Record<string, string> = { rental: 'rental', fees: 'fees', both: 'rental and fees', later: 'extra charge', deposit: 'deposit', balance: 'balance' };

export function payLinkState(q: PayLinkRow): { word: string; tone: 'ok' | 'warn' | 'muted' | 'error' } {
  if (q.status === 'paid') return { word: 'Paid', tone: 'ok' };
  if (q.status === 'failed') return { word: 'Failed', tone: 'error' };
  if (q.status === 'cancelled') return { word: 'Cancelled', tone: 'muted' };
  if (q.status === 'expired' || q.expired) return { word: 'Expired', tone: 'muted' };
  return q.opened_at ? { word: 'Opened', tone: 'warn' } : { word: 'Sent', tone: 'warn' };
}

export function PayLinks({ booking, requests, mayCollect, hasMobile }: { booking: string; requests: PayLinkRow[]; mayCollect: boolean; hasMobile: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  const links = requests.filter((q) => q.channel !== 'device');
  if (!links.length) return null;
  const resend = (q: PayLinkRow, channel: 'text' | 'email') => run(async () => {
    if (q.status === 'open' && !q.expired) { const c = await offersDo('payreq_cancel', { id: q.id }); if (!c.ok) { setMsg({ ok: false, text: c.message }); return; } }
    const r = await startCardRequest({ booking, kind: q.kind as 'charge' | 'hold' | 'setup', covers: q.covers, amount_cents: q.kind === 'charge' ? q.amount_cents : null,
      reason: q.kind === 'hold' ? 'Security deposit' : `Pay link sent again (${PURPOSE[q.covers] ?? q.covers})`, channel });
    setMsg(r.ok ? { ok: true, text: r.data.sent?.ok === false ? `A new link was made but not sent: ${r.data.sent.reason ?? 'no contact'}.` : `Sent again by ${channel}.` } : { ok: false, text: r.message });
    router.refresh();
  });
  return (
    <section className="stack" data-testid="bm-pay-links" aria-label="Pay links">
      <h4 className="d5">Pay links</h4>
      <ul className="stack">{newestFirst(links, 'created_at').map((q) => { const s = payLinkState(q); return (
        <li key={q.id} className="small row" data-testid="bm-pay-link">
          <span className={BADGE[s.tone]}>{s.word}</span>
          <span>{q.kind === 'hold' ? 'Deposit hold' : q.kind === 'setup' ? 'Save a card' : money(q.amount_cents, { cents: true })} {PURPOSE[q.covers] ? `for the ${PURPOSE[q.covers]}` : ''}, sent by {q.channel} {when(q.created_at)}
            {q.opened_at ? `, opened ${when(q.opened_at)}` : ''}{q.status === 'paid' && q.completed_at ? `, paid ${when(q.completed_at)}` : ''}{q.status === 'open' && !q.expired ? `, open until ${when(q.expires_at)}` : ''}{q.last_error ? `: ${q.last_error}` : ''}</span>
          {mayCollect && q.status !== 'paid' && <span className="row">
            {hasMobile && <button className="btn btn--quiet btn--sm" type="button" disabled={pending} onClick={() => resend(q, 'text')}>Resend by text</button>}
            <button className="btn btn--quiet btn--sm" type="button" disabled={pending} onClick={() => resend(q, 'email')}>Resend by email</button></span>}
        </li>); })}</ul>
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </section>
  );
}
