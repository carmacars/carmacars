// Mirrors web/src/features/admin/StaffDefaults.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Field, H3, Small } from '@/ui/kit';
import { isNum as num, Pick, say, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

type Fn = 'cs' | 'fleet' | 'finance' | 'sales';
interface ByFn { pay_basis: string; rate: string; schedule: string; days_per_week: string; hours_per_day: string }
interface Value { va?: { by_function?: Partial<Record<Fn, Partial<ByFn>>> } & Record<string, unknown>; field?: Record<string, unknown> }
const FNS: Array<[Fn, string]> = [['cs', 'Customer service'], ['fleet', 'Fleet'], ['finance', 'Finance'], ['sales', 'Sales']];
const COMMON: Array<[string, string, string?]> = [['currency', 'Currency', 'For example USD'], ['country', 'Country'], ['platform', 'Hiring platform (payment)'],
  ['pay_timing', 'Payment timing', 'For example every two weeks, or monthly'], ['trial_days', 'Trial Period (days)'], ['coverage', 'Days and times', 'For example Monday to Saturday, 9:00 to 19:00, or as set in the weekly roster']];
const FIELD: Array<[string, string, string?]> = [['wage', 'Hourly wage (CA$)', 'For example 18.00'], ['pay_dates', 'Pay dates', 'For example every two weeks'],
  ['vehicle_types', 'Vehicle types authorized'], ['licence_years', 'Minimum licence period (years)']];
const blank: ByFn = { pay_basis: '', rate: '', schedule: '', days_per_week: '', hours_per_day: '' };

export const StaffDefaults: ClientComp<{ value: Value }> = ({ p, ctx }) => {
  const value = p.value;
  const { busy, call } = useCall();
  const [va, setVa] = useState<Record<string, string>>(() => Object.fromEntries(COMMON.map(([k]) => [k, String(value.va?.[k] ?? '')])));
  const [by, setBy] = useState<Record<Fn, ByFn>>(() => Object.fromEntries(FNS.map(([f]) => [f, { ...blank, ...(value.va?.by_function?.[f] ?? {}) }])) as Record<Fn, ByFn>);
  const [field, setField] = useState<Record<string, string>>(() => Object.fromEntries(FIELD.map(([k]) => [k, String(value.field?.[k] ?? '')])));
  const [msg, setMsg] = useState<Say>(null);
  const setFn = (f: Fn, k: keyof ByFn, v: string) => setBy((b) => ({ ...b, [f]: { ...b[f], [k]: v } }));
  const save = async () => {
    for (const [f, l] of FNS) {
      const x = by[f];
      for (const k of ['rate', 'days_per_week', 'hours_per_day'] as const) if (x[k] && !num(x[k])) { setMsg({ ok: false, text: `${l}: write the ${k === 'rate' ? 'rate' : k === 'days_per_week' ? 'days a week' : 'hours a day'} as a number.` }); return; }
      if (x.days_per_week && Number(x.days_per_week) > 7) { setMsg({ ok: false, text: `${l}: at most 7 days a week.` }); return; }
      if (x.hours_per_day && Number(x.hours_per_day) > 24) { setMsg({ ok: false, text: `${l}: at most 24 hours a day.` }); return; }
    }
    if (field.wage && !num(field.wage)) { setMsg({ ok: false, text: 'Field staff: write the hourly wage as a number.' }); return; }
    const next = {
      ...value,
      va: { ...(value.va ?? {}), ...Object.fromEntries(Object.entries(va).map(([k, v]) => [k, v.trim()])), by_function: Object.fromEntries(FNS.map(([f]) => [f, Object.fromEntries(Object.entries(by[f]).map(([k, v]) => [k, v.trim()]))])) },
      field: { ...(value.field ?? {}), ...Object.fromEntries(Object.entries(field).map(([k, v]) => [k, v.trim()])), currency: 'CAD' }
    };
    const r = await call('save', 'program_settings', { staff_agreement_defaults: next }, { key: 'current' });
    setMsg(say(r, 'Saved. New agreements start from these values.'));
    if (r.ok) ctx.reload();
  };
  return (
    <View testID="staff-defaults-form">
      <Small>What a staff agreement starts with when you press Send the agreement to sign. You can still change any value before sending. An empty value is asked for at that time. Every function also earns the commission of section 3.4 of the agreement. Commission only (Sales) has no rate and no set days or hours.</Small>
      <View style={{ height: 12 }} />
      {FNS.map(([f, l]) => (
        <Card key={f} testID={`staff-defaults-${f}`}>
          <H3>{l}</H3>
          <Pick label={`${l}: pay`} value={by[f].pay_basis} options={[['', 'Not set'], ['monthly', 'A month'], ['hourly', 'An hour'], ['commission', 'Commission only']]} onChange={(v) => setFn(f, 'pay_basis', v)} testID={`sd-${f}-pay_basis`} />
          <Field label={`${l}: rate`} keyboardType="decimal-pad" value={by[f].rate} onChangeText={(v) => setFn(f, 'rate', v)} testID={`sd-${f}-rate`} />
          <Pick label={`${l}: schedule`} value={by[f].schedule} options={[['', 'Not set'], ['full_time', 'Full time'], ['part_time', 'Part time'], ['flexible', 'Flexible']]} onChange={(v) => setFn(f, 'schedule', v)} testID={`sd-${f}-schedule`} />
          <Field label={`${l}: days a week`} keyboardType="number-pad" value={by[f].days_per_week} onChangeText={(v) => setFn(f, 'days_per_week', v)} testID={`sd-${f}-days_per_week`} />
          <Field label={`${l}: hours a day`} keyboardType="decimal-pad" value={by[f].hours_per_day} onChangeText={(v) => setFn(f, 'hours_per_day', v)} testID={`sd-${f}-hours_per_day`} />
        </Card>
      ))}
      <H3>Every assistant</H3>
      {COMMON.map(([k, l, hint]) => <Field key={k} label={l} help={hint} value={va[k] ?? ''} onChangeText={(v) => setVa((x) => ({ ...x, [k]: v }))} testID={`sd-va-${k}`} />)}
      <H3>Field staff</H3>
      {FIELD.map(([k, l, hint]) => <Field key={k} label={l} help={hint} value={field[k] ?? ''} onChangeText={(v) => setField((x) => ({ ...x, [k]: v }))} testID={`sd-field-${k}`} />)}
      <Status s={msg} />
      <Button label={busy ? 'Saving' : 'Save the defaults'} busy={busy} onPress={() => void save()} testID="staff-defaults-save" />
    </View>
  );
};
