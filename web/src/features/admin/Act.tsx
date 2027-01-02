'use client';
import { VinScan } from '@/features/vin/VinScan';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { adminSaveRow } from '@/server/actions/admin-portal';
import { opsAct } from '@/server/actions/ops';
import { useDoor } from './door';
import { AddressInput } from '@/features/forms/AddressInput';
import { siblingFill } from '@/features/forms/address-parts';
import { adminToast } from './shell/toast';
import { InfoTip } from '@/components/InfoTip';
import { infoText } from '@/features/info/text';
import { TypedInput } from '@/components/DateInput';
import { instantOfTorontoInput, torontoInputOf } from '@/lib/dates';

import { WhyDisabled } from '@/components/WhyDisabled';
import { RETURN_SURE, isReturnDoubt } from '@/features/handover/skip';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { moResult } from '@/portable/motion/runtime';
import { doneWord } from '@/portable/motion/feedback';
// The admin portal's action controls. One button or one form per database action: fields are typed
// (money in dollars becomes cents, a percentage becomes basis points, a local date and time becomes an
// instant), the database decides, and its refusal is shown as written. Keyboard: Enter submits, Esc
// closes a dialog.
export type FieldType = 'text' | 'textarea' | 'money' | 'number' | 'percent' | 'date' | 'datetime' | 'select' | 'bool' | 'json' | 'email' | 'tel' | 'list' | 'address'
  /** release 28: a VIN, with the barcode scan and the photo reader (features/vin/VinScan.tsx) */ | 'vin'
  /** REQ-1078: a car from a list of cars (options), with the shared search and "whose car" filter (features/car-picker) */ | 'car';
export interface Field { name: string; label: string; type?: FieldType; options?: Array<[string, string]>; required?: boolean; hint?: string; value?: unknown; placeholder?: string; wide?: boolean;
  /** For a number: the smallest and largest value allowed (the database checks the same). */
  min?: number; max?: number;
  /** set by the form: the names of the other fields, for an address field's fill (2026-10-24) */
  siblings?: string[];
  /** an address field: suggestions from every country, not only Canada (a staff member's home address) */
  anywhere?: boolean;
  /** the "i" beside the label (Release 21b): this text, a key of src/features/info/text.ts, or by itself the field's name when it is a key; false: none */
  info?: string | false }
type Result = { ok: true; data: unknown } | { ok: false; message: string; fieldErrors?: Record<string, string> };

/** A date and time field's value: Toronto wall-clock time (lib/dates.ts), never the browser's own zone. */
export function toLocalInput(iso: unknown): string {
  return typeof iso === 'string' && iso ? torontoInputOf(iso) : '';
}
/** The instant of a date and time field's value, read as Toronto time; null when it is not a date and time. */
export const fromLocalInput = instantOfTorontoInput;
function initial(f: Field): string | boolean {
  const v = f.value;
  if (f.type === 'bool') return Boolean(v);
  if (v === null || v === undefined) return '';
  if (f.type === 'money') return (Number(v) / 100).toFixed(2);
  if (f.type === 'percent') return String(Number(v) / 100);
  if (f.type === 'datetime') return toLocalInput(v);
  if (f.type === 'date') return String(v).slice(0, 10);
  if (f.type === 'json') return typeof v === 'string' ? v : JSON.stringify(v, null, 2);
  if (f.type === 'list') return Array.isArray(v) ? v.join(', ') : String(v);
  return String(v);
}
export function convert(f: Field, raw: string | boolean): { v?: unknown; err?: string } {
  if (f.type === 'bool') return { v: Boolean(raw) };
  const s = String(raw ?? '').trim();
  if (!s) return f.required ? { err: 'Required.' } : { v: null };
  switch (f.type) {
    case 'money': { const n = Number(s.replace(/[$,\s]/g, '')); return Number.isFinite(n) ? { v: Math.round(n * 100) } : { err: 'Enter an amount.' }; }
    case 'percent': { const n = Number(s.replace('%', '')); return Number.isFinite(n) ? { v: Math.round(n * 100) } : { err: 'Enter a percentage.' }; }
    case 'number': {
      const n = Number(s);
      if (!Number.isFinite(n)) return { err: 'Enter a number.' };
      if (f.min !== undefined && n < f.min) return { err: `At least ${f.min}.` };
      if (f.max !== undefined && n > f.max) return { err: `At most ${f.max}.` };
      return { v: n };
    }
    case 'datetime': { const d = fromLocalInput(s); return d ? { v: d } : { err: 'Enter a date and time.' }; }
    case 'json': try { return { v: JSON.parse(s) }; } catch { return { err: 'Not valid JSON.' }; }
    case 'list': return { v: s.split(',').map((x) => x.trim()).filter(Boolean) };
    default: return { v: s };
  }
}

