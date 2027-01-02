'use client';
import { useEffect } from 'react';
import { reportClientError } from './report';

import { BY_OTHERS, HYDRATION, NOISE, asError, cutOff, foreignError, hydrationDiff, hydrationHints, hydrationKind, putByOthers, type DiffNode, type DiffRecord } from './noise';
import { noticeIfStale } from './recover';
import { keepInputs, restoreInputs } from './keep-input';
import { toast } from '@/lib/toast';

// Uncaught errors and rejected promises in any page (0433). Noise that is not a crash is left out (noise.ts), and so are
// errors thrown by scripts that are not ours (r40: extensions and autofill on form pages). r46: a server action or chunk of
// an older deploy shows the Refresh bar instead (recover.ts, noticeIfStale), and is not reported as a crash.
export function ClientErrorListener() {
  useEffect(() => {
    const o = window.location.origin;
    // REQ-1302: what the watch in <head> kept (dom-guard.ts): the elements of the last hydration error, and the errors before this mounted
    const kept = (window as unknown as { __ccHyd?: { r: DiffRecord[]; e: Array<{ error: unknown; r: DiffRecord[] }>; p?: DiffNode[]; up: boolean } }).__ccHyd;
    const onHydration = (m: string, stack: string | undefined, r: DiffRecord[]) => {
      let where: string | null = null, others = false;
      try { where = hydrationDiff(r); others = putByOthers(r, kept?.p ?? []); } catch { /* the report goes without it */ }
      const e = new Error(`${others ? BY_OTHERS : ''}${where ? `${m.replace(/;.*$/, '')} at ${where}` : m}`);
      e.stack = `${hydrationHints(document, { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, age: Math.round(performance.now() / 1000), put: kept?.p })} moved=${r.length} ${hydrationKind(m)}\n${stack ?? ''}`;
      reportClientError(e);
    };
    const onCut = () => reportClientError(new Error('Connection closed before the page was complete (React #419): its last part was drawn in the browser'));
    const onError = (ev: ErrorEvent) => { const err = asError(ev.error); const m = err ? err.message : ev.message; if (!m || NOISE.test(m)) return;
      if (foreignError(o, ev.filename, err?.stack)) return; if (noticeIfStale(ev.error ?? m)) return;
      if (cutOff(m, (err as { digest?: string } | null)?.digest)) { onCut(); return; }
      // REQ-1059: a hydration error carries what changed the page before React (noise.ts hydrationHints), and where (hydrationDiff)
      if (HYDRATION.test(m)) { onHydration(m, err?.stack, kept?.r ?? []); if (kept) kept.r = []; return; }
      reportClientError(ev.error ?? m); };
    const onRejection = (ev: PromiseRejectionEvent) => { const r = ev.reason; const err = asError(r); const m = err ? err.message : String(r ?? ''); if (!m || NOISE.test(m)) return;
      if (err && foreignError(o, null, err.stack)) return; if (noticeIfStale(r)) return; reportClientError(r); };
    // REQ-721: what was typed before a reload for a new build is put back once the page has woken up (the guard in <head> calls __ccKeep)
    (window as unknown as { __ccKeep?: () => void }).__ccKeep = keepInputs;
    const back = window.setTimeout(() => { restoreInputs((m) => toast(m, 8000)); }, 1500);
    if (kept && !kept.up) {
      kept.up = true;
      for (const { error, r } of kept.e.splice(0)) {
        const err = asError(error); const m = err ? err.message : String(error ?? '');
        if (HYDRATION.test(m)) onHydration(m, err?.stack, r); else if (cutOff(m, (err as { digest?: string } | null)?.digest)) onCut();
      }
    }
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => { window.clearTimeout(back); window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRejection); };
  }, []);
  return null;
}
