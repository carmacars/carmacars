// Mirrors web/src/features/handover/GuidedStepsEditor.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { MAX_STEPS, moveItem, newStepKey, OUTLINES, STANDARD_STEPS, stepsOf, stepsProblem, type GuidedStep, type Outline } from '@/shared';
import { space } from '@/theme';
import { Button, Card, Field, Wrap } from '@/ui/kit';
import { Select } from '../booking/parts';
import { say, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

export const GuidedStepsEditor: ClientComp<{ value: GuidedStep[] | null }> = ({ p, ctx }) => {
  const { busy, call } = useCall();
  const [list, setList] = useState<GuidedStep[]>(() => [...stepsOf(p.value)]);
  const [msg, setMsg] = useState<Say>(null);
  const set = (i: number, x: Partial<GuidedStep>) => setList((l) => l.map((s, j) => (j === i ? { ...s, ...x } : s)));
  const save = async (steps: GuidedStep[] | null) => {
    const clean = steps?.map((s) => ({ ...s, label: s.label.trim(), how: s.how.trim() })) ?? null;
    const problem = clean && stepsProblem(clean);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const r = await call('save', 'program_settings', { guided_photo_steps: clean }, { key: 'current' });
    setMsg(say(r, 'Saved.'));
    if (r.ok) { setList(clean ?? [...STANDARD_STEPS]); ctx.reload(); }
  };
  return (
    <View testID="guided-steps">
      {list.map((s, i) => (
        <Card key={s.key} testID="guided-step">
          <Field label={`Step ${i + 1}`} maxLength={60} value={s.label} onChangeText={(v) => set(i, { label: v })} />
          <Field label="Instruction" maxLength={200} value={s.how} onChangeText={(v) => set(i, { how: v })} />
          <Select<Outline> label="Outline" value={s.outline} options={OUTLINES.map(([k, l]) => [k, l] as [Outline, string])} onChange={(v) => set(i, { outline: v })} />
          <Wrap>
            <Button label="Up" variant="outline" size="sm" disabled={i === 0} onPress={() => setList(moveItem(list, i, i - 1))} />
            <Button label="Down" variant="outline" size="sm" disabled={i === list.length - 1} onPress={() => setList(moveItem(list, i, i + 1))} />
            <Button label="Remove" variant="outline" size="sm" onPress={() => setList(list.filter((_, j) => j !== i))} />
          </Wrap>
        </Card>
      ))}
      <Status s={msg} />
      <View style={{ gap: space.sm }}>
        <Button label="Save the steps" busy={busy} onPress={() => void save(list)} testID="guided-steps-save" />
        <Button label="Add a step" variant="outline" disabled={busy || list.length >= MAX_STEPS} onPress={() => setList([...list, { key: newStepKey(list), label: '', how: '', outline: '' }])} testID="guided-steps-add" />
        {p.value ? <Button label="Use the standard list" variant="outline" disabled={busy} onPress={() => void save(null)} /> : null}
      </View>
    </View>
  );
};
