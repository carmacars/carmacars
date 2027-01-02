// Mirrors web/src/features/agents/NotWrong.tsx (REQ-1530): this line is no mistake. It leaves the list, and the rule the
// agent learned from it is switched off.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { useOps } from './_kit';

export const NotWrong: ClientComp<{ id: string }> = ({ p, ctx }) => {
  const { agent } = useOps();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    const r = await agent({ action: 'review_wrong', id: p.id });
    setBusy(false);
    if (r.ok) ctx.reload(); else setErr(r.message ?? 'Could not save.');
  };
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
      <Button label="Not a mistake" variant="outline" busy={busy} hint="Take this line away, and the rule the agent learned from it" onPress={() => void go()} testID="ag-not-wrong" />
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </View>
  );
};
