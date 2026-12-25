'use client';
import { useState } from 'react';
import { toStandardImage } from '@/features/uploads/standard-image';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import type { PickedPhoto, PhotoScope } from './angles';
import { AngleOutline } from './AngleOutline';
import { STANDARD_STEPS, type GuidedStep } from './steps';
import { useBackCamera } from './useBackCamera';

// 6416 (REQ-955, co-owner doc 2 edit 35): the guided check-in. One step at a time: what to photograph and where to stand, the
// camera opens in the page with the outline to line up with (7591), the photo is saved to the booking (never the camera roll),
// and the next step shows. A step can be skipped with a reason. The photos join the same list as the picker's, so everything
// after (readings, signatures) is unchanged. The steps are the Admin's (Settings > Program > Fleet and staff) or the standard
// list. No camera in the page (blocked, an old browser): the phone's own camera takes the photo.
export function GuidedShots({ scope, id, photos, onChange, onSkips, steps = STANDARD_STEPS, testId = 'guided' }: {
  scope: PhotoScope; id: string; photos: PickedPhoto[]; onChange: (p: PickedPhoto[]) => void; onSkips?: (s: string) => void; steps?: readonly GuidedStep[]; testId?: string;
}) {
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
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
  const have = photos.some((p) => p.angle === step.key);
  const go = (n: number) => { setErr(null); setI(n); if (n >= steps.length) stop(); };
  async function save(make: () => Promise<Blob | null>) {
    setBusy(true); setErr(null);
    try {
      const blob = await make();
      if (!blob) throw new Error('The camera is still starting. Try again.');
      const fd = new FormData();
      fd.append('file', blob, 'photo.jpg'); fd.append('scope', scope); fd.append('id', id);
      const r = await fetch('/api/handover-photo', { method: 'POST', body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; bucket?: string; path?: string; message?: string };
      if (!j.ok || !j.path) throw new Error(j.message ?? 'The photo could not be saved. Try again.');
      onChange([...photos, { bucket: j.bucket ?? 'condition-photos', path: j.path, angle: step!.key, name: step!.label }]);
    } catch (e) { setErr(e instanceof Error ? e.message : 'The photo could not be saved. Try again.'); }
    setBusy(false);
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
        <div className="row"><button className={shoot} type="button" disabled={busy} onClick={() => void save(grab)} data-testid={`${testId}-shoot`}>{busy ? 'Saving' : have ? 'Take it again' : 'Take photo'}</button>
          <button className="btn btn--quiet" type="button" onClick={stop}>Close the camera</button></div>
      </> : <button className={shoot} type="button" disabled={busy} onClick={() => void open()} data-testid={`${testId}-open`}>Open the camera</button>}
      {blocked && <p className="alert alert--warn" role="status"><span>{blocked}</span></p>}
      {!on && <label className="btn btn--quiet btn--sm" htmlFor={`${testId}-cam`}>{busy ? 'Saving' : 'Use the phone\'s own camera'}
        <input className="vh" id={`${testId}-cam`} type="file" accept={PHOTO_ACCEPT} capture="environment" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void save(() => toStandardImage(f)); e.target.value = ''; }} data-testid={`${testId}-input`} /></label>}
      {have && <p className="small" role="status">Saved. Check it is sharp and shows everything; take it again if not.</p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <div className="row">
        <button className="btn btn--ghost btn--sm" type="button" disabled={i === 0 || busy} onClick={() => go(i - 1)}>Back</button>
        <button className="btn btn--primary btn--sm" type="button" disabled={!have || busy} onClick={() => go(i + 1)} data-testid={`${testId}-next`}>Next</button>
      </div>
      {!have && <div className="field"><label className="label" htmlFor={`${testId}-why`}>Cannot take this one? Say why</label>
        <input className="input" id={`${testId}-why`} value={why} onChange={(e) => setWhy(e.target.value)} />
        <button className="btn btn--quiet btn--sm" type="button" onClick={skip} data-testid={`${testId}-skip`}>Skip this step</button></div>}
    </section>
  );
}
