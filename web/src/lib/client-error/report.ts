// Sends a browser crash to /api/client-error (migration 0433). Never throws; at most 5 reports per page load.
import { describeThrown } from './noise';

let sent = 0;
export function reportClientError(e: unknown, digest?: string): void {
  if (typeof window === 'undefined' || sent >= 5) return;
  sent += 1;
  // REQ-1059 (Dec 22): a thrown or rejected value that is not an Error (an Event, a plain object) is described by what it is,
  // with no stack of its own: it was logged as "Unknown error" with this file's stack, which named nothing (3 on /sign-in)
  const isErr = e instanceof Error;
  const message = isErr ? (e.message || e.name) : describeThrown(e);
  const body = JSON.stringify({ message, stack: isErr ? e.stack ?? '' : '', digest: digest ?? (isErr ? (e as { digest?: string }).digest : undefined), path: window.location.pathname });
  try {
    if (navigator.sendBeacon) { navigator.sendBeacon('/api/client-error', new Blob([body], { type: 'application/json' })); return; }
  } catch { /* fall through */ }
  void fetch('/api/client-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
}
