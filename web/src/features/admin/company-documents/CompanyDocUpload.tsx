'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { companyDocumentSave } from '@/server/actions/company-documents';
import type { CompanyDocAdmin } from '@/features/company-documents/model';

// Admin > Company documents (r50, migration 5060): add a document (a kind, a title, notes, then a PDF or a text to sign with
// its signers), or, with `document`, its next version (a text starts with the signers of the version before). A text to sign goes to its page for the fill-ins.
export function CompanyDocUpload({ kinds, admins, document, title, signable, pdfSign, signers: initial = [], testId }: {
  kinds?: Array<{ key: string; label: string }>; admins: CompanyDocAdmin[]; document?: string; title?: string; signable?: boolean; /** a new version of a PDF to sign starts as one */ pdfSign?: boolean;
  /** a new version starts with the signers of the one before */ signers?: Array<{ user_id: string; role_label: string }>; testId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(!document);
  const [mode, setMode] = useState<'pdf' | 'pdfsign' | 'text'>(pdfSign || !document ? 'pdfsign' : signable ? 'text' : 'pdf');
  const [signers, setSigners] = useState<Array<{ user_id: string; role_label: string; name?: string }>>(initial.length || document ? initial : admins.map((a) => ({ user_id: a.id, role_label: 'Signer' })));
  const [name, setName] = useState(title ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  const toggle = (id: string, on: boolean) => setSigners((x) => (on ? [...x, { user_id: id, role_label: '' }] : x.filter((s) => s.user_id !== id)));
  const send = (form: FormData) => run(async () => {
    setMsg(null);
    if (document) form.set('document', document);
    form.set('mode', mode);
    form.set('signers', JSON.stringify(signers.map((s) => ({ user_id: s.user_id, role_label: s.role_label.trim() || 'Signer', ...(s.name?.trim() ? { name: s.name.trim() } : {}) }))));
    const r = await companyDocumentSave(form);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    // REQ-157: a new partner rental agreement opens on its page, where its fields are found and placed
    if (r.data.file_kind === 'signable' || (!document && form.get('kind') === 'partner_rental_agreement')) { router.push(`/admin/company-documents/${r.data.document}`); return; }
    setMsg({ ok: true, text: `Saved as version ${r.data.version}.` });
    if (document) setOpen(false);
    router.refresh();
  });
  if (!open) return <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)} data-testid={testId}>New version</button>;
  return (
    <form className="stack" data-testid={`${testId}-form`} action={send}>
      {!document && <div className="adm-grid adm-grid--2">
        <label className="field"><span className="label">Kind</span>
          <select className="select" name="kind" defaultValue={kinds?.[0]?.key} data-testid={`${testId}-kind`}>{(kinds ?? []).map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
        <label className="field"><span className="label">Title</span><input className="input" name="title" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} minLength={3} required data-testid={`${testId}-title`} /></label>
      </div>}
      <fieldset className="stack"><legend className="label">What it is</legend>
        <span className="row" style={{ gap: 'var(--s-3)', flexWrap: 'wrap' }}>
          <label className="check"><input type="radio" name="mode_pick" checked={mode === 'pdf'} onChange={() => setMode('pdf')} data-testid={`${testId}-mode-pdf`} /><span>A PDF to keep</span></label>
          <label className="check"><input type="radio" name="mode_pick" checked={mode === 'pdfsign'} onChange={() => setMode('pdfsign')} data-testid={`${testId}-mode-pdfsign`} /><span>A PDF to sign: the site finds where to sign</span></label>
          <label className="check"><input type="radio" name="mode_pick" checked={mode === 'text'} onChange={() => setMode('text')} data-testid={`${testId}-mode-text`} /><span>A text to sign in Admin</span></label>
        </span></fieldset>
      {mode !== 'text' && (
        <label className="field"><span className="label">The file (PDF, under 20 MB)</span>
          <input className="input" type="file" name="file" accept="application/pdf" data-testid={`${testId}-file`}
            onChange={(e) => { const f = e.target.files?.[0]; if (f && !name.trim() && !document) setName(f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 120)); }} /></label>)}
      {mode !== 'pdf' && (<>
        {mode === 'text' && <label className="field"><span className="label">The text (Markdown; write fill-ins as {'{{name}}'}, for example {'{{holdco_a}}'})</span>
          <textarea className="textarea" name="body_md" rows={10} maxLength={200000} data-testid={`${testId}-body`} /></label>}
        <fieldset className="stack" data-testid={`${testId}-signers`}><legend className="label">Who signs it (Admins only)</legend>
          {admins.map((a) => {
            const mine = signers.map((x, i) => ({ x, i })).filter((e) => e.x.user_id === a.id);
            return (
              <div key={a.id} className="stack">
                <label className="check"><input type="checkbox" checked={mine.length > 0} onChange={(e) => toggle(a.id, e.target.checked)} data-testid={`${testId}-signer`} /><span>{a.name}</span></label>
                {mine.map(({ x, i }) => (
                  <div key={i} className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                    {mine.length > 1 || x.name ? <input className="input" aria-label={`Name of the person signing from ${a.name}'s login`} placeholder="Name of the person signing" maxLength={120} value={x.name ?? ''}
                      onChange={(e) => setSigners((all) => all.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} data-testid={`${testId}-name`} /> : null}
                    <input className="input" aria-label={`${a.name}'s role`} placeholder="Role, for example: Principal of Side A, and for Holdco A" maxLength={160} value={x.role_label}
                      onChange={(e) => setSigners((all) => all.map((y, j) => (j === i ? { ...y, role_label: e.target.value } : y)))} data-testid={`${testId}-role`} />
                    {mine.length > 1 && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSigners((all) => all.filter((_, j) => j !== i))}>Remove</button>}
                  </div>))}
                {mine.length > 0 && mine.length < 5 && <button type="button" className="btn btn--ghost btn--sm" data-testid={`${testId}-add-person`}
                  onClick={() => setSigners((all) => { const first = all.findIndex((y) => y.user_id === a.id); const next = all.map((y, j) => (j === first && !y.name ? { ...y, name: a.name } : y)); return [...next, { user_id: a.id, role_label: '', name: '' }]; })}>
                  Another person signs from this login</button>}
              </div>
            );
          })}
        </fieldset>
      </>)}
      {!document && <label className="field"><span className="label">Notes (optional)</span><input className="input" name="notes" maxLength={2000} /></label>}
      {document && <label className="field"><span className="label">What changed (optional)</span><input className="input" name="note" maxLength={500} /></label>}
      <p className="adm-actions"><button type="submit" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined} data-testid={`${testId}-save`}>{pending ? 'Saving' : document ? 'Save the new version' : 'Add the document'}</button>
        {document && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)}>Cancel</button>}</p>
      {msg && <p className={msg.ok ? 'small' : 'error'} role={msg.ok ? 'status' : 'alert'} data-testid={`${testId}-msg`}>{msg.text}</p>}
    </form>
  );
}
