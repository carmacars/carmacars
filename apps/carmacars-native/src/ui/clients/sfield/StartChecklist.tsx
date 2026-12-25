import { useState } from 'react';
import { Text, View, type ViewStyle } from 'react-native';
import { color, space, type } from '@/theme';
import { Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { useField } from './parts';

// web/src/features/field/StartChecklist.tsx: "Check in (pickup)" and "Check out (return)" on a job card. One tap
// acknowledges and starts the job when it is not started yet, then opens its checklist.
type Props = { job: string; status: string; label: string; testId?: string; variant?: 'primary' | 'light'; style?: ViewStyle };
const OFFLINE = 'No connection. Try again when you have signal.';

export function StartButton({ job, status, label, testId, open, variant, style }: Props & { open: (href: string) => void }) {
  const { act } = useField();
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setErr(null); setPending(true);
    const stop = (r: { ok: false; code: string; message: string }) => { setPending(false); setErr(r.code === 'offline' ? OFFLINE : r.message); };
    if (status === 'scheduled') { const a = await act('acknowledge', { job }); if (!a.ok) { stop(a); return; } }
    if (status === 'scheduled' || status === 'acknowledged') { const s = await act('start', { job }); if (!s.ok) { stop(s); return; } }
    setPending(false);
    open(`/staff/field/jobs/${job}`);
  };
  return (
    <View>
      <Button label={pending ? 'Opening' : label} busy={pending} onPress={() => void go()} testID={testId} variant={variant} style={style} />
      {err ? <Text accessibilityRole="alert" style={[type.body, { color: color.red, marginBottom: space.sm }]}>{err}</Text> : null}
    </View>
  );
}

export const StartChecklist: ClientComp<Props> = ({ p, ctx }) => <StartButton {...p} open={ctx.open} />;
