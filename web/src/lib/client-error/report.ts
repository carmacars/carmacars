// Sends a browser crash to /api/client-error (migration 0433). Never throws; at most 5 reports per page load.
import { asError, describeThrown } from './noise';

let sent = 0;
export function reportClientError(e: unknown, digest?: string): void {
  if (typeof window === 'undefined' || sent >= 5) return;
  sent += 1;
  // REQ-1059 (Dec 22): a thrown or rejected value that is not an Error (an Event, a plain object) is described by what it is,
  // with no stack of its own: it was logged as "Unknown error" with this file's stack, which named nothing (3 on /sign-in)
  const err = asError(e);
  const message = err ? (err.message || err.name) : describeThrown(e);
  const body = JSON.stringify({ message, stack: err?.stack ?? '', digest: digest ?? (err as { digest?: string } | null)?.digest, path: window.location.pathname, build: process.env.NEXT_PUBLIC_BUILD ?? '' });
  try {
    if (navigator.sendBeacon) { navigator.sendBeacon('/api/client-error', new Blob([body], { type: 'application/json' })); return; }
  } catch { /* fall through */ }
  void fetch('/api/client-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
}
