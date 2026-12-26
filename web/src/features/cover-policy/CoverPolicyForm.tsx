'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { recordCoverPolicy } from '@/server/actions/cover-policy';

export function CoverPolicyForm({ bookingId, path }: { bookingId: string; path: string }) {
  const router = useRouter();
  const [number, setNumber] = useState('');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await recordCoverPolicy(bookingId, number, path);
        setError(r.ok ? '' : r.message);
        if (r.ok) { setNumber(''); router.refresh(); }
      });
    }}>
      <div className="field"><label className="label" htmlFor={`${bookingId}-policy`}>Policy number</label>
        <input id={`${bookingId}-policy`} className="input" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={80} required data-testid="cover-policy-number" /></div>
      {error && <p className="alert alert--warn" role="alert"><span>{error}</span></p>}
      <button type="submit" className="btn btn--sm btn--primary" disabled={pending}>{pending ? 'Saving…' : 'Record the policy'}</button>
    </form>
  );
}
