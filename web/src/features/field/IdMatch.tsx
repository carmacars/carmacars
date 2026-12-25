'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { fieldAct } from '@/server/actions/field';
import { fieldLicenceLoad } from '@/server/actions/field-licence';
import { staffLicenceCheck, staffLicenceUpload } from '@/server/actions/sign-now';
import { toStandardImage } from '@/features/uploads/standard-image';
import { ID_PHOTO } from '@/lib/image-shrink';
import type { DocUpload } from '@/features/admin/todo/types';
import { preparePhoto } from './queue';
import type { LicenceReviewData } from './types';

// REQ-1367: the one ID step. The licence and the photo of the person side by side, large; a missing or unclear one is taken
// here; "It's a match" approves every waiting photo at once and keeps who and when; "Not a match" stops the handover.
const SIDES = [['licence_front', 'Licence'], ['selfie', 'Their photo'], ['licence_back', 'Licence, back']] as const;
const newest = (ups: DocUpload[], driver: string, kind: string) => ups.filter((u) => u.driver_id === driver && u.kind === kind && u.status !== 'rejected').at(-1);

export function IdMatch({ job, booking, started }: { job: string; booking: string; started: boolean }) {
  const router = useRouter();
  const [d, setD] = useState<LicenceReviewData | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sure, setSure] = useState(false);
  const [doubt, setDoubt] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = async () => { const r = await fieldLicenceLoad(job).catch(() => null); if (r?.ok) setD(r.data); else setMsg({ ok: false, text: r ? r.message : 'No connection.' }); };
  useEffect(() => {
    let on = true;
    void fieldLicenceLoad(job).then((r) => { if (!on) return; if (r.ok) setD(r.data); else setMsg({ ok: false, text: r.message }); }, () => { if (on) setMsg({ ok: false, text: 'No connection.' }); });
    return () => { on = false; };
  }, [job]);

  const take = (driver: string, kind: string, f: File | undefined) => {
    if (!f) return;
    start(async () => {
      setMsg(null);
      const p = await preparePhoto(f, ID_PHOTO).catch(() => null);
      let file: File | null = p ? new File([p.blob], `${kind}.jpg`, { type: 'image/jpeg' }) : null;
      if (!file) { try { file = new File([await toStandardImage(f)], `${kind}.jpg`, { type: 'image/jpeg' }); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'We could not read that file.' }); return; } }
      const fd = new FormData(); fd.set('booking', booking); fd.set('driver', driver); fd.set('kind', kind); fd.set('file', file);
      const x = await staffLicenceUpload(fd);
      if (!x.ok) { setMsg({ ok: false, text: x.message }); return; }
      await load();
      if (x.data?.check) void staffLicenceCheck(x.data.check).then((c) => { if (c.ok && c.data?.retake) setMsg({ ok: false, text: c.data.retake }); }).catch(() => undefined);
    });
  };
  const answer = (face: 'match' | 'unsure', checked?: boolean) => start(async () => {
    setMsg(null);
    const r = await fieldAct<{ approved: number; refused: Array<{ item: string; message: string }>; confirm?: string }>('licence_approve_all', { job, face, ...(checked ? { checked } : {}) }).catch(() => null);
    if (!r?.ok) { setMsg({ ok: false, text: r ? r.message : 'No connection. Nothing was saved: try again.' }); return; }
    setDoubt(r.data.confirm ?? null);
    const refused = face === 'match' ? r.data.refused : [];
    if (refused.length) setMsg({ ok: false, text: refused[0]!.message.replace(/^.*?ERROR:\s*/, '') });
    await load();
    router.refresh();
  });

  if (!d) return msg ? <p className="alert alert--error small" role="alert">{msg.text}</p> : <p className="small muted" role="status">Loading their ID</p>;
  const complete = d.drivers.every((dr) => dr.verified_on || SIDES.every(([k]) => newest(d.uploads, dr.driver_id, k)));
  return (
    <div className="fd-id" data-testid="id-match">
      {d.drivers.map((dr) => (
        <div key={dr.driver_id} className="fd-id__driver">
          <p className="fd-id__who"><b>{dr.full_name}</b> <span className="small muted">born {dr.date_of_birth ?? '?'} · expires {dr.licence_expiry ?? '?'}</span></p>
          <div className="fd-id__pair">{SIDES.map(([k, t]) => {
            const u = newest(d.uploads, dr.driver_id, k);
            return (
              <figure key={k} className={`fd-id__shot is-${k}`}>
                {u?.url && u.mime_type !== 'application/pdf'
                  // eslint-disable-next-line @next/next/no-img-element -- a one-minute signed private image, never cached
                  ? <img src={u.url} alt={t} referrerPolicy="no-referrer" />
                  : u?.url ? <a className="link" href={u.url} target="_blank" rel="noreferrer">Open the PDF</a> : <span className="fd-id__none">No photo</span>}
                <figcaption><span>{t}</span>
                  <label className="btn btn--ghost btn--sm fd-cam">{u ? 'Retake' : 'Take'}
                    <input className="vh" type="file" accept="image/*" capture="environment" disabled={pending} data-testid={`id-take-${k}`}
                      onChange={(e) => { take(dr.driver_id, k, e.target.files?.[0]); e.target.value = ''; }} /></label>
                </figcaption>
              </figure>);
          })}</div>
        </div>))}
      {doubt ? <>
        <p className="alert alert--error small" role="alert" data-testid="id-match-doubt">{doubt}. Check it on the original licence.</p>
        <button type="button" className="btn btn--primary fd-wide fd-id__yes" disabled={pending} onClick={() => answer('match', true)} data-testid="id-match-checked">I checked it: it’s a match</button>
      </> : <>
        <p className="small">{started ? 'Compare the person in front of you with the licence and their photo.' : 'With the renter? Press Start, then check their ID.'}</p>
        <button type="button" className="btn btn--primary fd-wide fd-id__yes" disabled={pending || !complete || !started} onClick={() => answer('match')} data-testid="id-match-yes">{pending ? 'Working' : 'It’s a match'}</button>
      </>}
      {!complete && <p className="small muted">Take the missing photos first.</p>}
      {!sure
        ? <button type="button" className="btn btn--ghost fd-wide" disabled={pending} onClick={() => setSure(true)} data-testid="id-match-no">Not a match</button>
        : <button type="button" className="btn btn--primary fd-wide fd-stop" disabled={pending} onClick={() => answer('unsure')} data-testid="id-match-no-sure">Yes, stop the handover</button>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'} small`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </div>
  );
}
