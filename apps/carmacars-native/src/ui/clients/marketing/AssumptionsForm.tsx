// Mirrors web/src/features/finance-model/AssumptionsForm.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { useAct } from '../act';
import { space } from '@/theme';
import type { ClientComp } from '../types';
import { Appear, Button, Card, Field, H3, Row, Small } from '@/ui/kit';
import { MsgNotice, type Msg } from './_ui';

// Admin > Money > Company model > Assumptions: the forecast's inputs, saved in the database (finance_model_settings,
// migration 0420). Percentages are typed as percentages; a blank "from the actuals" field uses the latest complete month;
// the fleet insurance premium stays blank until entered.
type Kind = 'money' | 'pct' | 'int' | 'num' | 'month';
interface F { k: string; label: string; kind: Kind; blank?: string; hint?: string }
const GROUPS: Array<{ title: string; fields: F[] }> = [
  { title: 'Fleet and utilization', fields: [
    { k: 'carsStart', label: 'Cars at the base month', kind: 'int', blank: 'cars' }, { k: 'carsAddedPerMonth', label: 'Cars added per month', kind: 'num' },
    { k: 'addMonths', label: 'Keep adding cars for (months)', kind: 'int' }, { k: 'utilStart', label: 'Utilization at the base month', kind: 'pct', blank: 'util' },
    { k: 'utilTarget', label: 'Target utilization', kind: 'pct' }, { k: 'utilRampMonths', label: 'Months to reach the target', kind: 'int' }] },
  { title: 'Rates', fields: [
    { k: 'ratePerDay', label: 'Revenue per rented day ($)', kind: 'money', blank: 'ratePerDay' }, { k: 'rateGrowth', label: 'Rate growth per year', kind: 'pct' },
    { k: 'feePct', label: 'Fees as % of rental', kind: 'pct', blank: 'feePct' }, { k: 'companyKeepPct', label: 'Company keeps, % of rental', kind: 'pct', blank: 'companyKeepPct', hint: 'After owner and partner shares, commissions and kickbacks.' },
    { k: 'processingPct', label: 'Payment processing', kind: 'pct' }] },
  { title: 'Costs (CAD a month)', fields: [
    { k: 'insurancePremium', label: 'Fleet insurance premium, per year ($)', kind: 'money', hint: 'Blank counts as $0 until you enter it.' }, { k: 'costGrowth', label: 'Cost growth per year', kind: 'pct' },
    { k: 'staff', label: 'Staff and contractors today ($)', kind: 'money' }, { k: 'software', label: 'Software ($)', kind: 'money' }, { k: 'marketing', label: 'Marketing ($)', kind: 'money' },
    { k: 'repairs', label: 'Repairs and maintenance ($)', kind: 'money' }, { k: 'other', label: 'Other: tolls, trackers, parking, towing ($)', kind: 'money' }] },
  { title: 'Investors, tax and cash', fields: [
    { k: 'investorRate', label: 'Return on planned raises, per year', kind: 'pct', hint: 'Investors on file use their own agreements.' }, { k: 'lockupMonths', label: 'Lockup (months)', kind: 'int' },
    { k: 'taxRate', label: 'Corporate tax rate', kind: 'pct' }, { k: 'openingCash', label: 'Opening cash at the launch month ($)', kind: 'money' }, { k: 'launchMonth', label: 'Launch month (YYYY-MM)', kind: 'month' }] }
];
const show = (v: unknown, kind: Kind) => (v === null || v === undefined || v === '' ? '' : kind === 'pct' ? String(+(Number(v) * 100).toFixed(3)) : String(v));
const read = (s: string, kind: Kind): number | string | null => { const t = s.trim(); if (!t) return null; if (kind === 'month') return t.slice(0, 7); const n = Number(t.replace(/[$,%\s]/g, '')); return Number.isFinite(n) ? (kind === 'pct' ? n / 100 : n) : null; };
type Row3 = Record<string, string>;
interface Inputs { hires: Array<{ role: string; start: string; monthly: number }>; raises: Array<{ month: string; amount: number }>; oneTime: Array<{ label: string; month: string; amount: number }> }

