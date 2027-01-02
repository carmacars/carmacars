'use client';
import { DateInput } from '@/components/DateInput';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { meetingAct } from '@/server/actions/meetings';
import { leadAct } from '@/server/actions/sales-leads';
import { instantOfTorontoInput } from '@/lib/dates';
import { Card, t } from '@/features/admin/ui';
import { TRANSFER_METHODS, type OwnerSteps } from './model';
import { stop } from '@/lib/clock';

// REQ-692 (Dec 4): an owner lead's three steps. Sales asks the owner by text, or enters what the owner said on the call.
const STEPS: Array<['meeting' | 'dropoff' | 'transfer', string, string]> = [
  ['meeting', 'Book a meeting', 'Ask for a day and time, or enter the time you agreed.'],
  ['dropoff', 'Set the car drop-off', 'Ask when and where, or enter the time and place.'],
  ['transfer', 'Pick the transfer method', 'Ask the owner to choose, or enter the method they chose.']
];
const stateOf = (k: 'meeting' | 'dropoff' | 'transfer', s: OwnerSteps): string | null => {
  const e = s[k];
  if (!e) return null;
  if (k === 'transfer' && e.method) return TRANSFER_METHODS.find(([v]) => v === e.method)?.[1] ?? e.method;
  // REQ-787: a meeting booked in Meetings (by Sales, or by the owner on their booking page), or cancelled there
  if (k === 'meeting' && e.cancelled_at) return `Cancelled ${stop(t(e.cancelled_at))}`;
  if (k === 'meeting' && e.at && e.meeting_id) return `${t(e.at)}, ${e.mode === 'phone' ? 'phone call' : 'video call'}. Everyone has the calendar invite.`;
  if (k === 'meeting' && e.link_sent_at && !e.at) return `Booking page emailed ${stop(t(e.link_sent_at))} Waiting for the owner to pick a time.`;
  if (e.at) return `${t(e.at)}${e.place ? `, ${e.place}` : ''}`;
  return e.asked_at ? `Asked by text ${stop(t(e.asked_at))} Waiting for the answer.` : null;
};

export function OwnerLeadSteps({ lead, steps, portal = '/staff' }: { lead: string; steps: OwnerSteps; portal?: '/admin' | '/staff' }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState<{ at: string; place: string; method: string }>({ at: '', place: '', method: 'transfer' });
  const [page, setPage] = useState<string | null>(null);
  // REQ-787: the owner's own booking page, by a branded email; the address also comes back to paste in a text
  const sendPage = () => start(async () => {
    const r = await meetingAct<{ url: string }>('meeting_lead_link', { lead });
    setMsg(r.ok ? { ok: true, text: 'Booking page emailed to the owner.' } : { ok: false, text: r.message });
    if (r.ok) { setPage(r.data.url); router.refresh(); }
  });
  const run = (step: string, mode: 'ask' | 'enter') => start(async () => {
    const p: Record<string, unknown> = { lead, step, mode };
    if (mode === 'enter') {
      if (step !== 'transfer') p.at = instantOfTorontoInput(f.at) ?? '';
      if (step === 'dropoff') p.place = f.place;
      if (step === 'transfer') p.method = f.method;
    }
    const r = await leadAct('lead_owner_step', p);
    setMsg(r.ok ? { ok: true, text: mode === 'ask' ? 'Text sent to the owner.' : 'Saved.' } : { ok: false, text: r.message });
    if (r.ok) { setOpen(null); router.refresh(); }
  });
  return (
    <Card title="Owner steps" testId="owner-lead-steps">
      <ol className="stack small" style={{ margin: 0, paddingLeft: 'var(--s-4)' }}>
        {STEPS.map(([k, title, help]) => {
          const st = stateOf(k, steps);
          return (
            <li key={k} data-testid={`owner-step-${k}`}>
              <b>{title}.</b> <span className="muted">{help}</span>
              {st && <p className="small" style={{ margin: 'var(--s-1) 0' }} data-testid={`owner-step-${k}-state`}>{st}</p>}
              <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', marginTop: 'var(--s-1)' }}>
                {k === 'meeting' && <Link prefetch={false} className="btn btn--primary btn--sm" href={`${portal}/meetings?lead=${lead}`} data-testid="owner-step-meeting-book">Book in Meetings</Link>}
                {k === 'meeting' && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={sendPage} data-testid="owner-step-meeting-page">Email the booking page</button>}
                <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run(k, 'ask')} data-testid={`owner-step-${k}-ask`}>Ask by text</button>
                <button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={() => setOpen(open === k ? null : k)} data-testid={`owner-step-${k}-enter`}>Enter it myself</button>
              </div>
              {k === 'meeting' && page && <p className="small" style={{ margin: 'var(--s-1) 0', wordBreak: 'break-all' }} data-testid="owner-step-meeting-url">The owner&apos;s page: {page}</p>}
              {open === k && (
                <div className="stack" style={{ gap: 'var(--s-2)', marginTop: 'var(--s-2)' }}>
                  {k !== 'transfer' && <label className="field small">Day and time<DateInput type="datetime-local" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></label>}
                  {k === 'dropoff' && <label className="field small">Place<input className="input" type="text" maxLength={200} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></label>}
                  {k === 'transfer' && <label className="field small">Method<select className="select" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{TRANSFER_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
                  <div><button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={() => run(k, 'enter')} data-testid={`owner-step-${k}-save`}>Save</button></div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {msg && <p className={`small ${msg.ok ? '' : 'error'}`} role="status">{msg.text}</p>}
    </Card>
  );
}
