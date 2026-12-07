'use client';
import { useState } from 'react';

// REQ-445 (5811): staff move and size the car on the studio by hand. The view is drawn again on our server from its kept
// keyed car (no image call); the approval and the place on the site stay. "Put back" returns the car to its standard place.
export async function recompose(body: Record<string, unknown>): Promise<{ ok: boolean; message?: string; queued?: boolean }> {
  const r = await fetch('/api/listing/recompose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  return (r ? await r.json().catch(() => ({ ok: false, message: 'The photo was not changed.' })) : { ok: false, message: 'No connection. Try again.' }) as { ok: boolean; message?: string; queued?: boolean };
}

export function StudioMove({ photo, label, onDone }: { photo: string; label: string; onDone: (text: string, ok: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState({ dx: 0, dy: 0, scale: 100 });
  const [busy, setBusy] = useState(false);
  const save = async (reset = false) => {
    setBusy(true);
    const r = await recompose(reset ? { photo, reset: true } : { photo, adjust: { dx: a.dx / 100, dy: a.dy / 100, scale: a.scale / 100 } });
    setBusy(false);
    onDone(r.ok ? `${label}: ${reset ? 'the car is back in its place' : 'the car is moved'}.` : r.message ?? 'The photo was not changed.', r.ok);
    if (r.ok) { setOpen(false); setA({ dx: 0, dy: 0, scale: 100 }); }
  };
  if (!open) return <button className="btn btn--ghost btn--sm" type="button" onClick={() => setOpen(true)} aria-expanded={false} data-testid={`studio-move-${photo}`}>Move the car</button>;
  const range = (k: 'dx' | 'dy' | 'scale', text: string, min: number, max: number) => (
    <label className="field small">
      <span className="label">{text}: <span className="tnum">{k === 'scale' ? `${a[k]}%` : `${a[k] > 0 ? '+' : ''}${a[k]}%`}</span></span>
      <input type="range" min={min} max={max} step={1} value={a[k]} disabled={busy} onChange={(e) => setA({ ...a, [k]: Number(e.target.value) })} data-testid={`studio-move-${k}`} />
    </label>);
  return (
    <fieldset className="ui-group stack" data-testid="studio-move-panel">
      <legend className="small"><b>Move the car</b> on the {label.toLowerCase()} view</legend>
      {range('dx', 'Left or right', -30, 30)}
      {range('dy', 'Down or up', -20, 20)}
      {range('scale', 'Size', 70, 130)}
      <span className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn btn--primary btn--sm" type="button" disabled={busy} aria-busy={busy} onClick={() => void save()} data-testid="studio-move-save">{busy ? 'Saving' : 'Save the move'}</button>
        <button className="btn btn--ghost btn--sm" type="button" disabled={busy} onClick={() => void save(true)} data-testid="studio-move-reset">Put back</button>
        <button className="btn btn--quiet btn--sm" type="button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </span>
    </fieldset>
  );
}
