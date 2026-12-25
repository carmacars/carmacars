// Mirrors web/src/features/tracker-customer/ReleaseButton.tsx (REQ-1180): an Admin frees a tracker a customer claimed by mistake.
import { useState } from 'react';
import { View } from 'react-native';
import { space } from '@/theme';
import { Button, Row, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Status, useCall, type Say } from './_ui';

export const ReleaseButton: ClientComp<{ deviceId: string; name: string; testId: string }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [sure, setSure] = useState(false);
  const [say, setSay] = useState<Say>(null);
  if (!sure) return <Button size="sm" variant="outline" label="Free it" onPress={() => setSure(true)} />;
  return (
    <View style={{ gap: space.xs }}>
      <Small>Take {p.name} off this account? It goes back to stock and the customer loses its history.</Small>
      <Row>
        <Button size="sm" variant="outline" label="Yes, free it" busy={busy} disabled={busy} testID={p.testId} onPress={async () => {
          const r = await fn<null>('claims.releaseCustomerTracker', { id: p.deviceId });
          if (r.ok) ctx.reload(); else setSay({ ok: false, text: r.message });
        }} />
        <Button size="sm" variant="outline" label="Keep it" onPress={() => setSure(false)} />
      </Row>
      <Status s={say} />
    </View>
  );
};
