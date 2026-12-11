// Mirrors features/careers/admin/Rubric.tsx: the interviewer's rubric (each criterion 1 to 5, the six checks, notes, the decision).
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Field, Small } from '@/ui/kit';
import { color, radius, space, type } from '@/theme';
import { useAct } from '../act';
import type { ClientComp } from '../types';
import { Choice, MsgLine, useBusy, type Msg } from './bits';
import { DECISIONS, finalScore, interviewScore, type Criterion } from './rules';

type OwnerCheck = { key: string; label: string };
const ANSWERS: Array<[string, string]> = [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']];

export const Rubric: ClientComp<{ id: string; criteria: Criterion[]; checks?: OwnerCheck[]; screening: number | null; initial: { scores: Record<string, number>; notes: string | null; decision: string | null; checks?: Record<string, string> } | null }> = ({ p, ctx }) => {
  const act = useAct();
  const { busy, run } = useBusy();
  const [scores, setScores] = useState<Record<string, number | undefined>>(p.initial?.scores ?? {});
  const [notes, setNotes] = useState(p.initial?.notes ?? '');
  const [answers, setAnswers] = useState<Record<string, string>>(p.initial?.checks ?? {});
  const [decision, setDecision] = useState(p.initial?.decision ?? '');
  const [msg, setMsg] = useState<Msg>(null);
  const checks = p.checks ?? [];
  const inter = interviewScore(p.criteria, scores);
  const fin = finalScore(p.screening, inter);
  const save = () => void run(async () => {
    setMsg(null);
    const r = await act<{ rank?: number | null }>('admin', 'hiring_score', { id: p.id, scores, notes, decision, checks: answers });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.rank ? `Saved. Rank ${r.data.rank} in this role.` : 'Saved.' });
    ctx.reload();
  });
  return (
    <View testID="rubric" accessibilityLabel="Interview rubric">
      {p.criteria.map((c) => (
        <View key={c.key} testID={`crit-${c.key}`} style={{ marginBottom: space.lg }}>
          <Text style={type.label}>{c.label} <Text style={{ color: color.muted }}>weight {c.weight}</Text></Text>
          <Small>{c.hint}</Small>
          <View accessibilityRole="radiogroup" accessibilityLabel={`${c.label}, 1 to 5`} style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
            {[1, 2, 3, 4, 5].map((n) => {
              const on = scores[c.key] === n;
              return (
                <Pressable key={n} testID={`crit-${c.key}-${n}`} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setScores((s) => ({ ...s, [c.key]: n }))}
                  style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderRadius: radius.md, borderColor: on ? color.black : color.line, backgroundColor: on ? color.black : color.white }}>
                  <Text style={[type.button, { color: on ? color.white : color.ink }]}>{n}</Text>
                </Pressable>);
            })}
          </View>
        </View>))}
      {checks.length > 0 ? (
        <View testID="owner-checks" style={{ marginBottom: space.lg }}>
          <Text style={[type.label, { marginBottom: space.sm }]}>The six checks</Text>
          {checks.map((c) => <View key={c.key} testID={`check-${c.key}`}><Small>{c.label}</Small>
            <Choice value={answers[c.key] ?? ''} onChange={(k) => setAnswers((x) => ({ ...x, [c.key]: k }))} testID={`check-${c.key}`} options={ANSWERS.map(([k, l]) => ({ v: k, l }))} /></View>)}
        </View>) : null}
      <Field label="Notes" value={notes} onChangeText={setNotes} multiline testID="rubric-notes" />
      <Choice label="Decision" value={decision} onChange={setDecision} testID="decision" options={DECISIONS.map(([k, l]) => ({ v: k, l }))} />
      <Text testID="rubric-totals" accessibilityLiveRegion="polite" style={[type.body, { marginBottom: space.md }]}>Screening <Text style={{ fontFamily: 'inter-600' }}>{p.screening ?? '-'}</Text> · Interview <Text style={{ fontFamily: 'inter-600' }}>{inter ?? '-'}</Text> of 100 · Final <Text style={{ fontFamily: 'inter-600' }}>{fin ?? '-'}</Text></Text>
      <MsgLine m={msg} testID="rubric-msg" />
      <Button label={busy ? 'Saving' : 'Save the rubric'} onPress={save} busy={busy} testID="rubric-save" />
    </View>
  );
};
