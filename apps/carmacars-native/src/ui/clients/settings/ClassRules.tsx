// Mirrors web/src/features/vehicles/ClassRules.tsx (with the Act forms of Add, Change and Delete)
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Button, Card, Check, Field, H2, H3, Notice, Pair, Row, Small } from '@/ui/kit';
import { Pick, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

interface Rule { id: string; rank: number; make_key: string | null; model_re: string | null; trim_re: string | null; body_re: string | null; class: string; class_label: string; aged_years: number | null; aged_class: string | null; aged_class_label: string | null; note: string; is_active: boolean }
interface Data { rules: Rule[]; classes: Array<{ code: string; label: string }> }
// the website's ruleWhen and ruleThen (features/field-pay/model.ts)
const ruleWhen = (r: Rule) => { const parts = [r.make_key && `make ${r.make_key}`, r.model_re && `model ${r.model_re}`, r.trim_re && `trim ${r.trim_re}`, r.body_re && `body ${r.body_re}`].filter(Boolean); return parts.length ? parts.join(', ') : 'any car'; };
const ruleThen = (r: Rule) => (r.aged_years && r.aged_class_label ? `${r.class_label}, ${r.aged_class_label} once ${r.aged_years} years old` : r.class_label);

function RuleForm({ r, classes, onDone, onSaved, title, doneText }: { r?: Rule; classes: Data['classes']; onDone: () => void; onSaved: () => void; title: string; doneText: string }) {
  const { busy, call } = useCall();
  const [v, setV] = useState({ rank: String(r?.rank ?? 100), make: r?.make_key ?? '', model_re: r?.model_re ?? '', trim_re: r?.trim_re ?? '', body_re: r?.body_re ?? '', class: r?.class ?? 'standard',
    aged_years: r?.aged_years ? String(r.aged_years) : '', aged_class: r?.aged_class ?? '', note: r?.note ?? '', is_active: r ? r.is_active : true });
  const [err, setErr] = useState<string | null>(null);
  const opts = classes.map((c) => [c.code, c.label] as [string, string]);
  const save = async () => {
    setErr(null);
    const s = (x: string) => (x.trim() === '' ? null : x.trim());
    if (!v.rank.trim()) { setErr('Rank (the lowest that matches wins): Required.'); return; }
    if (!v.note.trim()) { setErr('Note (shown as the reason for the class): Required.'); return; }
    const res = await call('ops', 'class_rule_save', { ...(r ? { id: r.id } : {}), rank: Number(v.rank), make: s(v.make), model_re: s(v.model_re), trim_re: s(v.trim_re), body_re: s(v.body_re), class: v.class,
      aged_years: s(v.aged_years) === null ? null : Number(v.aged_years), aged_class: s(v.aged_class), note: v.note.trim(), is_active: v.is_active });
    if (!res.ok) { setErr(res.message); return; }
    onSaved(); onDone();
  };
  return (
    <View accessibilityLabel={title}>
      <H3>{title}</H3>
      <Field label="Rank (the lowest that matches wins)" keyboardType="number-pad" value={v.rank} onChangeText={(t) => setV({ ...v, rank: t })} />
      <Field label="Make (for example Porsche)" help="Spelling and spaces do not matter." value={v.make} onChangeText={(t) => setV({ ...v, make: t })} />
      <Field label="Model pattern" help="A pattern, not case sensitive: ^911 matches models that start with 911." autoCapitalize="none" value={v.model_re} onChangeText={(t) => setV({ ...v, model_re: t })} />
      <Field label="Trim pattern" autoCapitalize="none" value={v.trim_re} onChangeText={(t) => setV({ ...v, trim_re: t })} />
      <Field label="Body pattern" autoCapitalize="none" value={v.body_re} onChangeText={(t) => setV({ ...v, body_re: t })} />
      <Pick label="Class" value={v.class} options={opts} onChange={(c) => setV({ ...v, class: c })} />
      <Field label="Years old when it changes class" help="Leave empty if age does not matter." keyboardType="number-pad" value={v.aged_years} onChangeText={(t) => setV({ ...v, aged_years: t })} />
      <Pick label="The class of an older car" value={v.aged_class} options={[['', 'None'], ...opts]} onChange={(c) => setV({ ...v, aged_class: c })} />
      <Field label="Note (shown as the reason for the class)" value={v.note} onChangeText={(t) => setV({ ...v, note: t })} />
      <Check label="On" on={v.is_active} onChange={(on) => setV({ ...v, is_active: on })} />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Row><Button label={busy ? 'Saving' : 'Save'} busy={busy} onPress={() => void save()} /><Button label="Cancel" variant="ghost" onPress={onDone} /></Row>
      <Small>{doneText}</Small>
    </View>
  );
}

function Tester() {
  const { busy, call } = useCall();
  const [v, setV] = useState({ year: String(new Date().getFullYear()), make: '', model: '', trim: '', body: '' });
  const [out, setOut] = useState<Say>(null);
  const set = (k: keyof typeof v) => (t: string) => setV((s) => ({ ...s, [k]: t }));
  return (
    <Card testID="rule-test">
      <H2>Try a car</H2>
      <Field label="Year" keyboardType="number-pad" value={v.year} onChangeText={set('year')} />
      <Field label="Make" value={v.make} onChangeText={set('make')} />
      <Field label="Model" value={v.model} onChangeText={set('model')} />
      <Field label="Trim" value={v.trim} onChangeText={set('trim')} />
      <Field label="Body" value={v.body} onChangeText={set('body')} />
      <Button label={busy ? 'Working' : 'Which class?'} busy={busy} testID="rule-test-run" onPress={async () => {
        const r = await call<{ class_label: string; why: string }>('ops', 'class_rule_test', { year: v.year ? Number(v.year) : null, make: v.make, model: v.model, trim: v.trim || null, body: v.body || null });
        setOut(r.ok ? { ok: true, text: `${r.data.class_label}: ${r.data.why}` } : { ok: false, text: r.message });
      }} />
      <Status s={out} />
    </Card>
  );
}

export const ClassRules: ClientComp<{ data: Data }> = ({ p, ctx }) => {
  const data = p.data;
  const { call } = useCall();
  const [form, setForm] = useState<string | null>(null);
  const [msg, setMsg] = useState<Say>(null);
  const del = async (r: Rule) => { const res = await call('ops', 'class_rule_delete', { id: r.id }); setMsg(res.ok ? { ok: true, text: 'Rule deleted.' } : { ok: false, text: res.message }); if (res.ok) ctx.reload(); };
  return (
    <View>
      <Card testID="class-rules">
        <H2>Rules</H2>
        <Small>{"A new car's class comes from the first rule that matches it, lowest rank first; a car that matches none is Standard. Changing a rule changes cars entered from now on; a car already listed keeps its class until you change it on the car. Every change is in the audit log."}</Small>
        <View style={{ height: 8 }} />
        {form === 'new' ? <RuleForm classes={data.classes} title="Add a rule" doneText="" onDone={() => setForm(null)} onSaved={() => { setMsg({ ok: true, text: 'Rule added.' }); ctx.reload(); }} />
          : <Button label="Add a rule" testID="rule-add" onPress={() => setForm('new')} />}
        <Status s={msg} />
        {data.rules.map((r) => (
          <Card key={r.id} testID={`rule-${r.id}`}>
            {form === r.id ? <RuleForm r={r} classes={data.classes} title="Change" doneText="" onDone={() => setForm(null)} onSaved={() => { setMsg({ ok: true, text: 'Rule changed.' }); ctx.reload(); }} /> : (
              <View>
                <Pair k="Rank" v={String(r.rank)} />
                <Pair k="When the car is" v={ruleWhen(r)} />
                <Pair k="Class" v={ruleThen(r)} />
                <Pair k="Note" v={r.note} />
                <Pair k="On" v={r.is_active ? 'Yes' : 'Off'} />
                <Row>
                  <Button label="Change" variant="outline" onPress={() => setForm(r.id)} testID={`rule-edit-${r.id}`} />
                  <Button label="Delete" variant="danger" testID={`rule-delete-${r.id}`}
                    onPress={() => Alert.alert(`Delete the rule "${r.note}"?`, 'Switch it off instead to keep it.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void del(r) }])} />
                </Row>
              </View>
            )}
          </Card>
        ))}
      </Card>
      <Tester />
    </View>
  );
};
