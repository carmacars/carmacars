'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { listingCapture, listingPhotoRemove, listingSubmit } from '@/server/actions/listing';
import { photoUrl } from '@/lib/photo';
import { outbox, sendPhotos, useOutbox } from '@/features/uploads/outbox';

// The capture step (09-listing-pipeline.md section 4): the shot list in order, a photo for each (from the
// camera on a phone, or a file on a computer), a retake replaces the shot, then "Submit for listing".
// Each photo is resized in the browser to 2048 px on the long side and re-encoded as JPEG 80 before upload (lib/image-shrink).
// 0521: a photo filed under the wrong shot is taken off with Remove (kept privately), then the right one is taken.
// REQ-249, REQ-445 (5810): one drop zone takes up to 30 photos in any order (each is sorted to its angle on the server); the
// shot list is an optional guide for the camera. Photos past the 30th are not sent and the reason is said.
export interface Capture {
  intake_id: string; vehicle_id: string; vehicle_name: string; state: string; submitted: boolean; reason: string | null; may_upload: boolean; may_remove?: boolean;
  missing: string[];
  /** 0700: the photos the database counts toward the minimum (public shots, not rejected, no mark on them), and the minimum */
  counted?: number; min_photos?: number;
  /** REQ-249 (5810): the car's own photos and the most a car takes (30) */
  photo_count?: number; max_photos?: number;
  shots: Array<{ code: string; label: string; seq: number; required: boolean; max_count: number; guide: string | null; rebackground: boolean;
    photos: Array<{ id: string; status: string; background_status: string; original_path?: string | null; processed_path?: string | null }> }>;
}

