'use client';
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { confirmOwnerUpload, createOwnerUpload } from '@/server/actions/owner';
import { toStandardImage } from '@/features/uploads/standard-image';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { sendFile } from '@/features/uploads/send';
import { sendFailure } from '@/features/uploads/send-file';

// A vehicle document from a phone camera or a file: photos are re-encoded in the browser (which strips
// location data), sent straight to private storage with a short-lived link, then checked and recorded.
/** r50 (4511): the owner pipeline's documents too (the licence, the lender's letter, corporate documents, UVIP, certificate, new permit) */
export type UploadKind = 'ownership_permit' | 'finance_party_permission' | 'owner_insurance_proof' | 'owner_id' | 'lien_payout_letter' | 'corporate_documents' | 'uvip' | 'safety_certificate' | 'new_registration';
export function OwnerUpload({ vehicleId, kind, title, hint, done }: { vehicleId: string; kind: UploadKind; title: string; hint: string; done: boolean }) {
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(0);
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!files.length) return;
    setError(''); setBusy(true);
    try {
      for (const file of files.slice(0, 4)) {
        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        const body: Blob = isPdf ? file : await toStandardImage(file);
        await sendFile({ body, link: () => createOwnerUpload(vehicleId, kind, isPdf ? 'application/pdf' : 'image/jpeg', body.size), confirm: confirmOwnerUpload });
        setSent((n) => n + 1);
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : sendFailure('refused'));
    } finally { setBusy(false); }
  };
  const have = done || sent > 0;
  return (
    <div className="pt-up" data-testid={`owner-upload-${kind}`}>
      <div className="pt-card__head"><h3 className="d4">{title}</h3>{have && <span className="badge badge--outline">Received</span>}</div>
      <p className="small muted" id={`${id}-hint`}>{hint}</p>
      <label className={`btn ${have ? 'btn--ghost' : 'btn--primary'} btn--sm`} htmlFor={`${id}-file`}>{busy ? 'Uploading' : have ? 'Add another page' : 'Take photos or choose files'}</label>
      <input id={`${id}-file`} type="file" multiple accept={PHOTO_ACCEPT} onChange={pick} disabled={busy} aria-describedby={`${id}-hint ${id}-err`} aria-label={`${title}: choose photos or a PDF`} />
      <p className="error" role="alert" id={`${id}-err`}>{error}</p>
    </div>
  );
}
