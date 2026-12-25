'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { pdfSignUpload } from '@/server/actions/pdf-sign';
import { PDF_SIGN_MAX_BYTES, signBase, signersProblem, titleOfFile, type SignerInput, type SignPortal } from './model';
import { SignersFields } from './SignersFields';

// REQ-1339: upload any PDF to have it signed. The next page finds the places to sign by itself.
export function PdfSignNew({ portal }: { portal: SignPortal }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [list, setList] = useState<SignerInput[]>([{ name: '', email: '', role_label: '', from: null }]);
  const [err, setErr] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const save = () => run(async () => {
    const problem = !file ? 'Choose the PDF.' : file.size > PDF_SIGN_MAX_BYTES ? 'The PDF must be under 10 MB.' : title.trim().length < 3 ? 'Give the document a title.' : signersProblem(list);
    setErr(problem);
    if (problem) return;
    const form = new FormData();
    form.set('portal', portal); form.set('title', title); form.set('file', file!); form.set('signers', JSON.stringify(list));
    const r = await pdfSignUpload(form).catch(() => ({ ok: false as const, message: 'The PDF did not arrive. Check your connection and try again.' }));
    if (!r.ok) { setErr(r.message); return; }
    router.push(`${signBase(portal)}/${r.data.id}`);
  });
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }} data-testid="pdf-sign-new">
      <label className="field"><span className="label">The PDF (under 10 MB)</span>
        <input className="input" type="file" accept="application/pdf" data-testid="pdf-sign-file" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title.trim()) setTitle(titleOfFile(f.name)); }} /></label>
      <label className="field"><span className="label">Title</span><input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} data-testid="pdf-sign-title" /></label>
      <SignersFields list={list} onChange={setList} />
      {err && <p className="error" role="alert" data-testid="pdf-sign-error">{err}</p>}
      <p><button type="submit" className="btn btn--primary" disabled={pending} aria-busy={pending || undefined} data-testid="pdf-sign-upload">{pending ? 'Uploading' : 'Upload and place the fields'}</button></p>
    </form>
  );
}
