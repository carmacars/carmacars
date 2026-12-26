'use client';
import { playMoment } from '@/features/motion/moment';
import { useState } from 'react';
import { signAgreement, signAsDriver } from '@/server/actions/portal';
import type { Consent } from '@/features/agreement/model';
import type { Clause } from '@/features/agreement/extra';
import { EsignFlow, showMissing } from '@/features/signing/EsignFlow';
import type { EsignMissing, EsignReady } from '@/features/signing/types';
import { useWhenSaved } from '@/features/signing/when-saved';
import { useAct } from './useAct';
import { useKept } from '@/lib/use-kept';

// The rental agreement's signature: the four statements of Part 6 stay on screen word for word, and one tap on "All
// four" ticks them; then the signature that holds up (0154): the code, the reading, the initials on the key terms, the
// consents and the drawn signature (EsignFlow); one button.
export function SignForm({ number, token, sha, companionSha, partnerShas = [], consents, legalName, button, onDone, terms }: { number?: string; token?: string; sha: string; companionSha?: string | null;
  /** REQ-157: the partner agreements signed in the same session (their SHA-256; a change starts a new session) */ partnerShas?: string[]; consents: Consent[]; legalName: string; button: string; onDone?: () => void; fixNameHref?: string; terms: Clause[] }) {
  // kept for this exact text: a changed agreement starts with nothing ticked
  const [kept, setKept, drop] = useKept<string[]>(`agree.${sha}.${companionSha ?? ''}.${partnerShas.join('.')}`, []);
  const ticked = new Set(kept);
  const setTicked = (n: Set<string>) => setKept([...n]);
  const [sig, setSig] = useState<EsignReady | null>(null);
  const [missing, setMissing] = useState<EsignMissing | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const a = useAct();
  const err = (k: string) => local[k] ?? a.err(k);
  const all = consents.every((c) => ticked.has(c.code));
  const submit = () => {
    const fe: Record<string, string> = {};
    if (!all) fe.consents = consents.length > 1 ? `Tick the ${consents.length === 4 ? 'four' : consents.length} statements (one tap on "All ${consents.length === 4 ? 'four' : consents.length}").` : 'Tick the statement.';
    // REQ-671: the error names the first step still missing and the page scrolls to it
    if (!sig) fe.signature = missing?.text ?? 'Finish the signing steps above.';
    setLocal(fe);
    if (Object.keys(fe).length) { requestAnimationFrame(() => { if (!all) document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); else showMissing(missing); }); return; }
    const input = { consents: [...ticked], sha, companionSha: companionSha ?? undefined, session: sig!.session, drawnPath: sig!.method === 'drawn' ? sig!.drawnPath : undefined, typedName: sig!.method === 'typed' ? sig!.typedName : undefined };
    a.run(() => (token ? signAsDriver(token, input) : signAgreement(number!, input)), (r) => { if (r.ok) { drop(); playMoment('signed'); onDone?.(); } });
  };
  const saved = useWhenSaved(sig, missing, submit);
  const press = (e: React.FormEvent) => { e.preventDefault(); if (all && saved.hold()) setLocal({}); else submit(); };
  return (
    <form className="stack-lg" noValidate onSubmit={press} aria-label="Sign the rental agreement">
      <fieldset className="pt-consents" aria-describedby="pt-consents-err" aria-invalid={!!err('consents') || undefined} tabIndex={-1}>
        <legend>Before you sign</legend>
        {consents.length > 1 && (
          <label className="check pk-all"><input type="checkbox" checked={all} onChange={(e) => { setTicked(e.target.checked ? new Set(consents.map((c) => c.code)) : new Set()); setLocal((l) => ({ ...l, consents: '' })); }} data-testid="consents-all" data-guide="consents-all" />
            <span><b>All {consents.length === 4 ? 'four' : consents.length}</b>: I agree to each statement below</span></label>
        )}
        <div className="pk-statements">
          {consents.map((c) => (
            <label key={c.code} className="check">
              <input type="checkbox" name="consent" value={c.code} checked={ticked.has(c.code)} onChange={(e) => { const n = new Set(ticked); if (e.target.checked) n.add(c.code); else n.delete(c.code); setTicked(n); setLocal((l) => ({ ...l, consents: '' })); }} />
              <span><b>{c.n}. {c.title}.</b> {c.text}</span>
            </label>
          ))}
        </div>
        <p className="error" role="alert" id="pt-consents-err">{err('consents') ?? ''}</p>
      </fieldset>
      <div className={`field${err('signature') ? ' has-error' : ''}`}>
        {/* a re-rendered agreement (details saved) is a new document: its own session */}
        <EsignFlow key={`${sha}:${companionSha ?? ''}:${partnerShas.join(',')}`} ctx={token ? { kind: 'driver', token } : { kind: 'renter', number: number! }} terms={terms}
          docsLabel={partnerShas.length || companionSha ? (partnerShas.length + (companionSha ? 1 : 0) > 1 ? 'all the agreements above' : 'both agreements') : 'the agreement'}
          onReady={(v, m) => { setSig(v); setMissing(m ?? null); if (v) setLocal((l) => ({ ...l, signature: '' })); }} />
        <span className="vh">{legalName}</span>
        <p className="error" role="alert" id="pt-sig-err">{err('signature') ?? ''}</p>
      </div>
      {a.res && !a.res.ok && !a.res.fieldErrors && <p className="alert alert--error" role="alert"><span>{a.res.message}</span></p>}
      {a.res?.ok && token ? <p className="alert alert--ok" role="status"><span className="alert__title">Accepted</span><span>Thank you. You have accepted the rental agreement.</span></p>
        : <button className="btn btn--primary btn--lg btn--block" type="submit" disabled={a.pending || saved.waiting} data-testid="rental-sign" data-guide="rental-sign">{a.pending || saved.waiting ? 'Signing' : button}</button>}
    </form>
  );
}
