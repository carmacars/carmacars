'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { insuranceFax } from '@/server/actions/insurance';

// REQ-694: fax one sent version of the invoice or estimate. The number is typed (the last one used for this insurer is
// offered); the send is kept like an email send and shows in the rental's history.
export function FaxVersion({ booking, version, lastTo, mayMoney }: { booking: string; version: number; lastTo: string | null; mayMoney: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(lastTo ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!mayMoney) return null;
  const send = () => start(async () => {
    const r = await insuranceFax({ booking, to, version });
    setMsg(r.ok ? { ok: true, text: `Version ${r.data.version} is on its way to ${r.data.to} by fax (${r.data.status}).` } : { ok: false, text: r.message });
    if (r.ok) router.refresh();
  });
  return (
    <span className="ins-fax" data-testid="ins-fax">
      {!open ? <button type="button" className="link small" onClick={() => setOpen(true)} data-testid="ins-fax-open">Send by fax</button> : (
        <span className="ins-actions">
          <label className="small" htmlFor={`fax-${version}`}>Fax number</label>
          <input className="input" id={`fax-${version}`} type="tel" inputMode="tel" value={to} onChange={(e) => setTo(e.target.value)} placeholder="(416) 555-0123" data-testid="ins-fax-number" />
          <button type="button" className="btn btn--primary btn--sm" disabled={pending || !to.trim()} onClick={send} data-testid="ins-fax-send">{pending ? 'Sending' : 'Send the fax'}</button>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => { setOpen(false); setMsg(null); }}>Cancel</button>
        </span>)}
      {msg && <span className={msg.ok ? 'small' : 'ad-err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}
    </span>
  );
}
