// Mirrors web/src/features/agents/KnowledgeChange.tsx (REQ-1561): a line of what the agents know, on or off; for two answers
// that disagree, the one that is right; and a new answer.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Check, Field, Wrap } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { useOps } from './_kit';

function useKnowledge(reload: () => void) {
  const { agent } = useOps();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (p: Record<string, unknown>) => {
    setBusy(true); setErr('');
    const r = await agent({ action: 'knowledge', ...p });
    setBusy(false);
    if (r.ok) reload(); else setErr(r.message ?? 'Could not save.');
    return r.ok;
  };
  return { busy, go, said: err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null };
}

export const KnowledgeChange: ClientComp<{ row: { id: string; status: string } }> = ({ p: { row }, ctx }) => {
  const { busy, go, said } = useKnowledge(ctx.reload);
  const b = (to: 'on' | 'off', label: string, main = false) => <Button label={label} variant={main ? 'primary' : 'outline'} size="sm" disabled={busy} onPress={() => void go({ do: to, id: row.id })} testID={`ag-known-${to}`} />;
  return (
    <View style={{ gap: space.xs }}>
      <Wrap>{row.status === 'waits' ? <>{b('on', 'Use the new answer', true)}{b('off', 'Keep the old answer')}</> : row.status === 'off' ? b('on', 'Use it again') : b('off', 'Take it away')}</Wrap>
      {said}
    </View>
  );
};

const EMPTY = { topic: '', ask: '', answer: '' };
export const KnowledgeAdd: ClientComp = ({ ctx }) => {
  const { busy, go, said } = useKnowledge(ctx.reload);
  const [f, setF] = useState(EMPTY);
  const [website, setWebsite] = useState(true);
  const set = (k: keyof typeof EMPTY) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const short = f.topic.trim().length < 3 ? 'Write the topic' : f.ask.trim().length < 8 ? 'Write what the customer asks' : f.answer.trim().length < 12 ? 'Write what we answer' : undefined;
  return (
    <View testID="ag-known-add">
      <Field label="Topic" value={f.topic} onChangeText={set('topic')} maxLength={40} placeholder="Return" />
      <Field label="What the customer asks" value={f.ask} onChangeText={set('ask')} maxLength={200} />
      <Field label="What we answer" value={f.answer} onChangeText={set('answer')} maxLength={500} multiline />
      <Check label="The website may say it too" on={website} onChange={setWebsite} />
      <Button label="Add" busy={busy} disabled={!!short} hint={short} onPress={() => void go({ do: 'add', ...f, website }).then((ok) => { if (ok) { setF(EMPTY); setWebsite(true); } })} testID="ag-known-save" />
      {said}
    </View>
  );
};
