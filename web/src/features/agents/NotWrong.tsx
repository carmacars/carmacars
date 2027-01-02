'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { post } from './AgentsPanel';

/** REQ-1530: this line is no mistake. It leaves the list, and the rule the agent learned from it is switched off. */
export function NotWrong({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    const r = await post({ action: 'review_wrong', id });
    setBusy(false);
    if (r.ok) router.refresh(); else setErr(r.message ?? 'Could not save.');
  };
  return (
    <div className="ag-actions">
      <button type="button" className="btn btn--ghost btn--sm" disabled={busy} title="Take this line away, and the rule the agent learned from it" onClick={() => void go()} data-testid="ag-not-wrong">Not a mistake</button>
      {err ? <span className="ag-warn" role="alert">{err}</span> : null}
    </div>
  );
}
