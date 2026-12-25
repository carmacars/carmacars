'use client';
import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useOutbox } from './outbox';

// The one line that shows what is still on its way, on every portal page: photos being sent, a save waiting for them, and
// anything that failed (retry it, or go back to the screen and remove it). Nothing to show, nothing on the screen.
// It sits in the portal layouts, never in the root one: its senders name the portals' server actions, and there every
// public page carried them (1.8 MiB of the Worker) and asked the server whose queue it is.
export function UploadTray() {
  const box = useOutbox();
  const router = useRouter();
  const { jobs, finishes } = box.own();
  const sending = jobs.filter((j) => j.state !== 'done' && !(j.state === 'failed' && !j.retry)).length;
  const refused = jobs.filter((j) => j.state === 'failed' && !j.retry);
  const stuck = finishes.filter((f) => f.state === 'failed' && !f.retry);
  const waiting = finishes.filter((f) => !stuck.includes(f));
  // a waiting save went through: the page on screen is read again
  const saves = useRef(0);
  useEffect(() => {
    if (saves.current > finishes.length) router.refresh();
    saves.current = finishes.length;
  });
  if (!sending && !refused.length && !finishes.length) return null;
  return (
    <div className="upl" role="status" aria-live="polite" data-testid="upload-tray">
      {sending > 0 && <p>Sending {sending} photo{sending === 1 ? '' : 's'}{typeof navigator !== 'undefined' && navigator.onLine === false ? ': waiting for a connection' : ''}</p>}
      {waiting.map((f) => <p key={f.group}>{f.label} saves when its photos arrive</p>)}
      {refused.map((j) => (
        <p key={j.id} className="upl__bad">{j.name || 'A photo'}: {j.error}{' '}
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => box.retry(j.group)}>Retry</button>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => void box.remove(j.id)}>Remove</button></p>))}
      {stuck.map((f) => (
        <p key={f.group} className="upl__bad">{f.label} is not saved: {f.error}{' '}
          <Link className="btn btn--quiet btn--sm" href={f.href}>Open</Link>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => box.retry(f.group)}>Try again</button></p>))}
    </div>
  );
}
