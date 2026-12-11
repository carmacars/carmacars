'use client';
import { useState, useTransition } from 'react';
import { confirmCall } from '@/server/actions/careers';
import { CAREER } from './token-words';

export function ConfirmCall({ token, seq }: { token: string; seq: number | null }) {
  const [pending, run] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (msg?.ok) return <p className="alert alert--ok" role="status" data-testid="confirm-done"><span>{msg.text}</span></p>;
  return (
    <div className="stack">
      <p>{CAREER.confirmBody}</p>
      <p><button className="btn btn--primary btn--lg" type="button" disabled={pending} data-testid="confirm-call" onClick={() => run(async () => {
        const r = await confirmCall(token, seq);
        setMsg(r.ok ? { ok: true, text: CAREER.confirmed } : { ok: false, text: r.message });
      })}>{pending ? CAREER.confirming : CAREER.confirm}</button></p>
      {msg && !msg.ok && <p className="alert alert--error" role="alert" data-testid="confirm-error"><span>{msg.text}</span></p>}
    </div>
  );
}
