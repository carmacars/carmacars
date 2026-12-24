'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { listingCapture, listingPhotoRemove, listingSubmit } from '@/server/actions/listing';
import { photoUrl } from '@/lib/photo';
import { PHOTO, shrinkImage } from '@/lib/image-shrink';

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

async function prepare(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  // a format the browser cannot draw is sent as it is (width 0): the server checks it
  const p = await shrinkImage(file, PHOTO);
  return { blob: p.blob, width: p.width, height: p.height };
}

export function ListingCapture({ initial, refresh = [] }: { initial: Capture; refresh?: string[] }) {
  const [c, setC] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [failed, setFailed] = useState<Record<string, File>>({});
  const [similar, setSimilar] = useState(0);
  const [pending, start] = useTransition();
  const router = useRouter();
  const reload = async () => { const r = await listingCapture<Capture>(c.intake_id); if (r.ok) setC(r.data); };
  // one photo: resized in the browser, sent, recorded; a failed upload (a weak signal in a car park) can be sent again
  const upload = async (shot: string, file: File | undefined) => {
    if (!file) return;
    setBusy(shot); setMsg(null);
    try {
      const { blob, width, height } = await prepare(file);
      const fd = new FormData();
      fd.set('intake', c.intake_id); fd.set('shot', shot); fd.set('file', blob, `${shot}.jpg`);
      if (width) { fd.set('width', String(width)); fd.set('height', String(height)); }
      const r = await fetch('/api/listing/upload', { method: 'POST', body: fd }).catch(() => null);
      const j = (r ? await r.json().catch(() => ({ ok: false, message: 'The upload failed.' })) : { ok: false, message: 'No connection. Check your signal and send it again.' }) as { ok: boolean; message?: string; similar?: number };
      if (!j.ok) { setMsg({ ok: false, text: j.message ?? 'The upload failed.' }); setFailed((f) => ({ ...f, [shot]: file })); }
      else { setFailed((f) => { const n = { ...f }; delete n[shot]; return n; }); if (j.similar) setSimilar(j.similar); }
      await reload();
    } finally { setBusy(null); }
  };
  const [sure, setSure] = useState<string | null>(null);
  const remove = (photo: string) => start(async () => {
    const r = await listingPhotoRemove(photo, refresh);
    setSure(null);
    setMsg(r.ok ? { ok: true, text: 'Taken off.' } : { ok: false, text: r.message });
    await reload();
    router.refresh();
  });
  const submit = () => start(async () => {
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
  // Add photos: many at once, one after another (each is sorted to its shot on the server: two at once could take the same shot)
  const [batch, setBatch] = useState<{ at: number; of: number } | null>(null);
  // REQ-249 (5810): up to the car's most (30) at once, in any order; "auto" sorts each to its angle on the server
  const MAX = c.max_photos ?? 30;
  const have = c.photo_count ?? c.shots.filter((s) => s.code !== 'odometer').reduce((n, s) => n + s.photos.length, 0);
  const room = Math.max(0, MAX - have);
  const addMany = async (files: FileList | File[] | null, shot = 'auto') => {
    const all = Array.from(files ?? []).filter((f) => !f.type || f.type.startsWith('image/'));
    if (!all.length) return;
    const list = all.slice(0, room);
    const over = all.length - list.length;
    setMsg(null);
    if (!list.length) { setMsg({ ok: false, text: `This car has ${MAX} photos, the most a car takes. Remove a photo before you add another.` }); return; }
    let failedN = 0, flagged = 0, refused: string | null = null;
    for (let i = 0; i < list.length; i++) {
      setBatch({ at: i + 1, of: list.length }); setBusy('auto');
      try {
        const { blob, width, height } = await prepare(list[i]!);
        const fd = new FormData();
        fd.set('intake', c.intake_id); fd.set('shot', shot); fd.set('file', blob, `photo-${i + 1}.jpg`);
        if (width) { fd.set('width', String(width)); fd.set('height', String(height)); }
        const r = await fetch('/api/listing/upload', { method: 'POST', body: fd }).catch(() => null);
        const j = (r ? await r.json().catch(() => ({ ok: false })) : { ok: false }) as { ok: boolean; similar?: number; watermark?: boolean; message?: string };
        if (!j.ok) { failedN++; if (r?.status === 422 && j.message) refused = j.message; } else { if (j.similar) setSimilar(j.similar); if (j.watermark) flagged++; }
      } catch { failedN++; }
    }
    setBatch(null); setBusy(null);
    const added = list.length - failedN;
    const notSent = over > 0 ? ` ${over} not added: a car takes ${MAX} photos at most. Remove a photo to add another.` : '';
    setMsg(failedN || over ? { ok: false, text: `${added} of ${all.length} photos added.${failedN ? ` ${failedN} did not upload${refused ? ` (${refused})` : ''}. Add those again.` : ''}${notSent}` }
      : { ok: true, text: `${added} photo${added === 1 ? '' : 's'} added and sorted to their angles.${flagged ? ` ${flagged} with a watermark or text on it: kept off the site until replaced.` : ''}` });
    await reload();
    router.refresh();
  };
  const [over, setOver] = useState(false);
  const photos = c.shots.flatMap((s) => s.photos.map((ph) => ({ ...ph, shot: s })));
  return (
    <section className="pt-card adm-card lc" aria-labelledby="lc-h" data-testid="listing-capture">
      <h2 className="d4" id="lc-h">Photos</h2>
      <p className="small muted">{c.submitted ? 'Submitted. A retake replaces the photo and is processed again.' : `Daylight, landscape, the whole car in frame, no people, no other plates readable. ${done} of at least ${required.length} photos added; no angle is required.`}</p>
      {c.may_upload && (
        <div className={`lc__drop${over ? ' is-over' : ''}`} data-testid="listing-add-photos"
          onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) void addMany(e.dataTransfer.files); }}>
          <label className="btn btn--primary">
            <span>{batch ? `Adding ${batch.at} of ${batch.of}` : 'Add photos'}</span>
            <input className="vh" type="file" accept="image/jpeg,image/png,image/heic,image/heif" multiple disabled={!!busy || room === 0}
              onChange={(e) => { void addMany(e.target.files); e.target.value = ''; }} data-testid="listing-add-photos-input" />
          </label>
          <span className="small muted">Drop photos here or choose them, up to {MAX} for this car, in any order. Each is sorted to its angle; outside photos get the studio background, inside and detail photos are touched up.</span>
          <span className="small tnum" data-testid="listing-photo-count"><b>{have} of {MAX}</b> photos{room === 0 ? ': full. Remove a photo to add another.' : ''}</span>
        </div>)}
      {photos.length > 0 && <ul className="lc__all" data-testid="listing-photos">{photos.map((ph) => (
        <li key={ph.id} className="lc__photo">
          {/* eslint-disable-next-line @next/next/no-img-element -- the edited photo, pre-sized by the pipeline */}
          {ph.processed_path && ph.processed_path !== ph.original_path ? <img src={photoUrl(ph.processed_path)} alt="" width={96} height={64} loading="lazy" /> : <span className="lc__ph" aria-hidden="true">{ph.shot.label.charAt(0)}</span>}
          <span className="small">{ph.shot.label}</span>
          {c.may_remove !== false && (sure === ph.id
            ? <span className="row lc__sure"><button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => remove(ph.id)} data-testid={`photo-remove-yes-${ph.id}`}>Remove it</button>
                <button className="btn btn--quiet btn--sm" type="button" onClick={() => setSure(null)}>Keep</button></span>
            : <button className="btn btn--quiet btn--sm" type="button" disabled={pending || !!busy} onClick={() => setSure(ph.id)} data-testid={`photo-remove-${ph.id}`}>Remove<span className="vh"> {ph.shot.label} photo</span></button>)}
        </li>))}</ul>}
      <div className="lc__progress" role="progressbar" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={done} aria-label="Photos added" data-testid="capture-progress">
        <span style={{ width: `${pct}%` }} />
      </div>
      {similar > 0 && <p className="alert alert--warn small" role="status" data-testid="capture-similar"><span>This car looks like another car on file. Staff check it before it is published; keep going.</span></p>}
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
              <span className="small">{busy === s.code ? 'Uploading' : has ? `Added${last?.status === 'processed' ? ', processed' : last?.background_status === 'original_used' ? ', kept as taken' : ''}` : 'Not taken (optional)'}</span>
              {c.may_upload && <span className="row lc__picks">
                <label className="btn btn--ghost btn--sm lc__pick">
                  <span>{has && s.max_count === 1 ? 'Retake' : 'Take photo'}<span className="vh"> for {s.label}</span></span>
                  <input className="vh" type="file" accept="image/jpeg,image/png" capture="environment" disabled={!!busy} data-testid={`shot-${s.code}`}
                    onChange={(e) => { void upload(s.code, e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                <label className="btn btn--quiet btn--sm lc__pick">
                  <span>From photos<span className="vh"> for {s.label}</span></span>
                  <input className="vh" type="file" accept="image/jpeg,image/png" multiple={s.max_count > 1} disabled={!!busy} data-testid={`shot-pick-${s.code}`}
                    onChange={(e) => { const f = e.target.files; if (s.max_count > 1 && f && f.length > 1) void addMany(f, s.code); else void upload(s.code, f?.[0]); e.target.value = ''; }} />
                </label>
                {failed[s.code] && <button className="btn btn--primary btn--sm" type="button" disabled={!!busy} onClick={() => void upload(s.code, failed[s.code])} data-testid={`shot-retry-${s.code}`}>Send again</button>}
              </span>}
            </li>
          );
        })}
      </ol>
      </details>
      {!c.submitted && c.may_upload && <p>
        <button className="btn btn--primary" type="button" disabled={pending || !!busy} onClick={submit} data-testid="listing-submit">{pending ? 'Submitting' : done === 0 ? 'Submit without photos (sample photos)' : 'Submit for listing'}</button>
        {c.missing.length > 0 && <span className="small muted"> {done > 0 ? 'Can be added later' : 'Still needed'}: {c.missing.join(', ')}.</span>}
      </p>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </section>
  );
}
