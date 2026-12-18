'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { releaseCustomerTracker } from '@/server/actions/tracker-customer-admin';

// Two taps (no browser dialog): "Free it", then "Yes, free it".
export function ReleaseButton({ deviceId, name, testId }: { deviceId: string; name: string; testId: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return sure ? (
    <span className="small">Take {name} off this account? It goes back to stock and the customer loses its history.{' '}
      <button type="button" className="btn btn--ghost btn--sm" disabled={pending} data-testid={testId} onClick={() => start(async () => { const r = await releaseCustomerTracker(deviceId); if (r.ok) router.refresh(); else setErr(r.message); })}>Yes, free it</button>{' '}
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSure(false)}>Keep it</button>{err ? <span className="err" role="alert"> {err}</span> : null}</span>
  ) : <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSure(true)}>Free it</button>;
}
