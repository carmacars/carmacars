import { useState } from 'react';
import { Text, View } from 'react-native';
import type { ClientComp } from '../types';
import { space, type } from '@/theme';
import { Button } from '@/ui/kit';
import { small, useFn } from './parts';

// app/staff/welcome/TaskDone: one first-day task's Done button on Welcome (0802).
export const TaskDone: ClientComp<{ id: string; title: string }> = ({ p, ctx }) => {
  const fn = useFn();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const press = async () => {
    setBusy(true); setErr('');
    const r = (await fn('taskDone', { id: p.id }).catch(() => null)) as unknown as { ok: boolean; message?: string } | null;
    setBusy(false);
    if (r?.ok) ctx.reload(); else setErr(r?.message ?? 'Not saved.');
  };
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      <Button label={busy ? 'Saving' : 'Done'} variant="ghost" busy={busy} onPress={() => void press()} style={small} testID="welcome-task-done" hint={`Done: ${p.title}`} />
      {err ? <Text accessibilityRole="alert" style={[type.small, { flexShrink: 1 }]}>{err}</Text> : null}
    </View>
  );
};
