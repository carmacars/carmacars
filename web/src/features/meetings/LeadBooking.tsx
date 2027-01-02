'use client';
import { useState, useTransition } from 'react';
import { WhyDisabled } from '@/components/WhyDisabled';
import { useRouter } from 'next/navigation';
import { SlotPicker } from './SlotPicker';

// REQ-787 (6040): an owner lead books, moves or cancels their call on their own page (/meet/<token>). The server checks
// the time is still free; nothing here shows a staff email address or phone number (REQ-613).
const WORDS: Record<string, string> = {
  taken: 'That time was just taken. Pick another one.',
  phone: 'Enter a Canadian or US phone number so we can call you.',
  too_many: 'Too many changes in a short time. Wait a few minutes and try again.',
  closed: 'This booking page is closed. Reply to our email and we will help.',
  not_found: 'This booking page is not valid any more. Use the link in our newest email.',
  none: 'There is no call to cancel.',
};

export function LeadBooking({ token, slots, hasPhone, current }: { token: string; slots: string[]; hasPhone: boolean; current: { mode: 'video' | 'phone' } | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<'video' | 'phone'>(current?.mode ?? 'video');
  const [at, setAt] = useState('');
  const [phone, setPhone] = useState('');
  const [reason, setReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const post = (body: Record<string, unknown>, ok: string) => start(async () => {
    setMsg(null);
    const r = await fetch('/api/meet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
    const v = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (v.ok) { setMsg({ ok: true, text: ok }); setAt(''); setCancelOpen(false); router.refresh(); }
    else setMsg({ ok: false, text: WORDS[v.error ?? ''] ?? 'Something went wrong. Try again.' });
  });
  return (
    <div className="stack" data-testid="meet-booking">
      <fieldset className="stack small" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small"><b>How would you like to talk?</b></legend>
        <label className="radio small"><input type="radio" name="meet-mode" checked={mode === 'video'} onChange={() => setMode('video')} data-testid="meet-mode-video" /><span>Video call in your browser (you can share your screen)</span></label>
        <label className="radio small"><input type="radio" name="meet-mode" checked={mode === 'phone'} onChange={() => setMode('phone')} data-testid="meet-mode-phone" /><span>Phone call: we call you</span></label>
      </fieldset>
      {mode === 'phone' && !hasPhone && (
        <label className="field small">Your phone number<input className="input" type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} data-testid="meet-phone" /></label>
      )}
      <SlotPicker slots={slots} value={at} onPick={setAt} testId="meet-slots" none="No available times in the next days. Reply to our email and we will find one." />
      <div><button type="button" className="btn btn--primary" aria-describedby="meet-why" disabled={pending || !at} onClick={() => post({ action: 'book', starts_at: at, mode, phone }, current ? 'Moved. The new time is in your email, with the updated calendar invite.' : 'Booked. The calendar invite is in your email.')} data-testid="meet-book">
        {current ? 'Move my call to this time' : 'Book this time'}</button><WhyDisabled id="meet-why" why={!at && 'Pick a time first.'} /></div>
      {current && (
        <div className="stack" style={{ gap: 'var(--s-2)' }}>
          <div><button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={() => setCancelOpen(!cancelOpen)} data-testid="meet-cancel">Cancel my call</button></div>
          {cancelOpen && <>
            <label className="field small">Why (optional)<input className="input" type="text" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            <div><button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={() => post({ action: 'cancel', reason }, 'Your call is cancelled. You can book a new time here any time.')} data-testid="meet-cancel-yes">Yes, cancel it</button></div>
          </>}
        </div>
      )}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role="status" data-testid="meet-msg"><span>{msg.text}</span></p>}
    </div>
  );
}
