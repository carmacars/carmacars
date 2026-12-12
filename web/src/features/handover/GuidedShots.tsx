'use client';
import { useState } from 'react';
import { toStandardImage } from '@/features/uploads/standard-image';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { ANGLES, angleLabel, type PickedPhoto, type PhotoScope } from './angles';

// 6416 (REQ-955, Mahad doc 2 edit 35): the guided check-in. One step at a time: what to photograph and where to stand, the
// camera opens, the photo is saved to the booking (never the camera roll), and the next step shows. A step can be skipped with a
// reason. The photos join the same list as the picker's, so everything after (readings, signatures) is unchanged.
const HOW: Record<string, string> = {
  front: 'Stand about 3 steps in front of the car. The whole front, plate in view.', front_left: 'Stand at the front left corner so the front and the driver side show.',
  left: 'Stand back from the driver side. The whole side, both wheels.', rear_left: 'The rear left corner: the back and the driver side.',
  rear: 'Stand behind the car. The whole back, plate in view.', rear_right: 'The rear right corner: the back and the passenger side.',
  right: 'Stand back from the passenger side. The whole side, both wheels.', front_right: 'The front right corner: the front and the passenger side.',
  wheels: 'Each wheel in turn, close enough to see the rim and the tire.', interior_front: 'The front seats and the dashboard from the open door.',
  interior_rear: 'The back seats from the open rear door.', odometer: 'The dashboard with the car on: the odometer.', fuel: 'The fuel gauge or battery level.',
  trunk: 'The open trunk, empty or as it is.', damage: 'Any scratch, dent or crack, close up. Skip if there is none.'
};
const ORDER = ['front', 'front_left', 'left', 'rear_left', 'rear', 'rear_right', 'right', 'front_right', 'wheels', 'interior_front', 'interior_rear', 'odometer', 'fuel', 'trunk', 'damage'];

export function GuidedShots({ scope, id, photos, onChange, onSkips, testId = 'guided' }: {
  scope: PhotoScope; id: string; photos: PickedPhoto[]; onChange: (p: PickedPhoto[]) => void; onSkips?: (s: string) => void; testId?: string;
}) {
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [skips, setSkips] = useState<Record<string, string>>({});
  const [why, setWhy] = useState('');
  const keys = ORDER.filter((k) => ANGLES.some(([a]) => a === k));
  const step = keys[i];
  if (!step) return (
    <div className="stack" data-testid={`${testId}-end`}>
      <p><b>All steps done.</b> {photos.length} photo{photos.length === 1 ? '' : 's'} saved{Object.keys(skips).length ? `; skipped: ${Object.keys(skips).map((k) => angleLabel(k)).join(', ')}` : ''}.</p>
      <button className="btn btn--ghost btn--sm" type="button" onClick={() => setI(0)}>Go back to the first step</button>
    </div>);
  const have = photos.filter((p) => p.angle === step);
  async function take(f: File | undefined) {
    if (!f) return;
    setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      fd.append('file', await toStandardImage(f), 'photo.jpg'); fd.append('scope', scope); fd.append('id', id);
      const r = await fetch('/api/handover-photo', { method: 'POST', body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; bucket?: string; path?: string; message?: string };
      if (!j.ok || !j.path) throw new Error(j.message ?? 'The photo could not be saved. Try again.');
      onChange([...photos, { bucket: j.bucket ?? 'condition-photos', path: j.path, angle: step!, name: angleLabel(step) }]);
    } catch (e) { setErr(e instanceof Error ? e.message : 'The photo could not be saved. Try again.'); }
    setBusy(false);
  }
  const skip = () => {
    if (why.trim().length < 3) { setErr('Say why you skip this one (a few words).'); return; }
    const next = { ...skips, [step]: why.trim() }; setSkips(next); setWhy(''); setErr(null);
    onSkips?.(Object.entries(next).map(([k, v]) => `${angleLabel(k)} skipped: ${v}`).join('; '));
    setI(i + 1);
  };
  return (
    <section className="stack" data-testid={testId} aria-label="Guided photos">
      <p className="small muted" data-testid={`${testId}-count`}>Step {i + 1} of {keys.length}</p>
      <h3 className="d4">{angleLabel(step)}</h3>
      <p>{HOW[step]}</p>
      <label className="btn btn--primary" htmlFor={`${testId}-cam`}>{have.length ? 'Take it again' : busy ? 'Saving' : 'Open the camera'}
        <input className="vh" id={`${testId}-cam`} type="file" accept={PHOTO_ACCEPT} capture="environment" disabled={busy} onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} data-testid={`${testId}-input`} /></label>
      {have.length > 0 && <p className="small" role="status">Saved. Check it is sharp and the whole {angleLabel(step).toLowerCase()} shows; take it again if not.</p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <div className="row">
        <button className="btn btn--ghost btn--sm" type="button" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
        <button className="btn btn--primary btn--sm" type="button" disabled={!have.length} onClick={() => setI(i + 1)} data-testid={`${testId}-next`}>Next</button>
      </div>
      {!have.length && <div className="field"><label className="label" htmlFor={`${testId}-why`}>Cannot take this one? Say why</label>
        <input className="input" id={`${testId}-why`} value={why} onChange={(e) => setWhy(e.target.value)} />
        <button className="btn btn--quiet btn--sm" type="button" onClick={skip}>Skip this step</button></div>}
    </section>
  );
}
