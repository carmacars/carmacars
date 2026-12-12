'use client';
import { useState } from 'react';
import { instantOfTorontoInput } from '@/lib/dates';
import { toStandardImage } from '@/features/uploads/standard-image';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { matchPhotoTimes, type PhotoMatch } from '@/server/actions/self-handover';
import { exifDateText, exifToInput } from './exif-time';
import type { PickedPhoto } from './angles';
import { HandoverOneScreen } from './HandoverOneScreen';

// 6415: pick every check-in and check-out photo at once from the camera roll (Abbas, Dec 11). Each photo's capture time (EXIF, else
// the file date) is matched to the check-ins and check-outs near that time; the photos of each booking are uploaded together and
// open on that booking's one screen to finish (readings, selfie, deposit rules as usual). A wrong match is changed with the list.
type Item = { file: File; at: string; matches: PhotoMatch[]; pick: string };
const keyOf = (m: PhotoMatch) => `${m.booking_id}:${m.kind}`;
const when = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

async function takenAt(f: File): Promise<string> {
  try {
    const head = new Uint8Array(await f.slice(0, 262144).arrayBuffer());
    const t = exifDateText(head);
    const iso = t ? instantOfTorontoInput(exifToInput(t)) : null;
    if (iso) return new Date(iso).toISOString();
  } catch { /* the file date is used */ }
  return new Date(f.lastModified || Date.now()).toISOString();
}

export function BulkPhotos({ refresh = [] }: { refresh?: string[] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [ready, setReady] = useState<Record<string, { photos: PickedPhoto[]; m: PhotoMatch }>>({});
  const [sending, setSending] = useState(false);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setMsg(null);
    const list = Array.from(files).slice(0, 300);
    const times = await Promise.all(list.map(takenAt));
    const r = await matchPhotoTimes(times);
    if (!r.ok) { setMsg(r.message); setBusy(false); return; }
    setItems((cur) => [...cur, ...list.map((file, i) => {
      const matches = r.data.find((x) => x.i === i)?.matches ?? [];
      return { file, at: times[i]!, matches, pick: matches[0] ? keyOf(matches[0]) : '' };
    })]);
    setBusy(false);
  }

  const groups = new Map<string, { m: PhotoMatch; items: Item[] }>();
  for (const it of items) {
    if (!it.pick) continue;
    const m = it.matches.find((x) => keyOf(x) === it.pick);
    if (!m) continue;
    const g = groups.get(it.pick) ?? { m, items: [] };
    g.items.push(it); groups.set(it.pick, g);
  }
  const unmatched = items.filter((i) => !i.pick);

  async function upload(k: string) {
    const g = groups.get(k); if (!g) return;
    setSending(true); setMsg(null);
    const got: PickedPhoto[] = []; const failed: string[] = [];
    for (const it of g.items) {
      try {
        const fd = new FormData();
        fd.append('file', await toStandardImage(it.file), 'photo.jpg'); fd.append('scope', 'one-screen'); fd.append('id', g.m.booking_id);
        const res = await fetch('/api/handover-photo', { method: 'POST', body: fd });
        const j = (await res.json().catch(() => ({}))) as { ok?: boolean; bucket?: string; path?: string; message?: string };
        if (!j.ok || !j.path) throw new Error(j.message ?? 'not uploaded');
        got.push({ bucket: j.bucket ?? 'condition-photos', path: j.path, angle: null, name: it.file.name });
      } catch (e) { failed.push(`${it.file.name}: ${e instanceof Error ? e.message : 'not uploaded'}`); }
    }
    setSending(false);
    if (failed.length) setMsg(`${failed.length} not uploaded. ${failed.join(' ')}`);
    if (got.length) {
      setReady((r) => ({ ...r, [k]: { photos: got, m: g.m } }));
      setItems((cur) => cur.filter((i) => i.pick !== k));
    }
  }

  return (
    <div className="stack" data-testid="bulk-photos">
      <div className="field">
        <label className="label" htmlFor="bulk-in">Photos from the camera roll</label>
        <input className="input" id="bulk-in" type="file" accept={PHOTO_ACCEPT} multiple disabled={busy} onChange={(e) => { void add(e.target.files); e.target.value = ''; }} data-testid="bulk-input" />
        <p className="small muted">Pick every check-in and check-out photo of the day at once (up to 300). Each photo&apos;s time is read and matched to the nearest check-in or check-out. {busy ? 'Matching…' : ''}</p>
      </div>
      {msg && <p className="alert alert--error" role="alert"><span>{msg}</span></p>}
      {[...groups.entries()].map(([k, g]) => (
        <section key={k} className="card stack" data-testid={`bulk-group-${g.m.booking_number}-${g.m.kind}`}>
          <h3 className="d4">{g.m.kind === 'pickup' ? 'Check-in' : 'Check-out'} {g.m.booking_number}: {g.m.vehicle}{g.m.plate ? `, ${g.m.plate}` : ''}</h3>
          <p className="small muted">{g.m.renter ?? ''} · {g.m.recorded ? 'recorded' : 'booked'} {when(g.m.at)} · {g.items.length} photo{g.items.length === 1 ? '' : 's'}</p>
          <ul className="ho-photos">{g.items.map((it) => (
            <li key={it.file.name + it.file.size + it.at}><span className="small">{it.file.name} · taken {when(it.at)}</span>
              <select className="select" aria-label={`Booking of ${it.file.name}`} value={it.pick} onChange={(e) => setItems((cur) => cur.map((x) => (x === it ? { ...x, pick: e.target.value } : x)))}>
                {it.matches.map((m) => <option key={keyOf(m)} value={keyOf(m)}>{m.booking_number} {m.kind === 'pickup' ? 'check-in' : 'check-out'}, {m.minutes_apart} min apart</option>)}<option value="">Not this one</option></select></li>))}</ul>
          <button className="btn btn--primary" type="button" disabled={sending} onClick={() => void upload(k)} data-testid="bulk-upload">{sending ? 'Uploading' : `Upload these ${g.items.length} and continue`}</button>
        </section>))}
      {unmatched.length > 0 && <section className="card stack" data-testid="bulk-unmatched">
        <h3 className="d4">No check-in or check-out found for {unmatched.length} photo{unmatched.length === 1 ? '' : 's'}</h3>
        <p className="small muted">Nothing is booked within 8 hours of when these were taken. Add them from the booking itself, or remove them.</p>
        <ul className="ho-photos">{unmatched.map((it) => <li key={it.file.name + it.file.size + it.at}><span className="small">{it.file.name} · taken {when(it.at)}</span>
          <button className="btn btn--quiet btn--sm" type="button" onClick={() => setItems((cur) => cur.filter((x) => x !== it))}>Remove</button></li>)}</ul>
      </section>}
      {Object.entries(ready).map(([k, r]) => (
        <section key={k} className="card stack" data-testid={`bulk-finish-${r.m.booking_number}-${r.m.kind}`}>
          <h3 className="d4">Finish {r.m.kind === 'pickup' ? 'check-in' : 'check-out'} {r.m.booking_number}: {r.photos.length} photos added</h3>
          <HandoverOneScreen booking={r.m.booking_id} number={r.m.booking_number} kind={r.m.kind} who="staff" refresh={refresh} initialPhotos={r.photos} />
        </section>))}
    </div>
  );
}
