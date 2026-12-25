import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, radius, space, type } from '@/theme';
import { Appear, Button, Field } from '@/ui/kit';
import { RowButton } from '../common/parts';
import type { ClientComp } from '../types';
import { Pick } from '../ssales/parts';
import { AddressField } from '../sself/parts';
import { Done, failed, useField } from './parts';

// web/src/features/field/FieldButton.tsx: one step on a job card or a small form. With sheet, the button opens a panel with
// the fields and its own confirm button; the panel says what was saved before it closes.
type F = { name: string; label: string; numeric?: boolean; options?: Array<[string, string]>; required?: boolean; address?: boolean };
type Props = { action: string; payload: Record<string, unknown>; label: string; testId?: string; primary?: boolean; fields?: F[]; sheet?: { confirm: string; title?: string } };

export const FieldButton: ClientComp<Props> = ({ p, ctx }) => {
  const { action, payload, label, testId, primary, fields, sheet } = p;
  const { act } = useField();
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries((fields ?? []).map((f) => [f.name, f.options?.[0]?.[0] ?? ''])));
  const run = async () => {
    setErr(null); setOk(null);
    const extra: Record<string, unknown> = {};
    for (const f of fields ?? []) { const v = vals[f.name]?.trim() ?? ''; if (f.required && !v) { setErr(`${f.label} is required.`); return; } if (v) extra[f.name] = f.numeric ? Number(v) : v; }
    const nested = action === 'late_damage' ? { damage: extra } : extra;
    setPending(true);
    const r = await act<{ message?: unknown } | null>(action, { ...(payload ?? {}), ...nested });
    setPending(false);
    if (!r.ok) { setErr(failed(r)); return; }
    setOpen(false);
    const said = r.data?.message;
    if (fields?.length || typeof said === 'string') setOk(typeof said === 'string' ? said : 'Saved.');
    ctx.reload();
  };
  const inputs = fields?.map((f) => (
    f.address ? <AddressField key={f.name} label={f.label} value={vals[f.name] ?? ''} onChange={(x) => setVals((s) => ({ ...s, [f.name]: x }))} />
      : f.options ? <Pick key={f.name} label={f.label} value={vals[f.name] ?? ''} options={f.options} onChange={(x) => setVals((s) => ({ ...s, [f.name]: x }))} />
      : <Field key={f.name} label={f.label} value={vals[f.name] ?? ''} keyboardType={f.numeric ? 'number-pad' : 'default'}
          onChangeText={(t) => setVals((s) => ({ ...s, [f.name]: f.numeric ? t.replace(/[^\d]/g, '') : t }))} />));
  const status = <>
    {err ? <Text accessibilityRole="alert" style={[type.body, { color: color.red, marginBottom: space.sm }]}>{err}</Text> : null}
    {ok ? <Done text={ok} /> : null}
  </>;
  if (sheet) return (
    <View style={{ marginBottom: space.sm }}>
      <RowButton label={label} variant={primary && !open ? 'primary' : 'outline'} testID={testId} hint={open ? 'Closes the panel' : 'Opens the panel'}
        onPress={() => { setErr(null); setOk(null); setOpen(!open); }} />
      {open ? (
        <Appear style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.sm }}>
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{sheet.title ?? label}</Text>
          {inputs}
          <Button label={pending ? 'Saving' : sheet.confirm} busy={pending} onPress={() => void run()} testID={testId ? `${testId}-confirm` : undefined} />
          <Button label="Cancel" variant="outline" disabled={pending} onPress={() => setOpen(false)} />
        </Appear>) : null}
      {status}
    </View>
  );
  return (
    <View style={{ marginBottom: space.sm }}>
      {inputs}
      <RowButton label={pending ? 'Working' : label} variant={primary ? 'primary' : 'outline'} busy={pending} onPress={() => void run()} testID={testId} />
      {status}
    </View>
  );
};
