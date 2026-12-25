// Mirrors web/src/features/tracker-customer/ReleaseButton.tsx (REQ-1180): two taps, then the tracker goes back to stock.
import { useState } from 'react';
import { View } from 'react-native';
import { usePortalAct } from '@/api/portal';
import { color, space } from '@/theme';
import { Button, Small, Wrap } from '@/ui/kit';
import type { ClientComp } from '../types';

export const ReleaseButton: ClientComp<{ deviceId: string; name: string; testId: string }> = ({ p, ctx }) => {
  const act = usePortalAct();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const free = async () => {
    setBusy(true); setErr(null);
    const r = await act('fn', 'cars.trackerRelease', { id: p.deviceId });
    setBusy(false);
    if (r.ok) ctx.reload(); else setErr(r.message);
  };
  if (!sure) return <Button label="Free it" variant="outline" size="sm" onPress={() => setSure(true)} />;
  return (
    <View style={{ gap: space.sm }}>
      <Small>Take {p.name} off this account? It goes back to stock and the customer loses its history.</Small>
      <Wrap><Button label="Yes, free it" variant="danger" size="sm" busy={busy} onPress={() => void free()} testID={p.testId} /><Button label="Keep it" variant="outline" size="sm" onPress={() => setSure(false)} /></Wrap>
      {err ? <Small style={{ color: color.red }}>{err}</Small> : null}
    </View>
  );
};
