'use client';
import { useTorontoNow } from '@/lib/use-toronto-now';
import { instantOfTorontoInput } from '@/lib/dates';
import { useState } from 'react';
import { DateInput } from '@/components/DateInput';
import { MAX_PICKED_PHOTOS, claimPayload, reportNote } from './claim';
import { PhotoPicker, photoGroup } from '@/features/handover/PhotoPicker';
import { outbox, useOutbox } from '@/features/uploads/outbox';
import { DashReading } from '@/features/handover/DashReading';
import { emptyReading, readingPayload, readingPhotos, readingProblem, readingValues } from '@/features/handover/reading';
import { toStandardImage } from '@/features/uploads/standard-image';
import type { PickedPhoto } from '@/features/handover/angles';

// The renter's "I've returned the car" form (migration 0532): one button does it; photos (several at once from the camera
// roll) and the actual time; 0910: the odometer and fuel from a required dashboard photo (read, then confirmed or typed) and
// a selfie at the car taken live. Each photo is made a smaller JPEG in the browser and
// uploaded on its own, then the report lists them.


/** REQ-1552: a parking ticket on the car, photographed here. It goes on its own, at once: the return never waits for it. */
function TicketLine({ token }: { token: string }) {
  const [state, setState] = useState<string | null>(null);
  async function pick(f: File | undefined) {
    if (!f) return;
    setState('Sending');
    try {
      const fd = new FormData();
      fd.append('file', await toStandardImage(f), 'ticket.jpg');
      const r = await fetch(`/api/returned/${token}/ticket`, { method: 'POST', body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      setState(j.ok ? 'Ticket photo sent' : j.message ?? 'The photo could not be sent.');
    } catch (e) { setState(e instanceof Error ? e.message : 'The photo could not be sent.'); }
  }
  return (
    <div className="field" data-testid="returned-ticket">
      <label className="label" htmlFor="ret-ticket">Was there a parking ticket on the car?</label>
      <input className="input" id="ret-ticket" type="file" accept="image/*" disabled={state === 'Sending'} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      {state && <p className="small muted" role="status">{state}</p>}
    </div>
  );
}

export function ReturnedForm({ token, ticketLine = false }: { token: string; ticketLine?: boolean }) {
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [queued, setQueued] = useState(false);
  const now = useTorontoNow();
  const [typed, setAt] = useState<string | null>(null);
  const at = typed ?? now;
  const [reading, setReading] = useState(emptyReading());
  const [readingBusy, setReadingBusy] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // the same picker as a check-in (0545): many at once, the suggested angles, smaller JPEGs made on the phone
  const upload = async (blob: Blob) => {
    const fd = new FormData();
    fd.append('file', blob, 'photo.jpg');
    const r = await fetch(`/api/returned/${token}/photo`, { method: 'POST', body: fd });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; bucket?: string; path?: string; message?: string };
    if (!j.ok || !j.path) throw new Error(j.message ?? 'The photo could not be uploaded.');
    return { bucket: j.bucket ?? 'condition-photos', path: j.path };
  };

  const group = photoGroup('return-claim', token, 'returned-photos');

  const box = useOutbox();
  const held = box.waiting(group);
  const refused = held?.state === 'failed' && !held.retry ? held.error : undefined;

  // REQ-1430: the answer says which of the two happened, so the renter is not left guessing
  const [completed, setCompleted] = useState(false);

  async function send() {
    setErr(null);
    const { odometer_km: km, fuel_pct: fuel } = readingValues(reading);
    const v = claimPayload({ returned_at: instantOfTorontoInput(at) ?? undefined, odometer_km: km, fuel_pct: fuel, note,
      photos: [...photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })), ...readingPhotos(reading)], reading: readingPayload(reading) });
    if (!v.ok) { setErr(v.message); return; }
    if (outbox.unsent(group)) {
      await outbox.finishWhenSent({ group, kind: 'returned', label: 'Your return report', href: window.location.pathname,
        args: { url: `/api/returned/${token}`, payload: v.payload, kept: photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })), tail: readingPhotos(reading) } });
      setQueued(true);
      return;
    }
    setBusy(true);
    try {
      // A reply that is not JSON (a gateway error or a dropped connection) is tried once more by itself; sending twice
      // changes nothing in the database. The status code is shown so staff can tell what happened.
      const send = async () => {
        const r = await fetch(`/api/returned/${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(v.payload) });
        const j = (await r.json().catch(() => null)) as { ok?: boolean; message?: string; status?: string } | null;
        return { status: r.status, j };
      };
      let res = await send().catch(() => null);
      if (!res || !res.j) {
        await new Promise((ok) => setTimeout(ok, 1500));
        res = await send().catch(() => null);
      }
      if (!res || !res.j) throw new Error(`The report could not be sent${res ? ` (error ${res.status})` : ''}. Try again, or call us.`);
      if (!res.j.ok) throw new Error(res.j.message ?? 'The report could not be sent. Try again, or call us.');
      void outbox.clear(group);
      setCompleted(res.j.status === 'completed' || res.j.status === 'done');
      setDone(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The report could not be sent. Call us instead.');
    } finally {
      setBusy(false);
    }
  }

  if (queued && !refused) return (
    <div className="pt-ok" role="status" data-testid="returned-queued">
      <h2 className="d4">Almost done</h2>
      <p>Your report sends itself when the photos arrive. Keep this page open until the line at the bottom is gone.</p>
    </div>
  );

  if (done) return (
    <div className="pt-ok" role="status" data-testid="returned-done">
      <h2 className="d4">Thank you, we have it</h2>
      <p>{completed ? 'Your trip is completed. If anything is unclear we contact you.' : 'Any late notices have stopped. We check the car and confirm the return, and contact you if anything is unclear.'}</p>
    </div>
  );

  return (
    <form className="stack" data-testid="returned-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <PhotoPicker scope="return-claim" id={token} url={`/api/returned/${token}/photo`} photos={photos} onChange={setPhotos} max={MAX_PICKED_PHOTOS} label="Photos of the car where you left it (all sides, keys)" testId="returned-photos" />
      <p className="small muted" data-testid="returned-note">{reportNote(readingProblem(reading))}</p>
      <div className="field">
        <label className="label" htmlFor="ret-at">When you returned it</label>
        <DateInput className="input" id="ret-at" type="datetime-local" value={at} max={now || undefined} onChange={(e) => setAt(e.target.value)} />
      </div>
      <DashReading scope="return-claim" id={token} read={{ token }} upload={upload} value={reading} onChange={setReading} onBusy={setReadingBusy} testId="returned-reading" />
      <div className="field">
        <label className="label" htmlFor="ret-note">Where are the car and keys? (optional)</label>
        <textarea className="textarea" id="ret-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {ticketLine && <TicketLine token={token} />}
      {refused && <p className="alert alert--error" role="alert"><span>{refused}</span></p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <button className="btn btn--primary" type="submit" disabled={busy || readingBusy} data-testid="returned-submit">{busy ? 'Sending' : "I've returned the car"}</button>
    </form>
  );
}
