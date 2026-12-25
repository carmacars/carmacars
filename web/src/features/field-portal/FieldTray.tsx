'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ANGLES, angleLabel } from '@/features/handover/angles';
import { trayAssign } from '@/server/actions/self-handover';

// 7591 (REQ-953): the photos taken on the Camera tab with no booking chosen. Tick some, choose the booking and the stage, and
// they are on that booking. Field staff see it on the Camera tab, Fleet and Admins on Check-ins and check-outs.
export interface Tray { total: number; rows: Array<{ id: string; url: string; taken: string; by: string | null; angle: string | null }> }

export function FieldTray({ tray, bookings }: { tray: Tray; bookings: Array<{ number: string; label: string }> }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [booking, setBooking] = useState('');
  const [typed, setTyped] = useState('');
  const [kind, setKind] = useState<'pickup' | 'return'>('pickup');
  const [angle, setAngle] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const chosen = picked.filter((id) => tray.rows.some((r) => r.id === id));
  const number = (typed.trim() || booking).toUpperCase();
  const assign = () => start(async () => {
    setMsg(null);
    const r = await trayAssign({ ids: chosen, booking: number, kind, angle });
    setMsg(r.ok ? { ok: true, text: `${r.data.done} on ${number}, ${kind === 'pickup' ? 'check-in' : 'check-out'}${r.data.on_report ? '.' : ': added when it is saved.'}` } : { ok: false, text: r.message });
    if (r.ok) { setPicked([]); setTyped(''); setAngle(''); }
    router.refresh();
  });
  const said = msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>;
  if (!tray.rows.length) return <div className="stack" data-testid="field-tray">{said}<p className="small muted">No unsorted photos.</p></div>;
  return (
    <form className="stack" data-testid="field-tray" onSubmit={(e) => { e.preventDefault(); assign(); }}>
      {said}
      <ul className="ft-grid">{tray.rows.map((r) => (
        <li key={r.id}><label>
          <input className="vh" type="checkbox" checked={chosen.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} data-testid="tray-photo" />
          {/* eslint-disable-next-line @next/next/no-img-element -- signed private photo */}
          <img src={r.url} alt={`${r.angle ? angleLabel(r.angle) : 'Photo'}, ${r.taken}`} width={160} height={120} loading="lazy" />
          <span className="small">{r.angle ? `${angleLabel(r.angle)}, ` : ''}{r.taken}{r.by ? `, ${r.by}` : ''}</span></label></li>))}</ul>
      {tray.total > tray.rows.length && <p className="small muted">The oldest {tray.rows.length} of {tray.total}.</p>}
      {bookings.length > 0 && <div className="field"><label className="label" htmlFor="tray-booking">Booking</label>
        <select className="select" id="tray-booking" value={booking} onChange={(e) => setBooking(e.target.value)} data-testid="tray-booking">
          <option value="">Choose</option>{bookings.map((b) => <option key={b.number} value={b.number}>{b.label}</option>)}</select></div>}
      <div className="field"><label className="label" htmlFor="tray-number">{bookings.length ? 'Or its number' : 'Booking number'}</label>
        <input className="input" id="tray-number" placeholder="CC-10001" value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="tray-number" /></div>
      <fieldset className="row"><legend className="label">Stage</legend>
        {(['pickup', 'return'] as const).map((k) => <label key={k} className="check"><input type="radio" name="tray-kind" checked={kind === k} onChange={() => setKind(k)} /> {k === 'pickup' ? 'Check-in' : 'Check-out'}</label>)}</fieldset>
      <div className="field"><label className="label" htmlFor="tray-angle">What they show (optional)</label>
        <select className="select" id="tray-angle" value={angle} onChange={(e) => setAngle(e.target.value)}><option value="">Leave as tagged</option>{ANGLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <button className="btn btn--primary" type="submit" disabled={pending || !chosen.length || !number} title={!chosen.length ? 'Tap the photos first' : !number ? 'Choose the booking first' : undefined} data-testid="tray-assign">{pending ? 'Working' : chosen.length ? `Put ${chosen.length} on the booking` : 'Tap the photos to assign'}</button>
    </form>
  );
}
