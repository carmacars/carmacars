'use client';
import { useEffect, useState } from 'react';

/** The one copy-a-link button (REQ-1234). done: the words once copied ("Link copied" by default). resetMs: go back to the
 *  label after that long. title: a tooltip (the link itself). */
export function CopyLink({ url, label, done: doneLabel = 'Link copied', testId, ariaLabel, title, resetMs }: { url: string; label: string; done?: string; testId?: string; ariaLabel?: string; title?: string; resetMs?: number }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done || !resetMs) return; const t = setTimeout(() => setDone(false), resetMs); return () => clearTimeout(t); }, [done, resetMs]);
  return (
    <button type="button" className="btn btn--ghost btn--sm" data-testid={testId} aria-label={ariaLabel} title={title} aria-live="polite" onClick={() => { navigator.clipboard?.writeText(url).then(() => setDone(true)).catch(() => setDone(false)); }}>
      {done ? doneLabel : label}
    </button>
  );
}
