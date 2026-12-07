'use client';
import { useState } from 'react';
import { COMMON, OFFICIAL } from '@/features/app-words/owner-docs';
import type { Spec } from './fill';
import { readableMissing } from '@/features/onboarding/missing';

// The owner's official registry form (migration 0042): the publisher's PDF, unchanged except its empty text boxes,
// filled in this browser from the values on record (0122). It is printed and signed in ink: an official ServiceOntario
// form is never signed on screen, and its checkboxes are ticked by hand at the registry office.
export type Official = { id: string; form_code: string; title: string | null; vehicle_name: string; status: string; missing: string[]; field_values: Record<string, string | null>;
  field_map: Record<string, Spec | string>; signed_document_id: string | null };

export function OfficialForm({ f, templateHref, docBase }: { f: Official; templateHref?: string; /** staff and Admin (r34): where a signed copy opens */ docBase?: string }) {
  const staff = !!docBase;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const signed = f.status === 'signed' || f.status === 'filed';
  const download = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(templateHref ?? `/owner/documents/forms/${f.id}/template`);
      if (!r.ok) throw new Error('The form could not be opened. Try again.');
      const { fillPdf } = await import('./fill');
      const out = await fillPdf(await r.arrayBuffer(), f.field_values, f.field_map);
      const url = URL.createObjectURL(new Blob([out.bytes as unknown as BlobPart], { type: 'application/pdf' }));
      const a = document.createElement('a'); a.href = url; a.download = `${f.form_code}-${f.vehicle_name.replace(/[^\w]+/g, '-')}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setMsg({ ok: true, text: out.xfaOnly
        ? 'Downloaded. This form is an Adobe form: open it in Adobe Acrobat Reader (free) to see and print it; other PDF viewers show a blank page, as they do with the form from ServiceOntario.'
        : 'Downloaded. Check every value, then print it.' });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'The form could not be made.' }); } finally { setBusy(false); }
  };
  return (
    <div className="stack" data-testid="official-form">
      <section className="pt-card stack" aria-labelledby="of-what"><h2 className="d4" id="of-what">{staff ? 'The form, filled from the owner\'s records' : OFFICIAL.boxTitle}</h2>
        {f.missing.length > 0 && <p className="alert alert--error" role="alert"><span>{OFFICIAL.missing(staff ? f.missing : readableMissing(f.missing))}</span></p>}
        <p className="small">{OFFICIAL.body}</p>
        {staff
          ? <p className="small" data-testid="official-ink"><strong>Print ready, with no signature on it.</strong> The owner&apos;s on-screen signature is kept beside the form, never on it. Print this form for the registry: the owner ticks its boxes and signs it in ink there.</p>
          : <p className="small" data-testid="official-ink"><strong>{OFFICIAL.inkTitle}</strong> {OFFICIAL.inkBody}</p>}
        <div className="row"><button type="button" className="btn btn--primary" disabled={busy} onClick={download} data-testid="official-download">{busy ? OFFICIAL.preparing : staff ? 'Download the print-ready form' : OFFICIAL.download}</button>
          {signed && f.signed_document_id && <a className="btn btn--ghost" href={`${docBase ?? '/owner/documents'}/${f.signed_document_id}`} data-testid="official-signed-copy">{COMMON.openSignedCopy}</a>}</div>
      </section>
      {signed && <p className="small" data-testid="official-signed">{f.status === 'filed' ? OFFICIAL.filed : OFFICIAL.signedNote}</p>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </div>
  );
}
