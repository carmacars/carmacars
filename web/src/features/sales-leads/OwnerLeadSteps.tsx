'use client';
import { DateInput } from '@/components/DateInput';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { leadAct } from '@/server/actions/sales-leads';
import { Card, t } from '@/features/admin/ui';
import { TRANSFER_METHODS, type OwnerSteps } from './model';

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
  if (e.at) return `${t(e.at)}${e.place ? `, ${e.place}` : ''}`;
  return e.asked_at ? `Asked by text ${t(e.asked_at)}. Waiting for the answer.` : null;
};

export function OwnerLeadSteps({ lead, steps }: { lead: string; steps: OwnerSteps }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState<{ at: string; place: string; method: string }>({ at: '', place: '', method: 'transfer' });
  const run = (step: string, mode: 'ask' | 'enter') => start(async () => {
    const p: Record<string, unknown> = { lead, step, mode };
    if (mode === 'enter') {
      if (step !== 'transfer') p.at = f.at ? new Date(f.at).toISOString() : '';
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
                <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => run(k, 'ask')} data-testid={`owner-step-${k}-ask`}>Ask by text</button>
                <button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={() => setOpen(open === k ? null : k)} data-testid={`owner-step-${k}-enter`}>Enter it myself</button>
              </div>
              {open === k && (
                <div className="stack" style={{ gap: 'var(--s-2)', marginTop: 'var(--s-2)' }}>
                  {k !== 'transfer' && <label className="stack small">Day and time<DateInput type="datetime-local" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></label>}
                  {k === 'dropoff' && <label className="stack small">Place<input type="text" maxLength={200} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></label>}
                  {k === 'transfer' && <label className="stack small">Method<select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{TRANSFER_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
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
