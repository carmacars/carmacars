import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Animated, Switch, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Check, Field as KitField, Notice, Row, Small } from '@/ui/kit';
import { usePortalAct, type ActResult } from '@/api/portal';
import { useButtonPlace } from '@/ui/screen/place';
import type { ClientCtx, ClientProps } from '../types';
import { doneWord, infoText, instantOfTorontoInput, torontoInputOf } from './rules';
import { MorphButton, Picker, Sheet, useMorph, useProps, useShake, type Look } from './parts';
import { DateBox } from './date-input';
import { Tip } from './info-tip';
import { RETURN_SURE, isReturnDoubt } from '../booking/rules';
import { lookOf } from '@/logic/bar-look';
import { useBarAct, type BarItem } from '@/ui/head';
import { CarPick } from './car-pick';

// features/admin/Act.tsx: the portal's action controls. One button or one form per database action: fields are typed
// (money in dollars becomes cents, a percentage becomes basis points, a Toronto date and time becomes an instant), the
// server decides, and its refusal is shown as written. A web dialog is a bottom sheet here.
export type FieldType = 'text' | 'textarea' | 'money' | 'number' | 'percent' | 'date' | 'datetime' | 'select' | 'bool' | 'json' | 'email' | 'tel' | 'list' | 'address' | 'vin' | 'car';
export interface Field { name: string; label: string; type?: FieldType; options?: Array<[string, string]>; required?: boolean; hint?: string; value?: unknown; placeholder?: string; wide?: boolean;
  min?: number; max?: number; siblings?: string[]; anywhere?: boolean; info?: string | false }
type Val = string | boolean;

function initial(f: Field): Val {
  const v = f.value;
  if (f.type === 'bool') return Boolean(v);
  if (v === null || v === undefined) return '';
  if (f.type === 'money') return (Number(v) / 100).toFixed(2);
  if (f.type === 'percent') return String(Number(v) / 100);
  if (f.type === 'datetime') return typeof v === 'string' && v ? torontoInputOf(v) : '';
  if (f.type === 'date') return String(v).slice(0, 10);
  if (f.type === 'json') return typeof v === 'string' ? v : JSON.stringify(v, null, 2);
  if (f.type === 'list') return Array.isArray(v) ? v.join(', ') : String(v);
  return String(v);
}
export function convert(f: Field, raw: Val): { v?: unknown; err?: string } {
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
    case 'datetime': { const d = instantOfTorontoInput(s); return d ? { v: d } : { err: 'Enter a date and time.' }; }
    case 'json': try { return { v: JSON.parse(s) }; } catch { return { err: 'Not valid JSON.' }; }
    case 'list': return { v: s.split(',').map((x) => x.trim()).filter(Boolean) };
    default: return { v: s };
  }
}

const tipText = (f: Field) => (f.info === false ? undefined : f.info ? (infoText(f.info) ?? f.info) : infoText(f.name));
const topicOf = (f: Field) => f.label.replace(/\s*\(.*$/, '');

/** A label, the control, the hint and the error with the nudge: for the fields that are not a text box. */
function Frame({ f, err, children, label }: { f: Field; err?: string; children: ReactNode; label?: boolean }) {
  const { x, shake } = useShake();
  useEffect(() => { if (err) shake(); }, [err]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View style={{ marginBottom: space.md, transform: [{ translateX: x }] }}>
      {label !== false ? <Tip text={tipText(f)} topic={topicOf(f)} testID={`info-${f.name}`}><Text style={[type.label, { marginBottom: space.xs, flexShrink: 1 }]}>{f.label}</Text></Tip> : null}
      {children}
      {f.hint ? <Small style={{ marginTop: space.xs }}>{f.hint}</Small> : null}
      {err ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[type.small, { color: color.red, marginTop: space.xs }]}>{err}</Text> : null}
    </Animated.View>
  );
}

