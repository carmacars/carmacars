// Mirrors web/src/features/finance/FeedSync.tsx: pull the live bank feed now.
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Status, useCall, type Say } from './_ui';

export const FeedSync: ClientComp<{ provider: string }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [say, setSay] = useState<Say>(null);
  return (
    <View>
      <Button variant="outline" label={busy ? 'Pulling...' : 'Pull the bank feed now'} busy={busy} disabled={busy} testID="bank-feed-sync" onPress={async () => {
        const r = await fn<{ lines_new: number; lines_matched: number }>('claims.financeFeedSync');
        if (r.ok) { setSay({ ok: true, text: `${r.data.lines_new} new line(s) from the ${p.provider} feed, ${r.data.lines_matched} matched.` }); ctx.reload(); }
        else setSay({ ok: false, text: r.message });
      }} />
      <Status s={say} />
    </View>
  );
};
