'use client';
import Link from '@/components/Link';
import { useCallback, useEffect, useRef, useState, type FocusEvent } from 'react';
import { visitorId } from '@/features/live/beacon';
import { SAVED_AS_YOU_TYPE } from '@/features/site-pages/copy';
import { captureNote, cleanFields, keepReply, type CaptureFields, type CaptureForm, type CaptureReply } from './fields';

// Contact capture (migration 0090), the browser's side: when a field loses focus and is valid, what the person typed
// (name, email, phone, nothing else) is sent to /api/capture after a short pause, once per change. Never blocks the
// form; a failure is silent and the form works as before.
/** `who`: the visitor id to use instead of this browser's own (REQ-1306: on the customer tablet each customer is a new one). */
export function useCapture(form: CaptureForm, ctx?: () => { ref?: string | null; draftToken?: string | null }, who?: string) {
  const last = useRef('');
  const sent = useRef<{ f: CaptureFields; ref: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // one save at a time: the next waits for the reply before it (a new account's session cookie comes with that reply; a
  // save sent before it arrived would be answered as another browser's: "You have an account" and an emailed link)
  const flight = useRef<Promise<void>>(Promise.resolve());
  const ctxRef = useRef(ctx);
  useEffect(() => { ctxRef.current = ctx; });
  const [reply, setReply] = useState<CaptureReply | null>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const capture = useCallback((raw: { name?: unknown; email?: unknown; phone?: unknown }) => {
    const f: CaptureFields = cleanFields(raw);
    if (!f.name && !f.email && !f.phone) return;
    const c = ctxRef.current?.() ?? {};
    const key = JSON.stringify([f, c.ref ?? '']);
    if (key === last.current) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      last.current = key;
      sent.current = { f, ref: c.ref ?? '' };
      let vid: string | undefined;
      try { vid = who ?? visitorId(); } catch { vid = undefined; }
      flight.current = flight.current.then(() => fetch('/api/capture', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', keepalive: true,
        body: JSON.stringify({ form, ...f, ref: c.ref ?? null, draftToken: c.draftToken ?? null, vid, page: location.pathname }) })
        .then((r) => (r.ok ? (r.json() as Promise<CaptureReply>) : null))
        .then((r) => { if (r) setReply((prev) => keepReply(prev, r)); })
        .catch(() => { last.current = ''; }));
    }, 600);
  }, [form, who]);
  /** The form got its draft after the last save: the same values again, now with the draft (never new values). */
  const relink = useCallback(() => {
    const prev = sent.current;
    const ref = ctxRef.current?.()?.ref ?? '';
    if (prev && ref && prev.ref !== ref) capture(prev.f);
  }, [capture]);
  /** For an uncontrolled form: onBlur on the <form> reads its name, email and phone inputs. */
  const onFormBlur = useCallback((e: FocusEvent<HTMLFormElement>, names: { name?: string | string[]; email?: string; phone?: string } = { name: 'name', email: 'email', phone: 'phone' }) => {
    const fd = new FormData(e.currentTarget);
    const get = (k?: string) => (k ? String(fd.get(k) ?? '') : '');
    const name = Array.isArray(names.name) ? names.name.map(get).filter(Boolean).join(' ') : get(names.name);
    capture({ name, email: get(names.email), phone: get(names.phone) });
  }, [capture]);
  /** The form is being sent: a save still waiting is dropped (the form's own action handles the account). */
  const cancel = useCallback(() => { window.clearTimeout(timer.current); }, []);
  return { capture, relink, onFormBlur, cancel, reply };
}

/** The line under the form after a save ("You have an account: we sent you a sign-in link."). */
export function CaptureNote({ reply, next }: { reply: CaptureReply | null; next?: string }) {
  const n = captureNote(reply);
  if (!n) return null;
  return (
    <p className={`small ${n.tone === 'ok' ? 'muted' : ''}`} role="status" data-testid="capture-note">
      {n.text}{n.signIn && <> <Link prefetch={false} className="btn btn--ghost btn--sm" data-testid="capture-sign-in" href={`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in now</Link></>}
    </p>
  );
}

/** The text under every form contact capture covers (migration 0094): what is typed is saved as it is typed. */
export { SAVED_AS_YOU_TYPE };

/** The short, muted line under each form contact capture covers (migration 0094; the consent made explicit). */
export function SavedAsYouType({ className = 'xs muted', newTab }: { className?: string; newTab?: boolean }) {
  return (
    <p className={`capture-saved ${className}`} data-testid="capture-saved">
      {SAVED_AS_YOU_TYPE} <Link prefetch={false} className="link" href="/privacy" target={newTab ? '_blank' : undefined}>Privacy policy</Link>
    </p>
  );
}
