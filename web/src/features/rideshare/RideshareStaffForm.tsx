'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { useAct } from '@/features/portal/useAct';
import { markRideshareReady, uploadRideshareFile } from '@/server/actions/ops-uploads';
import { RIDESHARE_FILE_KINDS, RIDESHARE_WAIT, type RideshareFacts, type RideshareFile } from './model';

// REQ-1024: staff make the insurance slip and the safety certificate by hand: upload each file here, then Mark ready. The renter is emailed.
export function RideshareStaffForm({ booking, request }: { booking: string; request: RideshareFacts['requests'][number] }) {
  const [kind, setKind] = useState<RideshareFile['kind']>('insurance_slip');
  const file = useRef<HTMLInputElement>(null);
  const a = useAct<{ document_id: string; kind: string }>();
  const router = useRouter();
  const ready = request.status === 'ready';
  const upload = () => {
    const f = file.current?.files?.[0];
    if (!f || a.pending) return;
    const form = new FormData();
    form.set('file', f); form.set('request', request.id); form.set('kind', kind); form.set('booking', booking);
    a.run(() => uploadRideshareFile(form), (r) => { if (r.ok) { if (file.current) file.current.value = ''; router.refresh(); } });
  };
  return (
    <div className="pt-card stack" data-testid="rideshare-staff-request" data-status={request.status}>
      <h2 className="d4">{request.labels.join(', ')}: {ready ? 'ready' : `to make (${RIDESHARE_WAIT})`}</h2>
      {request.files.length > 0 && <ul className="small">{request.files.map((x) => <li key={x.id}><Link prefetch={false} className="link" href={`/staff/documents/${x.document_id}`}>{x.label}</Link></li>)}</ul>}
      {!ready && <>
        <div className="row" style={{ gap: 'var(--s-3)', flexWrap: 'wrap', alignItems: 'end' }}>
          <div className="field"><label className="label" htmlFor={`rs-kind-${request.id}`}>Document</label>
            <select className="input" id={`rs-kind-${request.id}`} value={kind} onChange={(e) => setKind(e.target.value as RideshareFile['kind'])} data-testid="rideshare-kind">
              {RIDESHARE_FILE_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="field"><label className="label" htmlFor={`rs-file-${request.id}`}>File (PDF or photo)</label>
            <input className="input" id={`rs-file-${request.id}`} type="file" accept="application/pdf,image/jpeg,image/png" ref={file} data-testid="rideshare-file-input" /></div>
          <button className="btn btn--sm" type="button" disabled={a.pending} onClick={upload} data-testid="rideshare-upload">{a.pending ? 'Uploading' : 'Upload'}</button>
        </div>
        {a.res && !a.res.ok && <p className="alert alert--warn" role="alert"><span>{a.res.message}</span></p>}
        <MarkReady booking={booking} id={request.id} disabled={request.files.length === 0} />
      </>}
    </div>
  );
}

function MarkReady({ booking, id, disabled }: { booking: string; id: string; disabled: boolean }) {
  const a = useAct();
  const router = useRouter();
  return (
    <div className="stack">
      {a.res && !a.res.ok && <p className="alert alert--warn" role="alert"><span>{a.res.message}</span></p>}
      <p><button className="btn btn--primary btn--sm" type="button" disabled={disabled || a.pending} data-testid="rideshare-ready"
        onClick={() => a.run(() => markRideshareReady(id, booking), (r) => { if (r.ok) router.refresh(); })}>{a.pending ? 'Marking' : 'Mark ready and email the renter'}</button></p>
    </div>
  );
}
