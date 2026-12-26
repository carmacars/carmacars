'use client';
import { useState } from 'react';
import { sendPhotos, useOutbox } from '@/features/uploads/outbox';
import { photoGroup } from './PhotoPicker';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import type { PickedPhoto, PhotoScope } from './angles';
import { AngleOutline } from './AngleOutline';
import { STANDARD_STEPS, type GuidedStep } from './steps';
import { useBackCamera } from './useBackCamera';

// 6416 (REQ-955, the co-owner doc 2 edit 35): the guided check-in. One step at a time: what to photograph and where to stand, the
// camera opens in the page with the outline to line up with (7591), the photo is saved to the booking (never the camera roll),
// and the next step shows. A step can be skipped with a reason. The photos join the same list as the picker's, so everything
// after (readings, signatures) is unchanged. The steps are the Admin's (Settings > Program > Fleet and staff) or the standard
// list. No camera in the page (blocked, an old browser): the phone's own camera takes the photo.
export function GuidedShots({ scope, id, photos, pickerId, onSkips, steps = STANDARD_STEPS, testId = 'guided' }: {
  scope: PhotoScope; id: string; photos: PickedPhoto[]; pickerId: string; onSkips?: (s: string) => void; steps?: readonly GuidedStep[]; testId?: string;
}) {
  const [i, setI] = useState(0);
  const box = useOutbox();
  const [err, setErr] = useState<string | null>(null);
  const [skips, setSkips] = useState<Record<string, string>>({});
  const [why, setWhy] = useState('');
  const { video, on, problem: blocked, open, stop, grab } = useBackCamera();
  const nameOf = (k: string) => steps.find((s) => s.key === k)?.label ?? k;
  const step = steps[i];
  if (!step) return (
    <div className="stack" data-testid={`${testId}-end`}>
      <p><b>All steps done.</b> {photos.length} photo{photos.length === 1 ? '' : 's'} saved{Object.keys(skips).length ? `; skipped: ${Object.keys(skips).map(nameOf).join(', ')}` : ''}.</p>
      <button className="btn btn--ghost btn--sm" type="button" onClick={() => setI(0)}>Go back to the first step</button>
    </div>);
  const group = photoGroup(scope, id, pickerId);
  const sending = box.group(group).some((j) => j.args.angle === step.key && j.state !== 'done');
  const have = sending || photos.some((p) => p.angle === step.key);
  const go = (n: number) => { setErr(null); setI(n); if (n >= steps.length) stop(); };
  // Next is there at once: the photo sends behind the person, into the same list as the picker's
  async function save(make: () => Promise<Blob | null>) {
    setErr(null);
    const blob = await make().catch(() => null);
    if (!blob) { setErr('The camera is still starting. Try again.'); return; }
    sendPhotos(group, [new File([blob], `${step!.label}.jpg`, { type: blob.type || 'image/jpeg' })], '/api/handover-photo', { scope, id, angle: step!.key });
  }
  const skip = () => {
    if (why.trim().length < 3) { setErr('Say why you skip this one (a few words).'); return; }
    const next = { ...skips, [step.key]: why.trim() }; setSkips(next); setWhy('');
    onSkips?.(Object.entries(next).map(([k, v]) => `${nameOf(k)} skipped: ${v}`).join('; '));
    go(i + 1);
  };
  const shoot = have ? 'btn btn--ghost' : 'btn btn--primary';
  return (
    <section className="stack" data-testid={testId} aria-label="Guided photos">
      <p className="small muted" data-testid={`${testId}-count`}>Step {i + 1} of {steps.length}, {steps.length - i - 1} left</p>
      <h3 className="d4">{step.label}</h3>
      {step.how && <p>{step.how}</p>}
      {on ? <>
        <div className="cam-view"><video ref={video} playsInline muted aria-label="Camera" /><AngleOutline outline={step.outline} /></div>
        <div className="row"><button className={shoot} type="button" onClick={() => void save(grab)} data-testid={`${testId}-shoot`}>{have ? 'Take it again' : 'Take photo'}</button>
          <button className="btn btn--quiet" type="button" onClick={stop}>Close the camera</button></div>
      </> : <button className={shoot} type="button" onClick={() => void open()} data-testid={`${testId}-open`}>Open the camera</button>}
      {blocked && <p className="alert alert--warn" role="status"><span>{blocked}</span></p>}
      {!on && <label className="btn btn--quiet btn--sm" htmlFor={`${testId}-cam`}>Use the phone&apos;s own camera
        <input className="vh" id={`${testId}-cam`} type="file" accept={PHOTO_ACCEPT} capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) void save(async () => f); e.target.value = ''; }} data-testid={`${testId}-input`} /></label>}
      {have && <p className="small" role="status">{sending ? 'Sending.' : 'Saved.'} Check it is sharp and shows everything; take it again if not.</p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <div className="row">
        <button className="btn btn--ghost btn--sm" type="button" disabled={i === 0} onClick={() => go(i - 1)}>Back</button>
        <button className="btn btn--primary btn--sm" type="button" disabled={!have} onClick={() => go(i + 1)} data-testid={`${testId}-next`}>Next</button>
      </div>
      {!have && <div className="field"><label className="label" htmlFor={`${testId}-why`}>Cannot take this one? Say why</label>
        <input className="input" id={`${testId}-why`} value={why} onChange={(e) => setWhy(e.target.value)} />
        <button className="btn btn--quiet btn--sm" type="button" onClick={skip} data-testid={`${testId}-skip`}>Skip this step</button></div>}
    </section>
  );
}
