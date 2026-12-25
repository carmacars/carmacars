'use client';
import { useState } from 'react';
import { sendPhotos, useOutbox } from '@/features/uploads/outbox';
import { photoGroup } from './PhotoPicker';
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

export function GuidedShots({ scope, id, photos, pickerId, onSkips, testId = 'guided' }: {
  scope: PhotoScope; id: string; photos: PickedPhoto[]; pickerId: string; onSkips?: (s: string) => void; testId?: string;
}) {
  const [i, setI] = useState(0);
  const box = useOutbox();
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
  const group = photoGroup(scope, id, pickerId);
  const sending = box.group(group).filter((j) => j.args.angle === step && j.state !== 'done');
  const have = photos.filter((p) => p.angle === step);
  const taken = have.length + sending.length;
  // the camera closes and Next is there at once: the photo sends behind the person, into the same list as the picker's
  function take(f: File | undefined) {
    if (!f) return;
    setErr(null);
    sendPhotos(group, [f], '/api/handover-photo', { scope, id, angle: step! });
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
      <label className="btn btn--primary" htmlFor={`${testId}-cam`}>{taken ? 'Take it again' : 'Open the camera'}
        <input className="vh" id={`${testId}-cam`} type="file" accept={PHOTO_ACCEPT} capture="environment" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} data-testid={`${testId}-input`} /></label>
      {taken > 0 && <p className="small" role="status">{sending.length ? 'Sending.' : 'Saved.'} Check it is sharp and the whole {angleLabel(step).toLowerCase()} shows; take it again if not.</p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <div className="row">
        <button className="btn btn--ghost btn--sm" type="button" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
        <button className="btn btn--primary btn--sm" type="button" disabled={!taken} onClick={() => setI(i + 1)} data-testid={`${testId}-next`}>Next</button>
      </div>
      {!taken && <div className="field"><label className="label" htmlFor={`${testId}-why`}>Cannot take this one? Say why</label>
        <input className="input" id={`${testId}-why`} value={why} onChange={(e) => setWhy(e.target.value)} />
        <button className="btn btn--quiet btn--sm" type="button" onClick={skip}>Skip this step</button></div>}
    </section>
  );
}
