// Mirrors web/src/features/admin/AiAnswerCheck.tsx (REQ-1188): tick the answers of an engine that named CarmaCars.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Check, Chip, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { space, type } from '@/theme';
import { AI_ENGINES, AI_PROMPTS } from '../../../../../../web/src/features/accident-help/prompts.ts';
import { say, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

export const AiAnswerCheck: ClientComp<{ today: string }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [engine, setEngine] = useState(AI_ENGINES[0]![0]);
  const [day, setDay] = useState(p.today);
  const [cited, setCited] = useState<number[]>([]);
  const [msg, setMsg] = useState<Say>(null);
  const save = async () => {
    const r = await fn('settings.aiAnswerCheck', { engine, day, cited });
    setMsg(say(r, `Saved: ${cited.length} of ${AI_PROMPTS.length} answers named us.`));
    if (r.ok) { setCited([]); ctx.reload(); }
  };
  return (
    <View testID="ai-check-form">
      <Text style={[type.label, { marginBottom: space.xs }]}>Engine</Text>
      <Wrap style={{ marginBottom: space.md }}>{AI_ENGINES.map(([k, l]) => <Chip key={k} label={l} on={engine === k} onPress={() => setEngine(k)} />)}</Wrap>
      <WhenField label="Day asked" mode="date" value={day} onChange={setDay} />
      <Small style={{ marginBottom: space.sm }}>Ask each question as written, then tick the ones where the answer named CarmaCars.</Small>
      {AI_PROMPTS.map((q, i) => <Check key={q} label={`${i + 1}. ${q}`} on={cited.includes(i + 1)} onChange={(v) => setCited((c) => (v ? [...c, i + 1] : c.filter((n) => n !== i + 1)))} />)}
      <Button label="Save this run" busy={busy} onPress={() => void save()} />
      <Status s={msg} />
    </View>
  );
};
