'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { checkUpload, confirmUpload, createUpload } from '@/server/actions/portal';
import { toStandardImage } from '@/features/uploads/standard-image';
import { ID_TARGET_BYTES, PHOTO_ACCEPT } from '@/features/uploads/formats';
import { sendFile } from '@/features/uploads/send';
import { SendError, sendFailure } from '@/features/uploads/send-file';

// One upload (08-forms.md section 7): camera or file; images are re-encoded in the browser (which strips
// location data) before a short-lived upload link sends them straight to private storage; the server then
// checks the real type and size and registers the upload (register_verification_upload).
// co-owner doc 2 edit 3: a licence or selfie is made small on the phone (about 900 KB), shows at once as a preview with a
// progress bar while it uploads, and the licence read runs after it is saved: the renter carries on, and only a photo
// the read cannot use comes back as "take it again".
export type UploadKind = 'licence_front' | 'licence_back' | 'selfie' | 'coverage_proof';

/** Kept for callers: every photo goes through the standard conversion (formats.ts: JPG, PNG, HEIC, WEBP, a PDF's first page). */
export async function reencode(file: File): Promise<Blob> { return toStandardImage(file); }

const STATE: Record<string, string> = { submitted: 'In review', approved: 'Verified', rejected: 'Needs a new photo' };

export function UploadCard({ number, kind, driverId, title, hint, status, reason, details, anchor, focus, children }: {
  number: string; kind: UploadKind; driverId: string | null; title: string; hint: string; status?: string | null; reason?: string | null;
  details?: Record<string, string> | null;
  /** r48: the id the checklist's button jumps to (default up-<kind>-<driver>), and the upload it was sent to (highlighted) */
  anchor?: string; focus?: boolean; children?: React.ReactNode;
}) {
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [retake, setRetake] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  // REQ-1312: a photo that could not be sent is kept: "Send again" sends it without taking it again
  const [unsent, setUnsent] = useState<{ body: Blob; type: string } | null>(null);
  // only the newest photo's check may answer (an older one can finish after a new pick)
  const seq = useRef(0);
  const pdf = kind === 'coverage_proof';
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    seq.current++; setError(''); setRetake(''); setChecking(false); setUnsent(null); setBusy(true);
    try {
      // a PDF stays a PDF for a coverage proof; for a licence or a selfie its first page becomes the photo (formats.ts)
      const isPdf = pdf && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'));
      const body: Blob = isPdf ? file : await toStandardImage(file, pdf ? undefined : ID_TARGET_BYTES);
      if (!isPdf) setPreview(URL.createObjectURL(body));
      else setPreview(null);
      await send(body, isPdf ? 'application/pdf' : 'image/jpeg');
    } catch (err) {
      setError(err instanceof Error ? err.message : sendFailure('refused'));
    } finally {
      setBusy(false);
    }
  };
  const send = async (body: Blob, type: string) => {
    setError(''); setBusy(true); setProgress(0);
    try {
      const { link } = await sendFile({ body, link: () => createUpload(number, kind, driverId, type, body.size), confirm: (ticket) => confirmUpload(ticket, details ?? null, true), onProgress: setProgress });
      setUnsent(null); setDone(true);
      router.refresh();
      // the licence read (release 31) after the save, without holding the renter: a photo it cannot use is taken again
      if (kind === 'licence_front' || kind === 'licence_back') {
        const n = ++seq.current;
        setChecking(true);
        void checkUpload(link.ticket).then((r) => { if (n !== seq.current) return; if (r.ok && r.data?.retake) setRetake(r.data.retake); if (r.ok && r.data?.primaryMoved) router.refresh(); })
          .catch(() => undefined).finally(() => { if (n === seq.current) setChecking(false); });
      }
    } catch (err) {
      if (err instanceof SendError && err.why !== 'answer') setUnsent({ body, type });
      setError(err instanceof Error ? err.message : sendFailure('refused'));
    } finally {
      setBusy(false); setProgress(null);
    }
  };
  const shown = done && status !== 'approved' ? 'submitted' : status;
  return (
    <div className={`pt-up${focus ? ' is-focus' : ''}`} id={anchor ?? `up-${kind}${driverId ? `-${driverId}` : ''}`} data-testid={`upload-${kind}${driverId ? `-${driverId.slice(0, 8)}` : ''}`} data-focus={focus ? 'true' : undefined}>
      <div className="pt-card__head"><h3 className="d4">{title}</h3>{shown && <span className={`badge ${shown === 'approved' ? '' : shown === 'rejected' ? 'badge--red' : 'badge--outline'}`}>{!pdf && shown === 'submitted' ? 'Received' : STATE[shown] ?? shown}</span>}</div>
      <p className="small muted" id={`${id}-hint`}>{hint}</p>
      {!pdf && shown === 'submitted' && !retake && <p className="small" data-testid={`upload-sent-${kind}`}>We have it. Nothing more to send.</p>}
      {shown === 'rejected' && reason && <p className="small" role="note"><b>What to fix:</b> {reason}</p>}
      {children}
      {/* r32: two choices on a phone: the camera, or a photo or scan already on it (HEIC, WEBP, PDF too); a forced camera
          hides the photo library on an iPhone. A selfie is the camera only. */}
      {unsent && !busy && <button type="button" className="btn btn--primary btn--sm" onClick={() => void send(unsent.body, unsent.type)} data-testid={`upload-again-${kind}`}>Send again</button>}
      <label className={`btn ${!pdf && shown === 'submitted' && !retake ? 'btn--quiet' : shown || unsent ? 'btn--ghost' : 'btn--primary'} btn--sm`} htmlFor={`${id}-file`}>{busy ? (progress ? `Uploading ${progress}%` : 'Preparing the photo') : kind === 'selfie' ? (shown ? 'Retake selfie' : 'Take selfie') : shown ? 'Replace: take a photo' : 'Take a photo'}</label>
      <input id={`${id}-file`} type="file" accept={kind === 'selfie' ? 'image/*' : PHOTO_ACCEPT} capture={kind === 'selfie' ? 'user' : 'environment'}
        onChange={pick} disabled={busy} aria-describedby={`${id}-hint ${id}-err`} aria-label={`${title}: take a photo`} data-testid={`upload-camera-${kind}`} />
      {kind !== 'selfie' && <><label className="btn btn--quiet btn--sm" htmlFor={`${id}-pick`}>Choose from my photos</label>
        <input id={`${id}-pick`} type="file" accept={PHOTO_ACCEPT} onChange={pick} disabled={busy} aria-describedby={`${id}-hint ${id}-err`} aria-label={`${title}: choose from my photos${pdf ? ' or a PDF' : ''}`} data-testid={`upload-pick-${kind}`} /></>}
      {/* a local blob of the picked photo: next/image cannot optimise it */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {preview && <img className="pt-up__preview" src={preview} alt={`${title}: the photo you picked`} width={160} height={100} data-testid={`upload-preview-${kind}`} />}
      {progress !== null && <progress className="pt-up__progress" max={100} value={progress} aria-label={`${title}: uploading`} data-testid={`upload-progress-${kind}`}>{progress}%</progress>}
      {checking && !retake && <p className="small muted" role="status" data-testid={`upload-checking-${kind}`}>Saved. We check the photo in the background: you can carry on.</p>}
      {retake && <p className="alert alert--warn" role="alert" data-testid={`retake-${kind}`}><span>{retake}</span></p>}
      <p className="error" role="alert" id={`${id}-err`}>{error}</p>
    </div>
  );
}
