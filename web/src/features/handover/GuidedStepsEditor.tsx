'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { adminSaveRow } from '@/server/actions/admin-portal';
import { moveItem } from '@/features/listing/extra-order';
import { MAX_STEPS, OUTLINES, STANDARD_STEPS, newStepKey, stepsOf, stepsProblem, type GuidedStep, type Outline } from './steps';

// REQ-955 (7591): the renter's guided check-in photos, step by step, as an Admin wants them: add, rename, reorder, remove, the
// instruction and the outline over the camera. Saved as one value (program_settings.guided_photo_steps); empty = the standard list.
export function GuidedStepsEditor({ value }: { value: GuidedStep[] | null }) {
  const router = useRouter();
  const [list, setList] = useState<GuidedStep[]>(() => [...stepsOf(value)]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, x: Partial<GuidedStep>) => setList((l) => l.map((s, j) => (j === i ? { ...s, ...x } : s)));
  const save = (steps: GuidedStep[] | null) => {
    const clean = steps?.map((s) => ({ ...s, label: s.label.trim(), how: s.how.trim() })) ?? null;
    const problem = clean && stepsProblem(clean);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    start(async () => {
      const r = await adminSaveRow('program_settings', { guided_photo_steps: clean }, 'current');
      setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: r.message });
      if (r.ok) { setList(clean ?? [...STANDARD_STEPS]); router.refresh(); }
    });
  };
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); save(list); }} data-testid="guided-steps">
      <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>{list.map((s, i) => (
        <li key={s.key} className="gs-row" data-testid="guided-step">
          <div className="field"><label className="label" htmlFor={`gs-l-${s.key}`}>Step {i + 1}</label>
            <input className="input" id={`gs-l-${s.key}`} maxLength={60} value={s.label} onChange={(e) => set(i, { label: e.target.value })} /></div>
          <div className="field"><label className="label" htmlFor={`gs-h-${s.key}`}>Instruction</label>
            <input className="input" id={`gs-h-${s.key}`} maxLength={200} value={s.how} onChange={(e) => set(i, { how: e.target.value })} /></div>
          <div className="field"><label className="label" htmlFor={`gs-o-${s.key}`}>Outline</label>
            <select className="select" id={`gs-o-${s.key}`} value={s.outline} onChange={(e) => set(i, { outline: e.target.value as Outline })}>{OUTLINES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="row">
            <button className="btn btn--quiet btn--sm" type="button" disabled={i === 0} aria-label={`Move ${s.label || `step ${i + 1}`} up`} onClick={() => setList(moveItem(list, i, i - 1))}>Up</button>
            <button className="btn btn--quiet btn--sm" type="button" disabled={i === list.length - 1} aria-label={`Move ${s.label || `step ${i + 1}`} down`} onClick={() => setList(moveItem(list, i, i + 1))}>Down</button>
            <button className="btn btn--quiet btn--sm" type="button" aria-label={`Remove ${s.label || `step ${i + 1}`}`} onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</button></div>
        </li>))}</ol>
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <div className="row">
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="guided-steps-save">{pending ? 'Saving' : 'Save the steps'}</button>
        <button className="btn btn--ghost btn--sm" type="button" disabled={pending || list.length >= MAX_STEPS} data-testid="guided-steps-add" onClick={() => setList([...list, { key: newStepKey(list), label: '', how: '', outline: '' }])}>Add a step</button>
        {value && <button className="btn btn--quiet btn--sm" type="button" disabled={pending} onClick={() => save(null)}>Use the standard list</button>}
      </div>
    </form>
  );
}
