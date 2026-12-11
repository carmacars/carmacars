// Mirrors web/src/features/auto-reply/AutoReplies.tsx
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Small } from '@/ui/kit';
import { useAct } from '../act';
import { color, type } from '@/theme';
import type { ClientComp } from '../types';

type Row = { id: string; channel: string; question: string | null; answer: string | null; status: 'sent' | 'queued' | 'handoff' | 'skipped' | 'failed'; reason: string | null; at: string };
type Data = { today: Record<string, number>; rows: Row[] };
const CH: Record<string, string> = { sms: 'Text', email: 'Email', chat: 'Chat', whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' };
const ST: Record<Row['status'], string> = { sent: 'Answered', queued: 'Answer held for the quiet hours', handoff: 'For a person', skipped: 'Not answered', failed: 'Failed' };
const when = (s: string) => new Date(s).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const AutoReplies: ClientComp<{ limit?: number }> = ({ p }) => {
  const act = useAct();
  const limit = p.limit ?? 20;
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => { let on = true; void act<Data>('fn', 'settings.staffRead', { what: 'auto_replies', p: { limit } }).then((r) => { if (on && r.ok) setD(r.data); }, () => undefined); return () => { on = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [limit]);
  if (!d) return null;
  const t = d.today;
  return (
    <Appear><View testID="auto-replies" style={{ gap: 8 }}>
      <Small>{`Today: ${t.sent ?? 0} answered, ${t.queued ?? 0} held for the quiet hours, ${t.handoff ?? 0} for a person, ${t.skipped ?? 0} not answered (off, the daily cap, or the free AI allowance used). Answers come only from the FAQ (Settings > Site content); a question it does not cover is left for staff.`}</Small>
      {d.rows.length ? d.rows.map((r) => (
        <View key={r.id} accessibilityLabel="Recent automatic answers">
          <Text style={type.small}><Text style={{ color: color.ink }}>{CH[r.channel] ?? r.channel}</Text>{` · ${when(r.at)} · ${ST[r.status]}${r.reason && r.status !== 'sent' ? ` (${r.reason})` : ''}`}</Text>
          {r.question ? <Small>{`Q: ${r.question.slice(0, 200)}`}</Small> : null}
          {r.answer ? <Text style={type.small}>{`A: ${r.answer.slice(0, 300)}`}</Text> : null}
        </View>
      )) : <Small>No questions yet.</Small>}
    </View></Appear>
  );
};
