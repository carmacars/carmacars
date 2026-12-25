'use client';
import { useState, useTransition } from 'react';
import { offersDo } from '@/server/actions/offers';

// REQ-882 (co-owner edit 32): a car that is not in our fleet, typed in by hand so an offer can be sent for it.
// It is NOT on our insurance until an Admin confirms coverage (an Admin To do is raised), so the warning is always shown.
export function NotInsured() {
  return <p className="alert alert--warn small" role="status" data-testid="oc-not-insured"><span><b>Not on our insurance.</b> This car is not in our fleet. An Admin confirms the insurance before any pickup: do not hand it over until that To do is done.</span></p>;
}

export function ManualCar({ onAdded }: { onAdded: (vehicleId: string, label: string) => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ year: '', make: '', model: '', plate: '', colour: '', source: '', daily: '', notes: '' });
  const [err, setErr] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const field = (k: keyof typeof v, label: string, extra: { type?: string; hint?: string; wide?: boolean } = {}) => (
    <div className={`field adm-field${extra.wide ? ' adm-field--wide' : ''}`}>
      <label className="label" htmlFor={`mc-${k}`}>{label}</label>
      <input className="input" id={`mc-${k}`} type={extra.type ?? 'text'} value={v[k]} onChange={set(k)} data-testid={`mc-${k}`} />
      {extra.hint && <p className="hint">{extra.hint}</p>}
    </div>
  );
  const save = () => run(async () => {
    setErr(null);
    const cents = Math.round(Number(v.daily) * 100);
    const r = await offersDo<{ vehicle_id: string }>('manual_car_create', {
      year: v.year, make: v.make, model: v.model, plate: v.plate, colour: v.colour, source: v.source, notes: v.notes, daily_rate_cents: Number.isFinite(cents) && cents > 0 ? cents : null,
    });
    if (!r.ok) { setErr(r.message); return; }
    await onAdded(r.data.vehicle_id, [v.year, v.make, v.model, v.plate && `, ${v.plate}`].filter(Boolean).join(' ').replace(' ,', ','));
    setOpen(false);
    setV({ year: '', make: '', model: '', plate: '', colour: '', source: '', daily: '', notes: '' });
  });
  if (!open) return <p><button className="btn btn--quiet btn--sm" type="button" onClick={() => setOpen(true)} data-testid="mc-open">The car is not in our fleet: add it</button></p>;
  return (
    <div className="stack" data-testid="mc-form">
      <NotInsured />
      <div className="adm-fields">
        {field('year', 'Year', { type: 'number' })}
        {field('make', 'Make')}
        {field('model', 'Model')}
        {field('plate', 'Plate')}
        {field('colour', 'Colour')}
        {field('daily', 'Daily price (dollars)', { type: 'number' })}
        {field('source', 'Who owns it, or where it comes from', { wide: true })}
        {field('notes', 'Notes', { wide: true })}
      </div>
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <p className="row">
        <button className="btn btn--sm" type="button" disabled={pending} onClick={save} data-testid="mc-save">{pending ? 'Adding' : 'Add the car'}</button>
        <button className="btn btn--quiet btn--sm" type="button" onClick={() => setOpen(false)}>Cancel</button>
      </p>
    </div>
  );
}