export function ListingCapture({ initial, refresh = [] }: { initial: Capture; refresh?: string[] }) {
  const [c, setC] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const reload = async () => { const r = await listingCapture<Capture>(c.intake_id); if (r.ok) setC(r.data); };
  // REQ-1370: a pick returns at once; the photos send in the background (features/uploads), one at a time (each is sorted to
  // its angle on the server: two at once could take the same one); Submit waits for them
  const box = useOutbox();
  const group = `listing:${c.intake_id}`;
  const jobs = box.group(group);
  const onWay = jobs.filter((j) => j.state !== 'done' && !(j.state === 'failed' && !j.retry));
  const refused = jobs.find((j) => j.state === 'failed' && !j.retry);
  const flagged = box.results(group).filter((r) => r.watermark).length;
  const similar = box.results(group).some((r) => r.similar);
  const held = box.waiting(group);
  const submitting = held?.kind === 'listing-submit' && !(held.state === 'failed' && !held.retry);
  const arrived = `${jobs.filter((j) => j.state === 'done').length}/${jobs.length}`;
  const seen = useRef('0/0');
  useEffect(() => { if (seen.current !== arrived) { seen.current = arrived; void reload(); } });
  const [sure, setSure] = useState<string | null>(null);
  const remove = (photo: string) => start(async () => {
    const r = await listingPhotoRemove(photo, refresh);
    setSure(null);
    setMsg(r.ok ? { ok: true, text: 'Taken off.' } : { ok: false, text: r.message });
    await reload();
    router.refresh();
  });
  const submit = () => start(async () => {
    if (outbox.unsent(group)) {
      await outbox.finishWhenSent({ group, kind: 'listing-submit', args: { intake: c.intake_id, refresh }, label: `${c.vehicle_name} listing`, href: window.location.pathname });
      setMsg({ ok: true, text: 'This submits by itself when the photos arrive. Keep the site open.' });
      return;
    }
    const r = await listingSubmit(c.intake_id, refresh);
    setMsg(r.ok ? { ok: true, text: 'Submitted. The details and photos are being prepared; this takes a few minutes.' } : { ok: false, text: r.message });
    await reload();
    router.refresh();
  });
  // release 28 (0566): no shot is required; the listing needs 10 photos that can go on the site (not the odometer)
  // 0700: counted as the database counts (a photo with a mark on it does not count until replaced)
  const MIN = c.min_photos ?? 10;
  const done = c.counted ?? c.shots.filter((s) => s.code !== 'odometer').reduce((n, s) => n + s.photos.length, 0);
  const required = { length: MIN };
  const pct = Math.min(100, Math.round((100 * done) / MIN));
  // REQ-249 (5810): up to the car's most (30) at once, in any order; "auto" sorts each to its angle on the server
  const MAX = c.max_photos ?? 30;
  const have = c.photo_count ?? c.shots.filter((s) => s.code !== 'odometer').reduce((n, s) => n + s.photos.length, 0);
  const room = Math.max(0, MAX - have - onWay.length);
  const add = (files: FileList | File[] | null, shot = 'auto') => {
    const all = Array.from(files ?? []).filter((f) => !f.type || f.type.startsWith('image/'));
    if (!all.length) return;
    // a retake of the one photo of an angle takes no new place
    const retake = shot !== 'auto' && c.shots.some((s) => s.code === shot && s.max_count === 1 && s.photos.length > 0);
    const list = retake ? all.slice(0, 1) : all.slice(0, room);
    setMsg(null);
    if (!list.length) { setMsg({ ok: false, text: `This car has ${MAX} photos, the most a car takes. Remove a photo before you add another.` }); return; }
    // a refused photo of this angle is taken again: it leaves the queue
    for (const j of jobs) if (shot !== 'auto' && j.args.shot === shot && j.state === 'failed') void box.remove(j.id);
    sendPhotos(group, list, '/api/listing/upload', { intake: c.intake_id, shot, sized: '1', serial: '1' });
    if (!submitting) void outbox.finishWhenSent({ group, kind: 'sent', args: null, label: `${c.vehicle_name} photos`, href: window.location.pathname });
    const over = all.length - list.length;
    if (over) setMsg({ ok: false, text: `${over} not added: a car takes ${MAX} photos at most. Remove a photo to add another.` });
  };
  const [over, setOver] = useState(false);
  const photos = c.shots.flatMap((s) => s.photos.map((ph) => ({ ...ph, shot: s })));
  return (
    <section className="pt-card adm-card lc" aria-labelledby="lc-h" data-testid="listing-capture">
      <h2 className="d4" id="lc-h">Photos</h2>
      <p className="small muted">{c.submitted ? 'Submitted. A retake replaces the photo and is processed again.' : `Daylight, landscape, the whole car in frame, no people, no other plates readable. ${done} of at least ${required.length} photos added; no angle is required.`}</p>
      {c.may_upload && (
        <div className={`lc__drop${over ? ' is-over' : ''}`} data-testid="listing-add-photos"
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
          <label className="btn btn--primary">
            <span>Add photos</span>
            <input className="vh" type="file" accept="image/jpeg,image/png,image/heic,image/heif" multiple disabled={room === 0}
              onChange={(e) => { add(e.target.files); e.target.value = ''; }} data-testid="listing-add-photos-input" />
          </label>
          <span className="small muted">Drop photos here or choose them, up to {MAX} for this car, in any order. Each is sorted to its angle; outside photos get the studio background, inside and detail photos are touched up.</span>
          <span className="small tnum" data-testid="listing-photo-count"><b>{have} of {MAX}</b> photos{room === 0 ? ': full. Remove a photo to add another.' : ''}</span>
          {onWay.length > 0 && <span className="small" role="status" data-testid="listing-sending">Sending {onWay.length}: carry on, it happens in the background.</span>}
          {flagged > 0 && <span className="small">{flagged} with a watermark or text on it: kept off the site until replaced.</span>}
        </div>)}
      {refused && <p className="alert alert--error small" role="alert"><span>{refused.name || 'A photo'}: {refused.error} Remove it at the bottom of the screen, or add it again.</span></p>}
      {photos.length > 0 && <ul className="lc__all" data-testid="listing-photos">{photos.map((ph) => (
        <li key={ph.id} className="lc__photo">
          {/* eslint-disable-next-line @next/next/no-img-element -- the edited photo, pre-sized by the pipeline */}
          {ph.processed_path && ph.processed_path !== ph.original_path ? <img src={photoUrl(ph.processed_path)} alt="" width={96} height={64} loading="lazy" /> : <span className="lc__ph" aria-hidden="true">{ph.shot.label.charAt(0)}</span>}
          <span className="small">{ph.shot.label}</span>
          {c.may_remove !== false && (sure === ph.id
            ? <span className="row lc__sure"><button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => remove(ph.id)} data-testid={`photo-remove-yes-${ph.id}`}>Remove it</button>
                <button className="btn btn--quiet btn--sm" type="button" onClick={() => setSure(null)}>Keep</button></span>
            : <button className="btn btn--quiet btn--sm" type="button" disabled={pending} onClick={() => setSure(ph.id)} data-testid={`photo-remove-${ph.id}`}>Remove<span className="vh"> {ph.shot.label} photo</span></button>)}
        </li>))}</ul>}
      <div className="lc__progress" role="progressbar" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={done} aria-label="Photos added" data-testid="capture-progress">
        <span style={{ width: `${pct}%` }} />
      </div>
      {similar && <p className="alert alert--warn small" role="status" data-testid="capture-similar"><span>This car looks like another car on file. Staff check it before it is published; keep going.</span></p>}
      <details className="lc__guide">
      <summary className="small"><b>Shot guide</b> (optional): take each angle with the camera</summary>
      <ol className="lc__grid">
        {c.shots.map((s) => {
          const has = s.photos.length > 0;
          const last = s.photos[s.photos.length - 1];
          return (
            <li key={s.code} className={`lc__shot${has ? ' is-done' : ''}`} data-shot={s.code}>
              <span className="lc__label"><b>{s.label}</b></span>
              {s.guide && <span className="small muted">{s.guide}</span>}
              <span className="small">{onWay.some((j) => j.args.shot === s.code) ? 'Sending' : has ? `Added${last?.status === 'processed' ? ', processed' : last?.background_status === 'original_used' ? ', kept as taken' : ''}` : 'Not taken (optional)'}</span>
              {c.may_upload && <span className="row lc__picks">
                <label className="btn btn--ghost btn--sm lc__pick">
                  <span>{has && s.max_count === 1 ? 'Retake' : 'Take photo'}<span className="vh"> for {s.label}</span></span>
                  <input className="vh" type="file" accept="image/jpeg,image/png" capture="environment" data-testid={`shot-${s.code}`}
                    onChange={(e) => { add(e.target.files, s.code); e.target.value = ''; }} />
                </label>
                <label className="btn btn--quiet btn--sm lc__pick">
                  <span>From photos<span className="vh"> for {s.label}</span></span>
                  <input className="vh" type="file" accept="image/jpeg,image/png" multiple={s.max_count > 1} data-testid={`shot-pick-${s.code}`}
                    onChange={(e) => { add(e.target.files, s.code); e.target.value = ''; }} />
                </label>
              </span>}
            </li>
          );
        })}
      </ol>
      </details>
      {!c.submitted && c.may_upload && <p>
        <button className="btn btn--primary" type="button" disabled={pending || submitting} onClick={submit} data-testid="listing-submit">{pending ? 'Submitting' : submitting ? 'Submits when the photos arrive' : done === 0 && !onWay.length ? 'Submit without photos (sample photos)' : 'Submit for listing'}</button>
        {c.missing.length > 0 && <span className="small muted"> {done > 0 ? 'Can be added later' : 'Still needed'}: {c.missing.join(', ')}.</span>}
      </p>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </section>
  );
}
