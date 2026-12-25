'use client';
import { useMemo, useState, useTransition } from 'react';
import { PdfLayoutEditor } from '@/features/admin/company-documents/PdfLayoutEditor';
import { parseLayout } from '@/features/company-documents/pdf-layout';
import { SignaturePad } from '@/features/portal/SignaturePad';
import { pdfSignSign } from '@/server/actions/pdf-sign';
import { PDF_SIGN_CONSENT, textPlaces, type SignLink } from './model';

// REQ-1339: a signer reads the PDF and signs it from their link, with no account: the full name typed, the signature drawn
// (REQ-186: both) and the tick. Their own places are marked on the pages; the signed copy comes by email.
export function SignDocument({ token, link }: { token: string; link: SignLink }) {
  const texts = useMemo(() => textPlaces(parseLayout(link.layout)), [link.layout]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState('');
  const [drawn, setDrawn] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ complete: boolean } | null>(null);
  const [pending, run] = useTransition();
  const file = `/sign/document/${token}/file`;
  const sign = () => run(async () => {
    const empty = texts.find((x) => !answers[x.key]?.trim());
    const problem = empty ? `Fill in: ${empty.label}.` : typed.trim().length < 3 ? 'Type your full legal name.' : !drawn ? 'Draw your signature in the box.' : !agreed ? 'Tick that you agree to sign electronically.' : null;
    setErr(problem);
    if (problem) return;
    const r = await pdfSignSign(token, { typedName: typed, drawn: drawn!, agreed, answers }).catch(() => ({ ok: false as const, message: 'Not signed: check your connection and try again.' }));
    if (!r.ok) { setErr(r.message); return; }
    setDone(r.data);
    window.scrollTo({ top: 0 });
  });
  if (done) return (
    <div className="alert alert--ok" role="status" data-testid="sign-doc-done"><span className="alert__title">Signed</span>
      <span>{done.complete ? 'Everyone has signed. The signed copy is on its way to your email.' : 'Thank you. The signed copy comes to your email once everyone has signed.'}</span></div>
  );
  return (<>
    <section className="pt-card stack" aria-labelledby="sd-read"><h2 className="d4" id="sd-read">Read the document</h2>
      <PdfLayoutEditor source={file} signers={Array.from({ length: link.place + 1 }, (_, i) => ({ name: i === link.place ? 'you' : '', role_label: '' }))} initial={link.layout} readOnly mine={link.place} />
      <p className="small"><a className="link" href={file} target="_blank" rel="noopener noreferrer" data-testid="sign-doc-open">Open the PDF</a></p>
    </section>
    <form className="pt-card stack" aria-labelledby="sd-sign" onChange={() => setErr(null)} onSubmit={(e) => { e.preventDefault(); sign(); }} data-testid="sign-doc-form"><h2 className="d4" id="sd-sign">Sign it</h2>
      {texts.map((x) => <label key={x.key} className="field"><span className="label">{x.label}</span><input className="input" maxLength={200} value={answers[x.key] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [x.key]: e.target.value }))} data-testid="sign-doc-text" /></label>)}
      <label className="field"><span className="label">Your full legal name</span><input className="input" maxLength={80} autoComplete="name" value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="sign-doc-name" /></label>
      <div className="field"><span className="label" id="sd-pad">Draw your signature</span><SignaturePad id="sign-doc-pad" onChange={(png) => { setDrawn(png); if (png) setErr(null); }} label="Draw your signature" /></div>
      <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} data-testid="sign-doc-agree" /><span>{PDF_SIGN_CONSENT}</span></label>
      {err && <p className="error" role="alert" data-testid="sign-doc-error">{err}</p>}
      <p><button type="submit" className="btn btn--primary" disabled={pending} aria-busy={pending || undefined} data-testid="sign-doc-submit">{pending ? 'Signing' : 'Sign the document'}</button></p>
      <p className="small muted">Your signature is kept with the time, your IP address and your device.</p>
    </form>
  </>);
}