/** The website's FieldInput: one typed field. */
export function ActField({ f, value, set, err }: { f: Field; value: Val; set: (v: Val) => void; err?: string }) {
  const t = f.type ?? 'text';
  if (t === 'bool') {
    return (
      <Frame f={f} err={err} label={false}>
        <Row style={{ minHeight: 48 }}>
          <Switch style={{ alignSelf: 'center' }} value={Boolean(value)} onValueChange={set} accessibilityRole="switch" accessibilityLabel={f.label} accessibilityState={{ checked: Boolean(value) }}
            trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} />
          <View style={{ flex: 1 }}><Tip text={tipText(f)} topic={topicOf(f)} testID={`info-${f.name}`}><Text style={[type.body, { color: color.ink, flexShrink: 1 }]}>{f.label}</Text></Tip></View>
        </Row>
      </Frame>
    );
  }
  if (t === 'select') {
    const opts: Array<[string, string]> = [...(f.required ? [] : [['', 'None'] as [string, string]]), ...(f.options ?? [])];
    return <Frame f={f} err={err}><Picker label={f.label} value={String(value)} options={opts} onChange={set} error={err} testID={f.name} /></Frame>;
  }
  // REQ-1078: a car field: the shared search and whose-car filter (car-pick.tsx), as on the website
  if (t === 'car') {
    return <Frame f={f} err={err} label={false}><CarPick label={f.label} value={String(value)} onChange={set} options={f.options ?? []} none={f.required ? undefined : 'None'} error={err} testID={f.name} /></Frame>;
  }
  if (t === 'date' || t === 'datetime') {
    return <Frame f={f} err={err} label={false}><DateBox kind={t === 'date' ? 'date' : 'datetime-local'} value={String(value)} onChange={set} label={f.label} required={f.required} error={err} testID={f.name} /></Frame>;
  }
  const tip = tipText(f);
  const label = `${f.label}${t === 'money' ? ' ($)' : t === 'percent' ? ' (%)' : ''}`;
  const keyboard = t === 'money' || t === 'percent' ? 'decimal-pad' : t === 'number' ? 'numeric' : t === 'email' ? 'email-address' : t === 'tel' ? 'phone-pad' : 'default';
  return (
    <View>
      <KitField label={label} labelStyle={tip ? { paddingRight: 32 } : undefined} error={err} help={f.hint} value={String(value)} placeholder={f.placeholder} keyboardType={keyboard} testID={f.name}
        multiline={t === 'textarea' || t === 'json'} style={t === 'json' ? { fontFamily: font.mono, minHeight: 140 } : undefined}
        autoCapitalize={t === 'email' || t === 'json' || t === 'vin' ? (t === 'vin' ? 'characters' : 'none') : undefined} autoCorrect={t === 'vin' || t === 'json' || t === 'email' ? false : undefined}
        maxLength={t === 'vin' ? 24 : undefined} textContentType={t === 'address' ? 'fullStreetAddress' : t === 'email' ? 'emailAddress' : t === 'tel' ? 'telephoneNumber' : undefined}
        onChangeText={(v) => set(t === 'vin' ? v.toUpperCase() : v)} />
      {tip ? <Tip float text={tip} topic={topicOf(f)} testID={`info-${f.name}`} /> : null}
    </View>
  );
}

function useForm(fields: Field[]) {
  const [vals, setVals] = useState<Record<string, Val>>(() => Object.fromEntries(fields.map((f) => [f.name, initial(f)])));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const collect = (): Record<string, unknown> | null => {
    const out: Record<string, unknown> = {}; const e: Record<string, string> = {};
    for (const f of fields) { const r = convert(f, vals[f.name] ?? ''); if (r.err) e[f.name] = r.err; else out[f.name] = r.v; }
    setErrs(e);
    return Object.keys(e).length ? null : out;
  };
  return { vals, setVals, errs, setErrs, collect };
}
const fillGo = (tpl: string, data: unknown) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(String((data as Record<string, unknown> | null)?.[k] ?? '')));

