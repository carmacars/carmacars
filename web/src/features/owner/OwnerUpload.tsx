'use client';
import { useEffect, useId } from 'react';
import { useRouter } from 'next/navigation';
import { useOutbox } from '@/features/uploads/outbox';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';

// A vehicle document from a phone camera or a file: photos are re-encoded in the browser (which strips location data)
// and sent straight to private storage with a short-lived link, behind the person (features/uploads), then recorded.

/** r50 (4511): the owner pipeline's documents too (the licence, the lender's letter, corporate documents, UVIP, certificate, new permit) */
export type UploadKind = 'ownership_permit' | 'finance_party_permission' | 'owner_insurance_proof' | 'owner_id' | 'lien_payout_letter' | 'corporate_documents' | 'uvip' | 'safety_certificate' | 'new_registration';
export function OwnerUpload({ vehicleId, kind, title, hint, done }: { vehicleId: string; kind: UploadKind; title: string; hint: string; done: boolean }) {
  const id = useId();
  const router = useRouter();
  const box = useOutbox();
  const group = `owner-doc:${vehicleId}:${kind}`;
  const jobs = box.group(group);
  const busy = jobs.filter((j) => j.state !== 'done' && !(j.state === 'failed' && !j.retry)).length;
  const error = jobs.find((j) => j.state === 'failed' && !j.retry)?.error ?? '';
  // all arrived: the page reads the document's new state; the arrived ones stay listed until the next pick
  const arrived = jobs.filter((j) => j.state === 'done').length;
  useEffect(() => { if (arrived && arrived === jobs.length) router.refresh(); }, [arrived, jobs.length, router]);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])].slice(0, 4);
    e.target.value = '';
    // what is finished with leaves the list; pages still on their way stay
    for (const j of jobs) if (j.state === 'done' || (j.state === 'failed' && !j.retry)) void box.remove(j.id);
    files.forEach((f) => void box.add({ group, name: f.name, blob: f, sender: 'owner-doc', args: { vehicle: vehicleId, kind } }));
  };
  const have = done || arrived > 0;
  return (
    <div className="pt-up" data-testid={`owner-upload-${kind}`}>
      <div className="pt-card__head"><h3 className="d4">{title}</h3>{have && <span className="badge badge--outline">Received</span>}</div>
      <p className="small muted" id={`${id}-hint`}>{hint}</p>
      <label className={`btn ${have ? 'btn--ghost' : 'btn--primary'} btn--sm`} htmlFor={`${id}-file`}>{busy ? `Sending ${busy}: you can carry on` : have ? 'Add another page' : 'Take photos or choose files'}</label>
      <input id={`${id}-file`} type="file" multiple accept={PHOTO_ACCEPT} onChange={pick} aria-describedby={`${id}-hint ${id}-err`} aria-label={`${title}: choose photos or a PDF`} />
      <p className="error" role="alert" id={`${id}-err`}>{error}</p>
    </div>
  );
}
