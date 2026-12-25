'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { pdfSignSigners, pdfSignStep } from '@/server/actions/pdf-sign';
import { signersProblem, type SignerInput, type SignPortal } from './model';
import { SignersFields } from './SignersFields';

type Msg = { ok: boolean; text: string } | null;
const SignMsg = ({ m }: { m: Msg }) => (m ? <p className={m.ok ? 'small' : 'error'} role={m.ok ? 'status' : 'alert'} data-testid="pdf-sign-msg">{m.text}</p> : null);

// REQ-1339: a draft's signers, changed before it is sent. Everyone who stays keeps their places on the pages.
export function PdfSignSigners({ portal, id, signers }: { portal: SignPortal; id: string; signers: SignerInput[] }) {
  const router = useRouter();
  const [list, setList] = useState(signers);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useTransition();
  const save = () => run(async () => {
    const problem = signersProblem(list);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const r = await pdfSignSigners(portal, id, list);
    setMsg(r.ok ? { ok: true, text: 'Signers saved.' } : { ok: false, text: r.message });
    if (r.ok) { setList((l) => l.map((s, i) => ({ ...s, from: i }))); router.refresh(); }
  });
  return (<div className="stack">
    <SignersFields list={list} onChange={setList} />
    <p><button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={save} data-testid="pdf-sign-save-signers">{pending ? 'Saving' : 'Save the signers'}</button></p>
    <SignMsg m={msg} />
  </div>);
}

/** Remind (a new link to everyone still waiting, or to one signer) and void (asked twice). */
export function PdfSignSteps({ portal, id, canRemind, draft }: { portal: SignPortal; id: string; canRemind: boolean; draft: boolean }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useTransition();
  const go = (step: 'remind' | 'void') => run(async () => {
    const r = await pdfSignStep(portal, id, step);
    setAsk(false);
    setMsg(r.ok ? { ok: true, text: step === 'remind' ? 'Reminder sent, with a new link.' : draft ? 'Draft removed.' : 'Voided: the links no longer work.' } : { ok: false, text: r.message });
    if (r.ok) router.refresh();
  });
  return (<div className="stack">
    <p className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
      {canRemind && <button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={() => go('remind')} data-testid="pdf-sign-remind">Remind who is waiting</button>}
      {!ask ? <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => setAsk(true)} data-testid="pdf-sign-void">{draft ? 'Discard this draft' : 'Void it'}</button>
        : <><button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => go('void')} data-testid="pdf-sign-void-yes">{draft ? 'Yes, discard it' : 'Yes, void it for everyone'}</button>
          <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => setAsk(false)}>Keep it</button></>}
    </p>
    <SignMsg m={msg} />
  </div>);
}