// the field's "i": its own text, a catalog key, or its name when the catalog has it
function tip(f: Field) {
  if (f.info === false) return null;
  const text = f.info ? (infoText(f.info) ?? f.info) : infoText(f.name);
  return text ? <InfoTip text={text} topic={f.label.replace(/\s*\(.*$/, '')} testId={`info-${f.name}`} /> : null;
}

export function FieldInput({ f, value, set, err, idp, fill }: { f: Field; value: string | boolean; set: (v: string | boolean) => void; err?: string; idp: string;
  /** an address field: the chosen suggestion's values for this field and its siblings (city, province, postal code...) */
  fill?: (patch: Record<string, string>) => void }) {
  const id = `${idp}-${f.name}`;
  const desc = [err ? `${id}-err` : '', f.hint ? `${id}-hint` : ''].filter(Boolean).join(' ') || undefined;
  if (f.type === 'car') {
    return (
      <div className={`field adm-field${err ? ' has-error' : ''}${f.wide ? ' adm-field--wide' : ''}`}>
        <CarPicker cars={(f.options ?? []).map(([cid, label]) => ({ id: cid, label }))} value={String(value)} onChange={set} id={id} label={f.label} required={f.required}
          placeholder={f.required ? 'Choose the car' : 'None'} invalid={!!err} describedBy={desc} testId={`${idp}-${f.name}`} />
        {f.hint && <p className="hint" id={`${id}-hint`}>{f.hint}</p>}
        {err && <p className="error" role="alert" id={`${id}-err`}>{err}</p>}
      </div>
    );
  }
  if (f.type === 'bool') {
    return (
      <div className={`field adm-field${f.wide ? ' adm-field--wide' : ''}`}>
        <span className="label-line"><label className="check" htmlFor={id}><input id={id} type="checkbox" role="switch" className="switch" checked={Boolean(value)} onChange={(e) => set(e.target.checked)} aria-describedby={desc} /> <span>{f.label}</span></label>{tip(f)}</span>
        {f.hint && <p className="hint" id={`${id}-hint`}>{f.hint}</p>}
      </div>
    );
  }
  const common = { id, value: String(value), 'aria-invalid': err ? true : undefined, 'aria-describedby': desc, required: f.required, placeholder: f.placeholder };
  return (
    <div className={`field adm-field${err ? ' has-error' : ''}${f.wide || f.type === 'textarea' || f.type === 'json' ? ' adm-field--wide' : ''}`}>
      <span className="label-line"><label className="label" htmlFor={id}>{f.label}{f.type === 'money' ? ' ($)' : f.type === 'percent' ? ' (%)' : ''}</label>{tip(f)}</span>
      {f.type === 'address' ? (
        <AddressInput id={id} name={f.name} value={{ label: String(value), placeId: '' }} onChange={(x) => set(x.label)} invalid={!!err} describedBy={desc} required={f.required} placeholder={f.placeholder} testId={`${f.name}-lookup`} anywhere={f.anywhere}
          onParts={fill ? (p, label, geo) => fill(siblingFill(f.name, f.siblings ?? [f.name], p, label, geo)) : undefined} />
      ) : f.type === 'select' ? (
        <select className="select" id={id} value={String(value)} onChange={(e) => set(e.target.value)} required={f.required} aria-describedby={desc} aria-invalid={err ? true : undefined}>
          {!f.required && <option value="">None</option>}
          {(f.options ?? []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      ) : f.type === 'textarea' || f.type === 'json' ? (
        <textarea className={`input adm-textarea${f.type === 'json' ? ' pt-mono' : ''}`} rows={f.type === 'json' ? 6 : 3} {...common} onChange={(e) => set(e.target.value)} />
      ) : f.type === 'vin' ? (
        <>
          <TypedInput className="input vin-input" {...common} onChange={(e) => set(e.target.value.toUpperCase())} type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={24} />
          <VinScan prefix={`${idp}-${f.name}`} compact onVin={(vin) => set(vin)} />
        </>
      ) : (
        <TypedInput className="input" {...common} onChange={(e) => set(e.target.value)}
          type={f.type === 'date' ? 'date' : f.type === 'datetime' ? 'datetime-local' : f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : 'text'}
          inputMode={f.type === 'money' || f.type === 'percent' ? 'decimal' : f.type === 'number' ? 'numeric' : undefined} />
      )}
      {f.hint && <p className="hint" id={`${id}-hint`}>{f.hint}</p>}
      {err && <p className="error" role="alert" id={`${id}-err`}>{err}</p>}
    </div>
  );
}

function useForm(fields: Field[]) {
  const [vals, setVals] = useState<Record<string, string | boolean>>(() => Object.fromEntries(fields.map((f) => [f.name, initial(f)])));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const collect = (): Record<string, unknown> | null => {
    const out: Record<string, unknown> = {}; const e: Record<string, string> = {};
    for (const f of fields) { const r = convert(f, vals[f.name] ?? ''); if (r.err) e[f.name] = r.err; else out[f.name] = r.v; }
    setErrs(e);
    return Object.keys(e).length ? null : out;
  };
  return { vals, setVals, errs, setErrs, collect };
}

const fill = (tpl: string, data: unknown) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(String((data as Record<string, unknown> | null)?.[k] ?? '')));

/** Tells the page's "Stuck?" help (features/help, migration 0510) that an action worked or was refused. */
export const signal = (ok: boolean) => { try { window.dispatchEvent(new Event(ok ? 'cc:progress' : 'cc:error')); } catch { /* not in a browser */ } };

/** A button that runs one action, optionally after a dialog with fields or a confirmation. */
export function Act({ action, payload = {}, fields = [], label, confirm, variant = 'ghost', title, go, done = 'Done.', refresh = [], nest, testId, disabled, disabledWhy, inline, submitLabel, ops }: {
  action: string; payload?: Record<string, unknown>; fields?: Field[]; label: string; confirm?: string; variant?: 'primary' | 'ghost' | 'quiet' | 'danger';
  title?: string; go?: string; done?: string; refresh?: string[]; nest?: string; testId?: string; disabled?: boolean; /** r48 part 2: what to do first while it is greyed out */ disabledWhy?: string; inline?: boolean; submitLabel?: string;
  /** The action is one of migration 0032's (the door's ops_do), the same for an Admin and an assistant. */
  ops?: boolean;
}) {
  const door = useDoor();
  const adminAct = ops ? opsAct : door.act;
  const router = useRouter();
  const idp = useId().replace(/:/g, '');
  const [pending, start] = useTransition();
  const [res, setRes] = useState<Result | null>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  // r50 motion: the button that answers (the dialog's or the inline form's submit, else the one-press button)
  const trig = useRef<HTMLButtonElement>(null);
  const sub = useRef<HTMLButtonElement>(null);
  const f = useForm(fields);
  const names = fields.map((x) => x.name);
  // REQ-1546: a return a day or more from the booked end was refused: a tick records it; another time asks again
  const [here, setHere] = useState(false);
  const needsDialog = !inline && (fields.length > 0 || !!confirm);
  const run = () => {
    const vals = f.collect();
    if (!vals) { signal(false); return; }
    const body = nest ? { ...payload, [nest]: vals } : { ...payload, ...vals, ...(here ? { return_confirmed: true } : {}) };
    start(async () => {
      const r = (await adminAct(action, body, refresh)) as Result;
      setRes(r);
      if (!r.ok && r.fieldErrors) f.setErrs(r.fieldErrors);
      signal(r.ok);
      if (r.ok) {
        dlg.current?.close();
        // a dialog or a one-press button says what happened in a toast (the inline form shows its own line)
        if (!inline && !go && done) adminToast(done);
        // staying on the same page (a tab, a section) keeps the scroll position; only a new page starts at the top
        if (go) { const to = fill(go, r.data); router.push(to, { scroll: new URL(to, window.location.href).pathname !== window.location.pathname }); } else router.refresh();
      }
      // the success morph on the button pressed (a closed dialog hands it to the button that opened it), or the nudge
      moResult(inline || (needsDialog && !r.ok) ? sub.current : trig.current, r.ok, doneWord(submitLabel ?? label) ?? 'Done');
    });
  };
  const cls = `btn btn--sm ${variant === 'primary' ? 'btn--primary' : variant === 'danger' ? 'btn--primary adm-btn--danger' : variant === 'quiet' ? 'btn--quiet' : 'btn--ghost'}`;
  const form = (
    <form className="adm-form" noValidate onSubmit={(e) => { e.preventDefault(); run(); }} data-testid={testId ? `${testId}-form` : undefined}>
      {confirm && <p className="small">{confirm}</p>}
      {fields.length > 0 && <div className="adm-fields">{fields.map((x) => <FieldInput key={x.name} f={{ ...x, siblings: names }} idp={idp} value={f.vals[x.name] ?? ''} set={(v) => { if (x.name === 'at') setHere(false); f.setVals((s) => ({ ...s, [x.name]: v })); }} err={f.errs[x.name]}
        fill={(patch) => f.setVals((s) => ({ ...s, ...patch }))} />)}</div>}
      {res && !res.ok && <p className="alert alert--error" role="alert"><span>{res.message}</span></p>}
      {res && !res.ok && isReturnDoubt(res.message) && <label className="check"><input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} data-testid={testId ? `${testId}-here` : undefined} /> <span>{RETURN_SURE}</span></label>}
      <div className="row">
        <><button ref={sub} className={`btn btn--sm ${variant === 'danger' ? 'btn--primary adm-btn--danger' : 'btn--primary'}`} type="submit" disabled={pending || disabled} aria-busy={pending || undefined} data-mo-explicit="" data-testid={testId ? `${testId}-submit` : undefined} aria-describedby="why-act-182">{pending ? 'Working' : submitLabel ?? label}</button><WhyDisabled id="why-act-182" why={((disabled)) ? (disabledWhy ?? 'Fill in what is marked as needed on this screen first') : null} /></>
        {needsDialog && <button className="btn btn--ghost btn--sm" type="button" onClick={() => dlg.current?.close()}>Cancel</button>}
      </div>
    </form>
  );
  if (inline) return <div className="adm-inline">{form}{res?.ok && done ? <p className="small" role="status">{done}</p> : null}</div>;
  return (
    <>
      <><button ref={trig} className={cls} type="button" disabled={pending || disabled} aria-busy={pending && !needsDialog ? true : undefined} data-mo-explicit="" data-testid={testId} aria-haspopup={needsDialog ? 'dialog' : undefined}
        onClick={() => { setRes(null); if (needsDialog) dlg.current?.showModal(); else run(); }} aria-describedby="why-act-190">{pending ? 'Working' : label}</button><WhyDisabled id="why-act-190" why={((disabled)) ? (disabledWhy ?? 'Fill in what is marked as needed on this screen first') : null} /></>
      {!needsDialog && res && !res.ok && <span className="adm-err" role="alert">{res.message}</span>}
      {needsDialog && (
        <dialog ref={dlg} className="adm-dialog" aria-labelledby={`${idp}-t`} onClose={() => { setRes(null); setHere(false); }}>
          <h2 className="d4" id={`${idp}-t`}>{title ?? label}</h2>
          {form}
        </dialog>
      )}
    </>
  );
}

/** A settings row: add or change, through the allow-listed save of migration 0030. */
export function SaveForm({ table, rowKey, fields, label = 'Save', extra, testId, done = 'Saved.', compact }: {
  table: string; rowKey?: string | null; fields: Field[]; label?: string; extra?: Record<string, unknown>; testId?: string; done?: string; compact?: boolean;
}) {
  const router = useRouter();
  const idp = useId().replace(/:/g, '');
  const [pending, start] = useTransition();
  const [res, setRes] = useState<Result | null>(null);
  const f = useForm(fields);
  const [dirty, setDirty] = useState(false);
  const save = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (res?.ok) { const t = setTimeout(() => setRes(null), 4000); return () => clearTimeout(t); } }, [res]);
  return (
    <form className={`adm-form${compact ? ' adm-form--compact' : ''}`} noValidate data-testid={testId} onSubmit={(e) => {
      e.preventDefault();
      const vals = f.collect(); if (!vals) { signal(false); return; }
      // only what changed on an existing row; everything on a new one
      const send = rowKey ? Object.fromEntries(Object.entries(vals).filter(([k]) => { const x = fields.find((y) => y.name === k)!; return convert(x, initial(x)).v !== vals[k] && JSON.stringify(convert(x, initial(x)).v) !== JSON.stringify(vals[k]); })) : vals;
      if (rowKey && !Object.keys(send).length) { setRes({ ok: false, message: 'Nothing changed.' }); moResult(save.current, false); return; }
      start(async () => { const r = (await adminSaveRow(table, send, rowKey ?? null, extra)) as Result; setRes(r); signal(r.ok); moResult(save.current, r.ok, doneWord(label) ?? 'Saved'); if (r.ok) { setDirty(false); router.refresh(); } });
    }}>
      <div className="adm-fields">{fields.map((x) => <FieldInput key={x.name} f={{ ...x, siblings: fields.map((y) => y.name) }} idp={idp} value={f.vals[x.name] ?? ''} set={(v) => { setDirty(true); f.setVals((s) => ({ ...s, [x.name]: v })); }} err={f.errs[x.name]}
        fill={(patch) => { setDirty(true); f.setVals((s) => ({ ...s, ...patch })); }} />)}</div>
      {res && !res.ok && <p className="alert alert--error" role="alert"><span>{res.message}</span></p>}
      <div className="row">
        <button ref={save} className="btn btn--primary btn--sm" type="submit" disabled={pending} aria-busy={pending || undefined} data-mo-explicit="" data-testid={testId ? `${testId}-save` : undefined}>{pending ? 'Saving' : label}</button>
        {res?.ok && <span className="small" role="status">{done}</span>}
        {dirty && !res && <span className="small muted">Unsaved changes</span>}
      </div>
    </form>
  );
}
