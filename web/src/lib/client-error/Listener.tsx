'use client';
import { useEffect } from 'react';
import { reportClientError } from './report';

import { HYDRATION, NOISE, foreignError, hydrationHints } from './noise';
import { reloadIfStale } from './recover';
import { keepInputs, restoreInputs } from './keep-input';
import { toast } from '@/lib/toast';

// Uncaught errors and rejected promises in any page (0433). Noise that is not a crash is left out (noise.ts), and so are
// errors thrown by scripts that are not ours (r40: extensions and autofill on form pages). r46: a server action or chunk of
// an older deploy reloads the page once instead (recover.ts, reloadIfStale), and is not reported as a crash.
export function ClientErrorListener() {
  useEffect(() => {
    const o = window.location.origin;
    const onError = (ev: ErrorEvent) => { const m = ev.error instanceof Error ? ev.error.message : ev.message; if (!m || NOISE.test(m)) return;
      if (foreignError(o, ev.filename, ev.error instanceof Error ? ev.error.stack : '')) return; if (reloadIfStale(ev.error ?? m)) return;
      // REQ-1059: a hydration error carries what changed the page before React (noise.ts hydrationHints)
      if (HYDRATION.test(m)) { const e = new Error(m); e.stack = `${hydrationHints(document)}\n${ev.error instanceof Error ? ev.error.stack ?? '' : ''}`; reportClientError(e); return; }
      reportClientError(ev.error ?? m); };
    const onRejection = (ev: PromiseRejectionEvent) => { const r = ev.reason; const m = r instanceof Error ? r.message : String(r ?? ''); if (!m || NOISE.test(m)) return;
      if (r instanceof Error && foreignError(o, null, r.stack)) return; if (reloadIfStale(r)) return; reportClientError(r); };
    // REQ-721: what was typed before a reload for a new build is put back once the page has woken up (the guard in <head> calls __ccKeep)
    (window as unknown as { __ccKeep?: () => void }).__ccKeep = keepInputs;
    const back = window.setTimeout(() => { restoreInputs((m) => toast(m, 8000)); }, 1500);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => { window.clearTimeout(back); window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRejection); };
  }, []);
  return null;
}