export const AssumptionsForm: ClientComp<{ inputs: Inputs & Record<string, unknown>; base: Record<string, string>; updated: string | null }> = ({ p, ctx }) => {
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [vals, setVals] = useState<Row3>(() => Object.fromEntries(GROUPS.flatMap((g) => g.fields.map((f) => [f.k, show(p.inputs[f.k], f.kind)]))));
  const [hires, setHires] = useState<Row3[]>(p.inputs.hires.map((h) => ({ a: h.role, b: h.start, c: String(h.monthly) })));
  const [raises, setRaises] = useState<Row3[]>(p.inputs.raises.map((r, i) => ({ a: `Raise ${i + 1}`, b: r.month, c: String(r.amount) })));
  const [ones, setOnes] = useState<Row3[]>(p.inputs.oneTime.map((o) => ({ a: o.label, b: o.month, c: String(o.amount) })));
  const save = async () => {
    const out: Record<string, unknown> = {};
    for (const g of GROUPS) for (const f of g.fields) { const v = read(vals[f.k] ?? '', f.kind); if (v !== null || f.blank || f.k === 'insurancePremium') out[f.k] = v; }
    out.hires = hires.filter((h) => h.b && h.c).map((h) => ({ role: h.a || 'Hire', start: h.b, monthly: Number(h.c) }));
    out.raises = raises.filter((h) => h.b && h.c).map((h) => ({ month: h.b, amount: Number(h.c) }));
    out.oneTime = ones.filter((h) => h.b && h.c).map((h) => ({ label: h.a || 'One-time cost', month: h.b, amount: Number(h.c) }));
    setBusy(true);
    const r = await act('save', 'finance_model_inputs', out);
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: 'Saved. The forecast, the pro forma and the download use these now.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  const list = (title: string, rows: Row3[], set: (r: Row3[]) => void, labels: [string, string, string], testId: string) => (
    <Card>
      <H3>{title}</H3>
      {rows.map((r, i) => (
        <View key={i} testID={`${testId}-${i}`} style={{ marginTop: space.sm }}>
          <Field label={labels[0]} value={r.a ?? ''} onChangeText={(x) => set(rows.map((y, j) => (j === i ? { ...y, a: x } : y)))} />
          <Field label={labels[1]} value={r.b ?? ''} placeholder="YYYY-MM" onChangeText={(x) => set(rows.map((y, j) => (j === i ? { ...y, b: x } : y)))} />
          <Field label={labels[2]} value={r.c ?? ''} keyboardType="decimal-pad" onChangeText={(x) => set(rows.map((y, j) => (j === i ? { ...y, c: x } : y)))} />
          <View style={{ alignItems: 'flex-start' }}><Button label="Remove" variant="outline" hint={`Remove ${title.toLowerCase()} row ${i + 1}`} onPress={() => set(rows.filter((_, j) => j !== i))} /></View>
        </View>))}
      {rows.length < 6 ? <View style={{ alignItems: 'flex-start', marginTop: space.sm }}><Button label="Add a row" variant="outline" onPress={() => set([...rows, { a: '', b: '', c: '' }])} /></View> : null}
    </Card>
  );
  return (
    <View testID="model-assumptions" style={{ gap: space.lg }}>
      {GROUPS.map((g) => (
        <Appear key={g.title}><Card>
          <H3>{g.title}</H3>
          {g.fields.map((f) => (
            <Field key={f.k} label={`${f.label}${f.kind === 'pct' ? ' (%)' : ''}`} value={vals[f.k] ?? ''} keyboardType={f.kind === 'month' ? 'numbers-and-punctuation' : 'decimal-pad'}
              placeholder={f.blank ? `From the actuals: ${p.base[f.blank] ?? 'none yet'}` : f.k === 'insurancePremium' ? 'Enter the annual premium' : undefined}
              help={f.hint ?? (f.blank ? 'Blank uses the latest complete month.' : undefined)} onChangeText={(x) => setVals((v) => ({ ...v, [f.k]: x }))} testID={`as-${f.k}`} />))}
        </Card></Appear>))}
      {list('Staff hires', hires, setHires, ['Role', 'Start month', 'Monthly CAD'], 'as-hires')}
      {list('Planned capital raises', raises, setRaises, ['Note', 'Month funded', 'Amount CAD'], 'as-raises')}
      {list('One-time costs', ones, setOnes, ['What', 'Month paid', 'Amount CAD'], 'as-one')}
      <Row>
        <Button label={busy ? 'Saving' : 'Save the assumptions'} busy={busy} onPress={() => void save()} testID="as-save" />
        {p.updated ? <Small>Last saved {p.updated}</Small> : null}
      </Row>
      <MsgNotice m={msg} />
    </View>
  );
};
