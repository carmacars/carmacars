'use client';
import { useEffect, useRef, useState } from 'react';
import { handoverBookingId } from '@/server/actions/self-handover';
import { ANGLES, type PickedPhoto } from '@/features/handover/angles';
import { HandoverOneScreen } from '@/features/handover/HandoverOneScreen';

// 6416 (REQ-953, Mahad doc 2 edit 9): the Camera tab. The rear camera stays open for several shots; each photo is saved to the
// portal (never the phone's camera roll), uploaded in the background with retries, and tagged with the booking and the stage
// chosen before shooting. "Finish" opens that booking's check-in or check-out with the photos already on it.
type Shot = { id: number; url: string; angle: string; state: 'waiting' | 'uploaded'; photo?: PickedPhoto };
type Target = { id: string; number: string; label: string };
const STAGES: Array<[string, string]> = [['', 'Any (tag it later)'], ...ANGLES.map(([k, l]) => [k, l] as [string, string]), ['dashboard', 'Dashboard (odometer and fuel)']];

export function CameraTab({ bookings }: { bookings: Target[] }) {
  const [target, setTarget] = useState<Target | null>(bookings[0] ?? null);
  const [other, setOther] = useState('');
  const [stage, setStage] = useState('');
  const [kind, setKind] = useState<'pickup' | 'return'>('pickup');
  const [on, setOn] = useState(false);
  const [shots, setShots] = useState<Shot[]>([]);
  const [finish, setFinish] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const seq = useRef(0);
  const stageRef = useRef(stage);
  const targetRef = useRef(target);
  useEffect(() => { stageRef.current = stage; targetRef.current = target; }, [stage, target]);

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setOn(false); };
  useEffect(() => () => { stream.current?.getTracks().forEach((t) => t.stop()); }, []);

  async function open() {
    setNote(null);
    if (!navigator.mediaDevices?.getUserMedia) { setNote('This browser has no camera access here. Use Upload many photos instead.'); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } }, audio: false });
      stream.current = s; setOn(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => undefined); } });
    } catch { setNote('The camera is blocked. Allow it for this site in the browser, then press Open the camera again.'); }
  }

  async function upload(id: number, blob: Blob, angle: string, t: Target) {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const fd = new FormData();
        fd.append('file', blob, 'photo.jpg'); fd.append('scope', 'one-screen'); fd.append('id', t.id);
        const r = await fetch('/api/handover-photo', { method: 'POST', body: fd });
        const j = (await r.json().catch(() => ({}))) as { ok?: boolean; bucket?: string; path?: string };
        if (j.ok && j.path) { setShots((c) => c.map((x) => (x.id === id ? { ...x, state: 'uploaded', photo: { bucket: j.bucket ?? 'condition-photos', path: j.path!, angle: angle || null, name: `Camera ${id + 1}` } } : x))); return; }
      } catch { /* weak signal: try again */ }
      await new Promise((res) => setTimeout(res, Math.min(30000, 1500 * 2 ** attempt)));
    }
  }

  function shoot() {
    const v = video.current; const t = targetRef.current;
    if (!v || !v.videoWidth) return;
    if (!t) { setNote('Choose the booking first.'); return; }
    const c = document.createElement('canvas');
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    const id = seq.current++; const angle = stageRef.current;
    c.toBlob((blob) => {
      if (!blob) return;
      setShots((cur) => [...cur, { id, url: URL.createObjectURL(blob), angle, state: 'waiting' }]);
      void upload(id, blob, angle, t);
    }, 'image/jpeg', 0.85);
  }

  async function pickOther() {
    const n = other.trim().toUpperCase();
    if (!n) return;
    const r = await handoverBookingId(n);
    if (!r.ok) { setNote(r.message); return; }
    setTarget({ id: r.data.id, number: n, label: n }); setNote(null);
  }

  const done = shots.filter((s) => s.state === 'uploaded');
  const waiting = shots.length - done.length;
  if (finish && target) return (
    <div className="stack" data-testid="camera-finish">
      <h2 className="d4">{kind === 'pickup' ? 'Check-in' : 'Check-out'} {target.number}: {done.length} photos added</h2>
      <HandoverOneScreen booking={target.id} number={target.number} kind={kind} who="staff" refresh={['/staff/field']} initialPhotos={done.map((s) => s.photo!)} />
    </div>);
  return (
    <div className="stack" data-testid="camera-tab">
      <div className="field"><label className="label" htmlFor="cam-booking">Booking</label>
        <select className="select" id="cam-booking" value={target?.id ?? ''} onChange={(e) => setTarget(bookings.find((b) => b.id === e.target.value) ?? target)} data-testid="cam-booking">
          {target && !bookings.some((b) => b.id === target.id) && <option value={target.id}>{target.label}</option>}
          {bookings.length === 0 && !target && <option value="">None on your list: type a number below</option>}
          {bookings.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
        <div className="row"><input className="input" placeholder="Another booking number, CC-10001" value={other} onChange={(e) => setOther(e.target.value)} aria-label="Another booking number" />
          <button className="btn btn--ghost btn--sm" type="button" onClick={() => void pickOther()}>Use it</button></div></div>
      <div className="field"><label className="label" htmlFor="cam-stage">What the next photos show</label>
        <select className="select" id="cam-stage" value={stage} onChange={(e) => setStage(e.target.value)} data-testid="cam-stage">{STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <fieldset className="row"><legend className="label">Photos are for</legend>
        {(['pickup', 'return'] as const).map((k) => <label key={k} className="check"><input type="radio" name="cam-kind" checked={kind === k} onChange={() => setKind(k)} /> {k === 'pickup' ? 'Check-in (pickup)' : 'Check-out (return)'}</label>)}</fieldset>
      {on ? <>
        <video ref={video} className="cam-video" playsInline muted aria-label="Camera" style={{ width: '100%', borderRadius: 'var(--r-2)', background: 'var(--black)' }} />
        <div className="row"><button className="btn btn--primary" type="button" onClick={shoot} data-testid="cam-shoot">Take photo ({shots.length})</button>
          <button className="btn btn--ghost" type="button" onClick={stop} data-testid="cam-done">Done</button></div>
      </> : <button className="btn btn--primary" type="button" onClick={() => void open()} data-testid="cam-open">Open the camera</button>}
      {note && <p className="alert alert--error" role="alert"><span>{note}</span></p>}
      {shots.length > 0 && <>
        <p className="small" role="status" data-testid="cam-count">{done.length} uploaded{waiting ? `, ${waiting} waiting for signal` : ''}.</p>
        <ul className="ho-photos">{shots.map((s) => <li key={s.id}><span className="small">{s.angle ? ANGLES.find(([k]) => k === s.angle)?.[1] ?? s.angle : 'Untagged'} · {s.state === 'uploaded' ? 'uploaded' : 'waiting'}</span></li>)}</ul>
        <button className="btn btn--primary" type="button" disabled={!done.length || !target} onClick={() => { stop(); setFinish(true); }} data-testid="cam-finish">Finish the {kind === 'pickup' ? 'check-in' : 'check-out'} with these photos</button>
      </>}
    </div>
  );
}
