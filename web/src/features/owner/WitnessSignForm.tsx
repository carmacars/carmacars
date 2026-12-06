'use client';
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { EsignFlow } from '@/features/signing/EsignFlow';
import { formCTerms } from '@/features/signing/terms';
import { initialsOf } from '@/features/signing/PackageSignForm';
import type { EsignContext, EsignReady } from '@/features/signing/types';
import type { ActionResult } from '@/features/forms/schemas';
import { WhyDisabled } from '@/components/WhyDisabled';
import { ownerStepsHint, type WitnessForm, type WitnessSignInput } from './witness-sign';

// Form C and Form D signed on screen (REQ-791: one form for both). The owner signs with the signing steps of every
// signature (0193: a code to their phone or email, the reading, the consents, the drawn or typed signature; Form C also
// initials its three acknowledgments, migration 0053). Witnesses beside the owner on the same device each type their full
// name and tick the statement that they watched the owner sign: one for Form C, two for Form D (0720, the owner's decision
// of November 7, 2026: no paper signature for anyone). Part 2 of Form D is signed for CarmaCars from its stored signatures.
const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

export function WitnessSignForm({ form, ownerName, acknowledgments = [], statement, esign, action }: {
  form: WitnessForm; ownerName: string; acknowledgments?: string[]; statement: string; esign: EsignContext;
  action: (input: WitnessSignInput) => Promise<ActionResult<{ next: string }>>;
}) {
  const id = useId().replace(/[^\w-]/g, '');
  const router = useRouter();
  const c = form === 'C', f = form.toLowerCase(), count = c ? 1 : 2;
  const [ready, setReady] = useState<EsignReady | null>(null);
  const [names, setNames] = useState<string[]>(Array(count).fill(''));
  const [saw, setSaw] = useState<boolean[]>(Array(count).fill(false));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // the error keys and field ids each form has always used (Form C: witness, saw; Form D: w1, saw1, w2, saw2)
  const keys = (i: number) => (c ? { k: 'witness', s: 'saw', input: 'w', test: `form-c-witness` } : { k: `w${i + 1}`, s: `saw${i + 1}`, input: `w${i + 1}`, test: `form-d-witness-${i + 1}` });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (!ready) fe.signature = `Finish the owner's signing steps: ${ownerStepsHint(form)}.`;
    names.forEach((v, i) => {
      const { k } = keys(i);
      if (v.trim().length < 3) fe[k] = 'The witness types their full name.';
      else if (norm(v) === norm(ownerName)) fe[k] = 'The witness is another adult, not the owner.';
    });
    const [a = '', b = ''] = names;
    if (count === 2 && !fe.w2 && b.trim().length >= 3 && norm(a) === norm(b)) fe.w2 = 'The two witnesses are two different people.';
    saw.forEach((v, i) => { if (!v) fe[keys(i).s] = c ? 'The witness ticks the statement.' : `The ${i ? 'second' : 'first'} witness ticks the statement.`; });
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
  const hint = c ? 'Hand the phone or computer to your witness: an adult who watched you sign just now.' : 'Hand the phone or computer to each witness in turn: two adults who watched you sign just now.';
  const witness = (i: number) => {
    const { k, s, input, test } = keys(i);
    const n = c ? '' : ` ${i + 1}`;
    return (
      <fieldset className="stack" key={k}><legend className="d4">{i + 2}. {c ? 'The witness' : `Witness${n}`}, beside you on this device</legend>
        {c && <p className="small muted">{hint}</p>}
        <div className={`field${errs[k] ? ' has-error' : ''}`}><label className="label" htmlFor={`${id}-${input}`}>Witness{n}, full name</label>
          <input className="input" id={`${id}-${input}`} value={names[i]} onChange={(e) => setNames((x) => x.map((v, j) => (j === i ? e.target.value : v)))} autoComplete="off" aria-invalid={!!errs[k] || undefined} aria-describedby={`${id}-${k}-err`} data-testid={test} />{err(k)}</div>
        <label className="check"><input type="checkbox" checked={saw[i]} onChange={(e) => setSaw((x) => x.map((v, j) => (j === i ? e.target.checked : v)))} aria-invalid={!!errs[s] || undefined} aria-describedby={`${id}-${s}-err`} data-testid={`${test}-statement`} /><span>{statement}</span></label>
        {err(s)}
      </fieldset>
    );
  };
  return (
    <form className="stack" onSubmit={submit} noValidate data-testid={`form-${f}-sign`}>
      <fieldset className="stack"><legend className="d4">1. The owner signs</legend>
        <EsignFlow ctx={esign} terms={c ? formCTerms(acknowledgments) : []} docsLabel={`Form ${form}`} onReady={(v) => { setReady(v); if (v) setErrs((x) => ({ ...x, signature: '' })); }} />
        {err('signature')}
      </fieldset>
      {!c && <p className="small muted">{hint}</p>}
      {names.map((_, i) => witness(i))}
      {errs.form && <p className="alert alert--error" role="alert"><span>{errs.form}</span></p>}
      <p className="xs muted">{c ? 'By pressing Sign, the owner signs Form C electronically and the witness confirms they saw it, each with the same effect as signing on paper. We record the time, the IP address and the device.'
        : 'By pressing Sign, the owner signs Form D electronically and each witness confirms they saw it. We record the time, the IP address and the device. CarmaCars signs Part 2 from its stored signatures at the same moment.'}</p>
      <><button className="btn btn--primary btn--lg btn--block" type="submit" disabled={busy || !ready} data-testid={`form-${f}-submit`} aria-describedby={`why-form${f}signform`}>{busy ? 'Signing' : `Sign Form ${form}`}</button><WhyDisabled id={`why-form${f}signform`} why={!ready ? `Finish the owner's signing steps above first: ${ownerStepsHint(form)}` : null} /></>
    </form>
  );
}
