import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Badge, Button, Card, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { useAct } from '../act';
import { when } from './_kit';
import { STATE_LABEL, channelState, type ChannelRow, type ChannelState } from '../../../../../../web/src/features/reply-channels/model.ts';

// Mirrors web/src/features/reply-channels/ReplyChannels.tsx (REQ-1173): every reply channel, how it is doing, who answered
// this week, who still waits, and the live check.
const TONE: Record<ChannelState, 'dark' | 'red' | 'ok' | 'muted'> = { off: 'muted', not_connected: 'dark', unanswered: 'red', check_failed: 'red', ok: 'ok' };

export const ReplyChannels: ClientComp<{ rows: ChannelRow[] }> = ({ p, ctx }) => {
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState('');
  const run = async () => {
    setBusy(true); setSay('Testing every channel...');
    const r = await act('fn', 'ops.replyProbe').catch(() => null);
    setBusy(false); setSay(r?.ok ? 'Done.' : r?.message ?? 'The site did not answer. Try again.');
    ctx.reload();
  };
  return (
    <View testID="rc">
      <Button label="Run the live check" busy={busy} onPress={() => void run()} testID="rc-run" />
      {say ? <Small accessibilityLiveRegion="polite" style={{ marginBottom: space.sm }}>{say}</Small> : null}
      {p.rows.map((c) => {
        const st = channelState(c);
        return (
          <Card key={c.channel} testID="rc-row" style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flexShrink: 1 }]}>{c.label}</Text><Badge label={STATE_LABEL[st]} tone={TONE[st]} />
            </View>
            {c.unanswered > 0 ? <Small style={{ color: color.red }}>{c.unanswered} waiting over 10 minutes</Small> : null}
            {c.missing && c.on ? <Small style={{ color: color.red }}>Missing: {c.missing}</Small> : null}
            <Small>Last in {c.last_in ? when(c.last_in) : 'never'} · last automatic reply {c.last_reply ? when(c.last_reply) : 'never'}</Small>
            <Small>This week: {c.code_7d} by code, {c.assistant_7d} by the assistant, {c.person_7d} sent to a person</Small>
            <Small>{c.probe ? `Live check ${when(c.probe.at)}: ${c.probe.ok ? `answered by ${c.probe.by === 'code' ? 'code' : 'the assistant'} in ${c.probe.ms ?? 0} ms` : c.probe.note ?? 'no answer'}` : 'No live check yet.'}</Small>
          </Card>);
      })}
    </View>
  );
};
