// Mirrors web/src/features/agents/UndoAction.tsx (UndoAction).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Small, Wrap } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { changeLines, type Changes } from './_web';
import { useOps, when } from './_kit';

// REQ-1341 (7560): one agent action put back: what would change first, then Undo it.
export const UndoAction: ClientComp<{ call: number; what: string }> = ({ p, ctx }) => {
  const { agent } = useOps();
  const [lines, setLines] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (confirm: boolean) => {
    setBusy(true); setErr('');
    const r = await agent<{ ok: boolean; message?: string; changes?: Changes }>({ action: confirm ? 'undo_action' : 'undo_preview', call: p.call });
    setBusy(false);
    if (!r.ok) return setErr(r.message ?? 'Could not undo it.');
    if (confirm) { setLines(null); ctx.reload(); return; }
    setLines(changeLines(r.changes, when));
  };
  return (
    <View style={{ gap: space.xs }}>
      {lines ? (<>
        {lines.map((x) => <Small key={x}>{x}</Small>)}
        <Wrap>
          <Button label="Undo it" busy={busy} hint="Put it back" onPress={() => void run(true)} testID="ag-act-confirm" />
          <Button label="Cancel" variant="outline" disabled={busy} hint="Leave it as it is" onPress={() => setLines(null)} />
        </Wrap>
      </>) : <Button label="Undo" variant="outline" busy={busy} hint="See what changes, then undo" onPress={() => void run(false)} testID="ag-act-undo" />}
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </View>
  );
};
