'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '@/features/bug-report/bug-report.css';
import { supportsRecording, useDictation } from '@/features/bug-report/dictate';
import { joinSpoken, speakSpot } from '@/features/bug-report/dictate-core';

// REQ-1190: one "Speak" button for every long text box in the staff and Admin portals (notes about a customer, invoice and ticket
// notes, tolls, bookings, messages), without touching each form: when a text area is focused a button shows above it, at its right edge (never under it: that is where Send is); the words
// are added to the end of what is typed, through the browser's own input event so the form's state sees them. A box opts out
// with data-voice="off" (passwords, search); short boxes (under 3 rows and under 200 characters) are left alone.
// Where a form already has its own Speak button (SpeakButton), data-voice="own" keeps this one away from it.
const eligible = (el: EventTarget | null): el is HTMLTextAreaElement => {
  if (!(el instanceof HTMLTextAreaElement) || el.readOnly || el.disabled) return false;
  const v = el.dataset.voice;
  if (v === 'off' || v === 'own' || el.closest('[data-voice-skip]')) return false;
  if (el.parentElement?.querySelector('.speak')) return false; // the box already has its own Speak button
  if (v === 'on') return true;
  return el.rows >= 3 || el.maxLength >= 200 || el.maxLength < 0;
};

function put(el: HTMLTextAreaElement, text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  set?.call(el, joinSpoken(el.value, text, el.maxLength > 0 ? el.maxLength : 4000));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function VoiceEnhancer() {
  const [box, setBox] = useState<{ el: HTMLTextAreaElement; top: number; right: number } | null>(null);
  const target = useRef<HTMLTextAreaElement | null>(null);
  const dict = useDictation((t) => { if (target.current) put(target.current, t); });
  useEffect(() => {
    if (!supportsRecording()) return;
    const place = (el: HTMLTextAreaElement) => { const at = speakSpot(el.getBoundingClientRect(), document.documentElement.clientWidth); setBox(at && { el, ...at }); };
    const onIn = (e: FocusEvent) => { if (eligible(e.target)) { if (dict.state === 'idle') target.current = e.target; place(e.target); } };
    const onOut = (e: FocusEvent) => { const next = e.relatedTarget as HTMLElement | null; if (!next?.closest?.('[data-voice-button]') && dict.state === 'idle') setBox(null); };
    const onMove = () => { if (target.current && document.activeElement === target.current) place(target.current); };
    document.addEventListener('focusin', onIn); document.addEventListener('focusout', onOut);
    window.addEventListener('scroll', onMove, true); window.addEventListener('resize', onMove);
    return () => { document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); window.removeEventListener('scroll', onMove, true); window.removeEventListener('resize', onMove); };
  }, [dict.state]);
  // REQ-1516: an open window lies over the whole page and nothing outside it can be pressed: the button goes into the window of its box
  const own = useRef<HTMLSpanElement | null>(null);
  const home = box?.el.closest<HTMLDialogElement>('dialog[open]') ?? null;
  useLayoutEffect(() => { // a window that is moved or scaled measures "fixed" from its own corner
    const b = own.current; if (!b || !box) return;
    // a panel that floats over the page (the chat) has its own height: the button stands just above it
    let up = 40; for (let n = box.el.parentElement; n; n = n.parentElement) { const c = getComputedStyle(n); if (c.position === 'fixed') { up = Math.max(up, (parseInt(c.zIndex, 10) || 0) + 1); break; } }
    b.style.zIndex = String(up);
    b.style.margin = '0'; if (!home) return;
    const r = b.getBoundingClientRect(); const x = document.documentElement.clientWidth - box.right - r.right, y = box.top - r.top;
    if (Math.abs(x) > 0.5 || Math.abs(y) > 0.5) b.style.margin = `${y}px ${-x}px 0 0`;
  }, [box, home]);
  if (!box || !document.contains(box.el)) return null;
  const button = (
    <span ref={own} data-voice-button style={{ position: 'fixed', top: box.top, right: box.right, zIndex: 40, display: 'flex', gap: '0.5rem', alignItems: 'center', maxWidth: 'calc(100vw - 1rem)' }} data-testid="voice-enhancer">
      {dict.state === 'listening'
        ? <button type="button" className="btn btn--sm br-mic br-mic--on" onClick={dict.stop} aria-pressed="true">Stop speaking</button>
        : <button type="button" className="btn btn--sm br-mic" onClick={() => { target.current = box.el; dict.start(); }} disabled={dict.state === 'transcribing'}>{dict.state === 'transcribing' ? 'Turning your voice into text…' : 'Speak instead of typing'}</button>}
      {dict.note ? <span className="small err" role="alert">{dict.note}</span> : null}
    </span>
  );
  return home ? createPortal(button, home) : button;
}
