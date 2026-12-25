'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { handoverBookingId } from '@/server/actions/self-handover';
import { uploads, useCameraShots } from '@/features/field/queue';
import { ANGLES, angleLabel, type PickedPhoto } from '@/features/handover/angles';
import { HandoverOneScreen } from '@/features/handover/HandoverOneScreen';
import { useBackCamera } from '@/features/handover/useBackCamera';

// 6416 (REQ-953, co-owner doc 2 edit 9): the Camera tab. The rear camera stays open for several shots; each photo is saved to the
// portal (never the phone's camera roll) and tagged with the booking and the stage chosen before shooting. "Finish" opens that
// booking's check-in or check-out with the photos already on it. 7591: every shot goes through the field queue
// (features/field/queue.ts): kept on this phone until it is sent, through a reload, and sent when the signal is back. With no
// booking chosen it goes to the Unsorted tray (FieldTray).
type Target = { id: string; number: string; label: string };
const STAGES: Array<[string, string]> = [['', 'Any (tag it later)'], ...ANGLES.map(([k, l]) => [k, l] as [string, string]), ['dashboard', 'Dashboard (odometer and fuel)']];

export function CameraTab({ bookings }: { bookings: Target[] }) {
  const router = useRouter();
  const [target, setTarget] = useState<Target | null>(bookings[0] ?? null);
  const [other, setOther] = useState('');
  const [stage, setStage] = useState('');
  const [kind, setKind] = useState<'pickup' | 'return'>('pickup');
  const [finish, setFinish] = useState<{ target: Target; kind: 'pickup' | 'return'; ids: string[]; photos: PickedPhoto[] } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [taken, setTaken] = useState(0);
  const { video, on, problem: blocked, open, stop, grab } = useBackCamera();
  const shots = useCameraShots();

  const waiting = shots.filter((s) => !s.sent);
  const refused = waiting.filter((s) => s.state === 'failed' && !/network|connection|server/i.test(s.error ?? ''));
  const ready = target ? shots.filter((s) => s.sent && s.camera!.booking === target.id && s.camera!.kind === kind) : [];
  // photos left from before for another booking or stage: one tap brings them back
  const left = [...new Map(shots.filter((s) => s.sent && !ready.includes(s)).map((s) => [`${s.camera!.booking}:${s.camera!.kind}`, s.camera!])).values()];

  // the tray's count follows the shots that went to it
  const loose = waiting.filter((s) => !s.camera!.booking).length;
  const before = useRef(loose);
  useEffect(() => { if (loose < before.current) router.refresh(); before.current = loose; }, [loose, router]);

  async function shoot() {
    const blob = await grab();
    if (!blob || !uploads.me) return;
    setTaken((n) => n + 1);
    await uploads.add({ job: 'camera', seq: Date.now(), shot: stage, mode: 'photo', blob, taken_at: new Date().toISOString(),
      camera: { by: uploads.me, booking: target?.id ?? null, number: target?.number ?? null, kind } });
  }
  async function pickOther() {
    const n = other.trim().toUpperCase();
    if (!n) return;
    const r = await handoverBookingId(n).catch(() => ({ ok: false as const, message: 'No connection. Choose No booking yet and assign the photos later.' }));
    if (!r.ok) { setNote(r.message); return; }
    setTarget({ id: r.data.id, number: n, label: n }); setNote(null);
  }

  if (finish) return (
    <div className="stack" data-testid="camera-finish">
      <h2 className="d4">{finish.kind === 'pickup' ? 'Check-in' : 'Check-out'} {finish.target.number}: {finish.photos.length} photos added</h2>
      <HandoverOneScreen booking={finish.target.id} number={finish.target.number} kind={finish.kind} who="staff" refresh={['/staff/field']} initialPhotos={finish.photos} onSaved={() => finish.ids.forEach((id) => uploads.drop(id))} />
      <button className="btn btn--quiet btn--sm" type="button" onClick={() => setFinish(null)}>Back to the camera</button>
    </div>);
  return (
    <div className="stack" data-testid="camera-tab">
      <div className="field"><label className="label" htmlFor="cam-booking">Booking</label>
        <select className="select" id="cam-booking" value={target?.id ?? ''} onChange={(e) => setTarget(bookings.find((b) => b.id === e.target.value) ?? (e.target.value ? target : null))} data-testid="cam-booking">
          <option value="">No booking yet (goes to Unsorted)</option>
          {target && !bookings.some((b) => b.id === target.id) && <option value={target.id}>{target.label}</option>}
          {bookings.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
        <div className="row"><input className="input" placeholder="Another booking number, CC-10001" value={other} onChange={(e) => setOther(e.target.value)} aria-label="Another booking number" />
          <button className="btn btn--ghost btn--sm" type="button" onClick={() => void pickOther()}>Use it</button></div></div>
      <div className="field"><label className="label" htmlFor="cam-stage">What the next photos show</label>
        <select className="select" id="cam-stage" value={stage} onChange={(e) => setStage(e.target.value)} data-testid="cam-stage">{STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {target && <fieldset className="row"><legend className="label">Photos are for</legend>
        {(['pickup', 'return'] as const).map((k) => <label key={k} className="check"><input type="radio" name="cam-kind" checked={kind === k} onChange={() => setKind(k)} /> {k === 'pickup' ? 'Check-in (pickup)' : 'Check-out (return)'}</label>)}</fieldset>}
      {on ? <>
        <div className="cam-view"><video ref={video} playsInline muted aria-label="Camera" /></div>
        <div className="row"><button className="btn btn--primary" type="button" onClick={() => void shoot()} data-testid="cam-shoot">Take photo ({taken})</button>
          <button className="btn btn--ghost" type="button" onClick={stop} data-testid="cam-done">Done</button></div>
      </> : <button className={ready.length ? 'btn btn--ghost' : 'btn btn--primary'} type="button" onClick={() => { setTaken(0); void open(); }} data-testid="cam-open">Open the camera</button>}
      {(note ?? blocked) && <p className="alert alert--error" role="alert"><span>{note ?? blocked}</span></p>}
      {(waiting.length > 0 || ready.length > 0) && <p className="small" role="status" data-testid="cam-count">{[target ? `${ready.length} uploaded for ${target.number}` : '', waiting.length ? `${waiting.length} kept on this phone until sent` : ''].filter(Boolean).join(', ')}.</p>}
      {refused.length > 0 && <ul className="ho-photos">{refused.map((s) => <li key={s.id}><span className="small">{s.shot ? angleLabel(s.shot) : 'Photo'}: {s.error}</span>
        <button className="btn btn--quiet btn--sm" type="button" onClick={() => uploads.drop(s.id)}>Remove</button></li>)}</ul>}
      {left.map((c) => <button key={`${c.booking}:${c.kind}`} className="btn btn--quiet btn--sm" type="button" data-testid="cam-left"
        onClick={() => { setTarget({ id: c.booking!, number: c.number ?? '', label: c.number ?? '' }); setKind(c.kind); }}>Not finished: {c.number}, {c.kind === 'pickup' ? 'check-in' : 'check-out'}</button>)}
      {target && ready.length > 0 && !on && <button className="btn btn--primary" type="button" data-testid="cam-finish"
        onClick={() => setFinish({ target, kind, ids: ready.map((s) => s.id), photos: ready.map((s, i) => ({ ...s.sent!, angle: s.shot || null, name: `Camera ${i + 1}` })) })}>Finish the {kind === 'pickup' ? 'check-in' : 'check-out'} with these photos</button>}
    </div>
  );
}
