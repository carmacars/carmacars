'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setCoverAutobuy } from '@/server/actions/cover-policy';

export function CoverAutobuyForm({ enabled, dailyLimit }: { enabled: boolean; dailyLimit: number }) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [limit, setLimit] = useState(String(dailyLimit));
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await setCoverAutobuy(on, Math.round(Number(limit) * 100));
        setError(r.ok ? '' : r.message);
        if (r.ok) router.refresh();
      });
    }}>
      <label className="check"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} data-testid="cover-autobuy-on" /> <span>Buy policies automatically</span></label>
      <div className="field"><label className="label" htmlFor="cover-limit">Most to spend in a day ($)</label>
        <input id="cover-limit" className="input" type="number" min={0} max={10000} step="1" value={limit} onChange={(e) => setLimit(e.target.value)} required /></div>
      {error && <p className="alert alert--warn" role="alert"><span>{error}</span></p>}
      <button type="submit" className="btn btn--sm btn--primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
    </form>
  );
}
