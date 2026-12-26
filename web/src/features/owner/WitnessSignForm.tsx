'use client';
import { useId, useState } from 'react';
import { WITNESS_FORM, witnessErrors } from '@/features/app-words/owner-docs';
import { useRouter } from 'next/navigation';
import { EsignFlow } from '@/features/signing/EsignFlow';
import { formCTerms } from '@/features/signing/terms';
import { initialsOf } from '@/features/signing/PackageSignForm';
import type { EsignContext, EsignMissing, EsignReady } from '@/features/signing/types';
import type { ActionResult } from '@/features/forms/schemas';
import { WhyDisabled } from '@/components/WhyDisabled';
import { ownerStepsHint, type WitnessForm, type WitnessSignInput } from './witness-sign';

// Form C and Form D signed on screen (REQ-791: one form for both). The owner signs with the signing steps of every
// signature (0193: a code to their phone or email, the reading, the consents, the drawn or typed signature; Form C also
// initials its three acknowledgments, migration 0053). Witnesses beside the owner on the same device each type their full
// name and tick the statement that they watched the owner sign: one for Form C, two for Form D (0720, the owner's decision
// of November 7, 2026: no paper signature for anyone). Part 2 of Form D is signed for CarmaCars from its stored signatures.

export function WitnessSignForm({ form, ownerName, acknowledgments = [], statement, esign, action }: {
  form: WitnessForm; ownerName: string; acknowledgments?: string[]; statement: string; esign: EsignContext;
  action: (input: WitnessSignInput) => Promise<ActionResult<{ next: string }>>;
}) {
  const id = useId().replace(/[^\w-]/g, '');
  const router = useRouter();
  const c = form === 'C', f = form.toLowerCase(), count = c ? 1 : 2;
  const [ready, setReady] = useState<EsignReady | null>(null);
  const [missing, setMissing] = useState<EsignMissing | null>(null);
  const [names, setNames] = useState<string[]>(Array(count).fill(''));
  const [saw, setSaw] = useState<boolean[]>(Array(count).fill(false));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // the error keys and field ids each form has always used (Form C: witness, saw; Form D: w1, saw1, w2, saw2)
  const keys = (i: number) => (c ? { k: 'witness', s: 'saw', input: 'w', test: `form-c-witness` } : { k: `w${i + 1}`, s: `saw${i + 1}`, input: `w${i + 1}`, test: `form-d-witness-${i + 1}` });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = witnessErrors(form, ownerName, names, saw);
    if (!ready) fe.signature = missing?.text ?? WITNESS_FORM.errSteps(ownerStepsHint(form));
    setErrs(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      const r = await action({ esign: ready!, witnesses: names.map((n) => n.trim()), statement,
        ...(c ? { initials: initialsOf(ownerName), acknowledgments: acknowledgments.map((_, i) => String(i + 1)) } : {}) });
      if (!r.ok) { setErrs({ ...(r.fieldErrors ?? {}), form: r.fieldErrors ? '' : r.message }); return; }
      router.push(r.data.next);
    } catch (x) { setErrs({ form: x instanceof Error ? x.message : 'Something went wrong. Try again.' }); } finally { setBusy(false); }
  };
  const err = (k: string) => <p className="error" role="alert" id={`${id}-${k}-err`}>{errs[k] ?? ''}</p>;
  const hint = c ? WITNESS_FORM.hintC : WITNESS_FORM.hintD;
  const witness = (i: number) => {
    const { k, s, input, test } = keys(i);
    return (
      <fieldset className="stack" key={k}><legend className="d4">{WITNESS_FORM.witnessLegend(form, i)}</legend>
        {c && <p className="small muted">{hint}</p>}
        <div className={`field${errs[k] ? ' has-error' : ''}`}><label className="label" htmlFor={`${id}-${input}`}>{WITNESS_FORM.witnessName(form, i)}</label>
          <input className="input" id={`${id}-${input}`} value={names[i]} onChange={(e) => setNames((x) => x.map((v, j) => (j === i ? e.target.value : v)))} autoComplete="off" aria-invalid={!!errs[k] || undefined} aria-describedby={`${id}-${k}-err`} data-testid={test} />{err(k)}</div>
        <label className="check"><input type="checkbox" checked={saw[i]} onChange={(e) => setSaw((x) => x.map((v, j) => (j === i ? e.target.checked : v)))} aria-invalid={!!errs[s] || undefined} aria-describedby={`${id}-${s}-err`} data-testid={`${test}-statement`} /><span>{statement}</span></label>
        {err(s)}
      </fieldset>
    );
  };
  return (
    <form className="stack" onSubmit={submit} noValidate data-testid={`form-${f}-sign`}>
      <fieldset className="stack"><legend className="d4">{WITNESS_FORM.ownerSigns}</legend>
        <EsignFlow ctx={esign} terms={c ? formCTerms(acknowledgments) : []} docsLabel={`Form ${form}`} onReady={(v, m) => { setReady(v); setMissing(m ?? null); if (v) setErrs((x) => ({ ...x, signature: '' })); }} />
        {err('signature')}
      </fieldset>
      {!c && <p className="small muted">{hint}</p>}
      {names.map((_, i) => witness(i))}
      {errs.form && <p className="alert alert--error" role="alert"><span>{errs.form}</span></p>}
      <p className="xs muted">{c ? WITNESS_FORM.legalC : WITNESS_FORM.legalD}</p>
      <><button className="btn btn--primary btn--lg btn--block" type="submit" disabled={busy || !ready} data-testid={`form-${f}-submit`} aria-describedby={`why-form${f}signform`}>{busy ? WITNESS_FORM.signing : WITNESS_FORM.button(form)}</button><WhyDisabled id={`why-form${f}signform`} why={!ready ? missing?.text ?? WITNESS_FORM.why(ownerStepsHint(form)) : null} /></>
    </form>
  );
}