/** The door the website's Act goes through: an assistant's on the staff portal (DoorProvider kind="va"), else the Admin's. */
function useDoorAct(ctx: ClientCtx, ops?: boolean) {
  const act = usePortalAct();
  return (action: string, body: Record<string, unknown>) =>
    ops ? act('ops', action, body) : ctx.path.startsWith('/staff') ? act('fn', 'common.va', { action, p: body }) : act('admin', action, body);
}

function Fields({ fields, form }: { fields: Field[]; form: ReturnType<typeof useForm> }) {
  return <>{fields.map((x) => <ActField key={x.name} f={x} value={form.vals[x.name] ?? ''} set={(v) => form.setVals((s) => ({ ...s, [x.name]: v }))} err={form.errs[x.name]} />)}</>;
}

/** A page head's action stands in the screen's bar (REQ-1323): as its main button, or in its menu; null: a button on the page. */
export const InBar = createContext<'primary' | 'page' | null>(null);
type ActP = { action: string; payload?: Record<string, unknown>; fields?: Field[]; label: string; confirm?: string; variant?: Look; title?: string; go?: string; done?: string;
  refresh?: string[]; nest?: string; testId?: string; disabled?: boolean; disabledWhy?: string; inline?: boolean; submitLabel?: string; ops?: boolean };

/** A button that runs one action, optionally after a sheet with fields or a confirmation. Takes the web props (with an
 *  optional ctx) or { p, ctx }. */
export function Act(props: (ActP & { ctx?: ClientCtx }) | ClientProps<ActP>) {
  const { p, ctx } = useProps<ActP>(props as ActP);
  const { action, payload = {}, fields = [], label, confirm, variant = 'ghost', title, go, done = 'Done.', nest, testId, disabled, disabledWhy, inline, submitLabel, ops } = p;
  const run$ = useDoorAct(ctx, ops);
  const place = useButtonPlace();
  // one that waits for something says why, so it stays on the page
  const head = useContext(InBar); const inBar = inline || (disabled && disabledWhy) ? null : head;
  const [pending, setPending] = useState(false);
  const [res, setRes] = useState<ActResult | null>(null);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const trig = useMorph();
  const sub = useMorph();
  const form = useForm(fields);
  // REQ-1546: a return a day or more from the booked end was refused: a tick records it; another time asks again
  const [here, setHere] = useState(false);
  useEffect(() => { setHere(false); }, [form.vals.at]);
  const needsDialog = !inline && (fields.length > 0 || !!confirm);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); }, [toast]);
  const run = async () => {
    const vals = form.collect();
    if (!vals) return;
    const body = nest ? { ...payload, [nest]: vals } : { ...payload, ...vals, ...(here ? { return_confirmed: true } : {}) };
    setPending(true);
    const r = await run$(action, body);
    setPending(false);
    setRes(r);
    if (!r.ok && r.fieldErrors) form.setErrs(r.fieldErrors);
    if (r.ok) {
      setOpen(false);
      // the website's toast: a sheet or a one-press button says what happened (the inline form shows its own line)
      if (!inline && !go && done) setToast(done);
      if (go) ctx.open(fillGo(go, r.data)); else ctx.reload();
    }
    (inline || (needsDialog && !r.ok) ? sub : trig).result(r.ok, doneWord(submitLabel ?? label) ?? 'Done');
  };
  const why = disabled ? (disabledWhy ?? 'Fill in what is marked as needed on this screen first') : null;
  const body = (
    <View testID={testId ? `${testId}-form` : undefined}>
      {confirm ? <Text style={[type.body, { marginBottom: space.md }]}>{confirm}</Text> : null}
      <Fields fields={fields} form={form} />
      {res && !res.ok ? <Notice tone="bad">{res.message}</Notice> : null}
      {res && !res.ok && isReturnDoubt(res.message) ? <Check label={RETURN_SURE} on={here} onChange={setHere} testID={testId ? `${testId}-here` : undefined} /> : null}
      <MorphButton label={submitLabel ?? label} look={variant === 'danger' ? 'danger' : 'primary'} onPress={() => void run()} busy={pending} disabled={disabled} why={why} morph={sub.morph} testID={testId ? `${testId}-submit` : undefined} />
      {needsDialog ? <MorphButton label="Cancel" look="ghost" onPress={() => setOpen(false)} morph={null} /> : null}
    </View>
  );
  // REQ-1323: a page head's action is a button of the screen's bar; its sheet and its answer stay here
  const press = () => { setRes(null); if (needsDialog) setOpen(true); else void run(); };
  useBarAct(inBar || 'page', inBar ? { label, ...lookOf(label), onPress: press, disabled: !!disabled || pending, danger: variant === 'danger' } as BarItem : null);
  if (inline) return <View>{body}{res?.ok && done ? <Text accessibilityLiveRegion="polite" style={type.small}>{done}</Text> : null}</View>;
  return (
    <View style={{ maxWidth: '100%' }}>
      {inBar ? null : <MorphButton label={label} look={variant} busy={pending && !needsDialog} disabled={disabled} why={why} morph={trig.morph} testID={testId} place={place} onPress={press} />}
      {!needsDialog && res && !res.ok ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{res.message}</Text> : null}
      {toast ? <Text accessibilityLiveRegion="polite" style={[type.small, { color: color.ok }]}>{toast}</Text> : null}
      {needsDialog ? <Sheet open={open} title={title ?? label} onClose={() => { setOpen(false); setRes(null); setHere(false); }}>{body}</Sheet> : null}
    </View>
  );
}

