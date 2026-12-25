'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { staffDocumentUploadFinish, staffDocumentUploadStart, staffLicenceCheck, staffLicenceUpload } from '@/server/actions/sign-now';
import { InsurerSelect } from '@/features/insurers/InsurerSelect';
import { DateInput } from '@/components/DateInput';
import { sendFile } from '@/features/uploads/send';
import { sendFailure } from '@/features/uploads/send-file';
import { realDay } from '@/lib/dates';

// Staff upload a renter's documents from the booking (migration 0183): the licence (front or back, per driver), the
// insurance policy or pink card, an insurer's authorization or claim letter, or any other document. Photos or PDFs.
type Kind = 'licence_front' | 'licence_back' | 'coverage_proof' | 'insurer_document' | 'other';
const KINDS: Array<[Kind, string]> = [['coverage_proof', 'Insurance policy or pink card'], ['licence_front', 'Licence, front'], ['licence_back', 'Licence, back'],
  ['insurer_document', 'Insurer letter (authorization, claim)'], ['other', 'Other document']];

export function StaffDocUpload({ bookingId, drivers }: { bookingId: string; drivers: Array<{ driver_id: string; full_name: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('coverage_proof');
  const [driver, setDriver] = useState(drivers[0]?.driver_id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ insurer_name: '', policy_number: '', policy_expiry: '', title: '', page_kind: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [resets, setResets] = useState(0);
  const [pending, run] = useTransition();
  const licence = kind === 'licence_front' || kind === 'licence_back';
  const upload = () => run(async () => {
    setMsg(null);
    if (!file) { setMsg({ ok: false, text: 'Choose the file first.' }); return; }
    const form = new FormData();
    form.set('booking', bookingId); form.set('kind', kind); form.set('file', file);
    let r;
    if (licence) {
      if (!driver) { setMsg({ ok: false, text: 'Choose the driver.' }); return; }
      if (file.type === 'application/pdf') { setMsg({ ok: false, text: 'A licence is a photo (JPG or PNG).' }); return; }
      form.set('driver', driver);
      r = await staffLicenceUpload(form);
    } else {
      // hotfix (BR-3): the file goes straight to private storage by a signed link; the action registers what arrived
      const type = file.type === 'application/pdf' || file.type === 'image/png' || file.type === 'image/jpeg' ? file.type
        : /\.pdf$/i.test(file.name) ? 'application/pdf' : /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg';
      const details: Record<string, string> = {};
      for (const [k, v] of Object.entries(f)) if (v.trim()) details[k] = v.trim();
      if (details.policy_expiry && !realDay(details.policy_expiry)) { setMsg({ ok: false, text: 'Enter the policy expiry as a date, for example 2027-03-31.' }); return; }
      try {
        await sendFile({ body: file, link: () => staffDocumentUploadStart(bookingId, kind, type, file.size), confirm: (ticket) => staffDocumentUploadFinish(ticket, details) });
        r = { ok: true as const, data: null };
      } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : sendFailure('refused') }); return; }
    }
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: 'Uploaded. It is on the booking; review it with Review documents.' });
    // REQ-886: the licence reader runs after the upload; a photo it could not use is asked for again then
    const check = (r.data as { check?: string | null } | null)?.check;
    if (check) void staffLicenceCheck(check).then((c) => { if (c.ok && c.data?.retake) setMsg({ ok: false, text: c.data.retake }); }).catch(() => undefined);
    setFile(null); setF({ insurer_name: '', policy_number: '', policy_expiry: '', title: '', page_kind: '' }); setResets((n) => n + 1); router.refresh();
  });
  if (!open) return <button className="btn btn--ghost btn--sm" type="button" onClick={() => setOpen(true)} data-testid="sdu-open">Upload a document</button>;
  return (
    <div className="stack" data-testid="staff-doc-upload">
      <div className="adm-fields">
        <div className="field adm-field"><label className="label" htmlFor="sdu-kind">Document</label>
          <select className="input" id="sdu-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} data-testid="sdu-kind">
            {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        {licence && <div className="field adm-field"><label className="label" htmlFor="sdu-driver">Driver</label>
          <select className="input" id="sdu-driver" value={driver} onChange={(e) => setDriver(e.target.value)} data-testid="sdu-driver">
            {drivers.map((d) => <option key={d.driver_id} value={d.driver_id}>{d.full_name}</option>)}</select></div>}
        {kind === 'coverage_proof' && <>
          <div className="field adm-field"><label className="label" htmlFor="sdu-page">Which page (1401)</label>
            <select className="input" id="sdu-page" value={f.page_kind} onChange={(e) => setF((s) => ({ ...s, page_kind: e.target.value }))} data-testid="sdu-page">
              <option value="">The whole policy</option><option value="pink_slip">Pink slip</option><option value="endorsement">OPCF 27 endorsement page</option>
              <option value="card_benefit">Card benefit document</option></select></div>
          <div className="field adm-field"><label className="label" htmlFor="sdu-ins">Insurer (optional)</label>
            <InsurerSelect key={resets} id="sdu-ins" value={f.insurer_name} onChange={(v) => setF((s) => ({ ...s, insurer_name: v }))} testId="sdu-ins" /></div>
          <div className="field adm-field"><label className="label" htmlFor="sdu-pol">Policy number (optional)</label>
            <input className="input" id="sdu-pol" value={f.policy_number} onChange={(e) => setF((s) => ({ ...s, policy_number: e.target.value }))} /></div>
          <div className="field adm-field"><label className="label" htmlFor="sdu-exp">Policy expiry (optional)</label>
            <DateInput className="input" id="sdu-exp" type="date" value={f.policy_expiry} onChange={(e) => setF((s) => ({ ...s, policy_expiry: e.target.value }))} /></div></>}
        {(kind === 'insurer_document' || kind === 'other') && <div className="field adm-field"><label className="label" htmlFor="sdu-title">Name (optional)</label>
          <input className="input" id="sdu-title" value={f.title} onChange={(e) => setF((s) => ({ ...s, title: e.target.value }))} /></div>}
        <div className="field adm-field"><label className="label" htmlFor="sdu-file">File (photo or PDF, up to 15 MB)</label>
          <input className="input" id="sdu-file" type="file" accept={licence ? 'image/jpeg,image/png' : 'image/jpeg,image/png,application/pdf'}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="sdu-file" /></div>
      </div>
      <div className="row"><button className="btn btn--sm" type="button" disabled={pending} onClick={upload} data-testid="sdu-save">{pending ? 'Uploading…' : 'Upload'}</button>
        <button className="btn btn--ghost btn--sm" type="button" onClick={() => { setOpen(false); setMsg(null); }}>Close</button></div>
      {msg && <p className={`small${msg.ok ? '' : ' form-error'}`} role="status" data-testid="sdu-msg">{msg.text}</p>}
    </div>
  );
}
