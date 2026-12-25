'use client';
import { useEffect, useState } from 'react';
import { sendPhotos, useOutbox } from '@/features/uploads/outbox';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { ANGLES, type PickedPhoto, type PhotoScope } from './angles';

// Many photos at once, from the camera roll or the camera (migration 0545): each is made a smaller JPEG on the device
// first (storage limits), uploaded on its own, and can be tagged with an angle. The suggested angles are a plain list
// beside them (REQ-1033: nothing to tick, nothing that blocks sending): guidance, never one upload per angle.
/** The queue's group for one picker: the form that saves these photos waits on it. */
export const photoGroup = (scope: PhotoScope, id: string, testId: string) => `${scope}:${id}:${testId}`;

// REQ-713: each file that fails says why (below) and the others are kept.
export function PhotoPicker({ scope, id, url = '/api/handover-photo', photos, onChange, max = 40, label = 'Photos of the car', testId = 'photo-picker' }: {
  scope: PhotoScope; id: string; photos: PickedPhoto[]; onChange: (p: PickedPhoto[]) => void; max?: number; label?: string; testId?: string;
  /** where the photo goes; the shared upload route (which takes the scope and id) unless the screen has its own */
  url?: string;
}) {
  const box = useOutbox();
  const group = photoGroup(scope, id, testId);
  const jobs = box.group(group);
  const busy = jobs.filter((j) => j.state !== 'done').length;
  const failed = jobs.filter((j) => j.state === 'failed' && !j.retry);
  const [over, setOver] = useState(0);
  // each photo joins the form's list as it arrives (also those sent after the person left and came back)
  useEffect(() => {
    const have = new Set(photos.map((p) => p.path));
    const got = box.results(group).filter((r) => !have.has(String(r.path)))
      .map((r) => ({ bucket: String(r.bucket), path: String(r.path), name: String(r.name ?? ''), angle: (r.angle as string | null) ?? null }));
    if (got.length) onChange([...photos, ...got]);
  });
  // the pick returns at once: the queue converts and sends each photo while the person goes on
  function add(files: FileList | null) {
    if (!files?.length) return;
    const room = Math.max(0, max - photos.length - busy);
    setOver(Math.max(0, files.length - room));
    sendPhotos(group, Array.from(files).slice(0, room), url, url === '/api/handover-photo' ? { scope, id } : {});
  }
  const remove = (path: string) => {
    const job = box.group(group).find((j) => j.result?.path === path);
    if (job) void box.remove(job.id);
    onChange(photos.filter((x) => x.path !== path));
  };
  return (
    <div className="stack" data-testid={testId}>
      <div className="field">
        <label className="label" htmlFor={`${testId}-in`}>{label}</label>
        <input className="input" id={`${testId}-in`} type="file" accept={PHOTO_ACCEPT} multiple onChange={(e) => { add(e.target.files); e.target.value = ''; }} data-testid={`${testId}-input`} />
        <p className="small muted" data-testid={`${testId}-state`}>Pick many at once from the camera roll or Files (photos or PDF scans), or take them now. {photos.length ? `${photos.length} added.` : ''}{busy ? ` ${busy} still sending: you can carry on.` : ''}</p>
      </div>
      {photos.length > 0 && <ul className="ho-photos" data-testid={`${testId}-list`}>{photos.map((p, i) => (
        <li key={p.path}><span className="small">{p.name || `Photo ${i + 1}`}</span>
          <select className="select" aria-label={`Angle of ${p.name || `photo ${i + 1}`}`} value={p.angle ?? ''} onChange={(e) => onChange(photos.map((x) => (x.path === p.path ? { ...x, angle: e.target.value || null } : x)))}>
            <option value="">Angle (optional)</option>{ANGLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <button className="btn btn--quiet btn--sm" type="button" onClick={() => remove(p.path)}>Remove</button></li>))}</ul>}
      <div data-testid={`${testId}-angles`}><p className="small"><b>Suggested angles</b></p>
        <ul className="ho-angles small" style={{ listStyle: 'none' }}>{ANGLES.map(([k, l]) => <li key={k}>{l}</li>)}</ul></div>
      {over > 0 && <p className="alert alert--warn" role="alert"><span>{over} not added: {max} photos is the most here.</span></p>}
      {failed.map((j) => <p key={j.id} className="alert alert--error" role="alert"><span>{j.name || 'A file'}: {j.error}{' '}
        <button className="btn btn--quiet btn--sm" type="button" onClick={() => box.retry(group)}>Retry</button>
        <button className="btn btn--quiet btn--sm" type="button" onClick={() => void box.remove(j.id)}>Remove</button></span></p>)}
    </div>
  );
}