type SaveP = { table: string; rowKey?: string | null; fields: Field[]; label?: string; extra?: Record<string, unknown>; testId?: string; done?: string; compact?: boolean };
/** A settings row: add or change, through the allow-listed save (adminSaveRow). */
export function SaveForm(props: (SaveP & { ctx?: ClientCtx }) | ClientProps<SaveP>) {
  const { p, ctx } = useProps<SaveP>(props as SaveP);
  const { table, rowKey, fields, label = 'Save', extra, testId, done = 'Saved.' } = p;
  const act = usePortalAct();
  const [pending, setPending] = useState(false);
  const [res, setRes] = useState<ActResult | { ok: false; message: string } | null>(null);
  const form = useForm(fields);
  const [dirty, setDirty] = useState(false);
  const save = useMorph();
  useEffect(() => { if (res?.ok) { const t = setTimeout(() => setRes(null), 4000); return () => clearTimeout(t); } }, [res]);
  const submit = async () => {
    // the field that stops it can be above the screen: the button says so too
    const vals = form.collect(); if (!vals) { setRes({ ok: false, message: 'Not saved yet: a field above needs you.' }); save.result(false); return; }
    // only what changed on an existing row; everything on a new one
    const send = rowKey ? Object.fromEntries(Object.entries(vals).filter(([k]) => { const x = fields.find((y) => y.name === k)!; return convert(x, initial(x)).v !== vals[k] && JSON.stringify(convert(x, initial(x)).v) !== JSON.stringify(vals[k]); })) : vals;
    if (rowKey && !Object.keys(send).length) { setRes({ ok: false, message: 'Nothing changed.' }); save.result(false); return; }
    setPending(true);
    const r = await act('save', table, send, { key: rowKey ?? undefined, extra });
    setPending(false);
    setRes(r); save.result(r.ok, doneWord(label) ?? 'Saved');
    if (r.ok) { setDirty(false); ctx.reload(); }
  };
  return (
    <View testID={testId}>
      {fields.map((x) => <ActField key={x.name} f={x} value={form.vals[x.name] ?? ''} set={(v) => { setDirty(true); form.setVals((s) => ({ ...s, [x.name]: v })); }} err={form.errs[x.name]} />)}
      {res && !res.ok ? <Notice tone="bad">{res.message}</Notice> : null}
      <MorphButton label={label} busy={pending} busyLabel="Saving" onPress={() => void submit()} morph={save.morph} testID={testId ? `${testId}-save` : undefined} />
      {res?.ok ? <Text accessibilityLiveRegion="polite" style={type.small}>{done}</Text> : null}
      {dirty && !res ? <Small>Unsaved changes</Small> : null}
    </View>
  );
}
