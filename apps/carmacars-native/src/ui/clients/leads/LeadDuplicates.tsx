import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { color, font, space, TOUCH, type } from '@/theme';
import { Appear, Button, Wrap } from '@/ui/kit';
import type { ClientComp } from '../types';
import { age, type LeadDuplicate } from './model';
import { useLeads, type Msg } from './parts';

// web/src/features/sales-leads/LeadDuplicates.tsx. Duplicate leads (3230): the other leads of the same person, each with one
// Merge button. The older lead is kept; the other's message, calls, texts, chats and notes move to it.
export const LeadDuplicates: ClientComp<{ lead: string; rows: LeadDuplicate[]; base: string }> = ({ p: { lead, rows, base }, ctx }) => {
  const leads = useLeads();
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [done, setDone] = useState<string | null>(null);
  const run = async (action: string, p: Record<string, unknown>, okText: string, key: string) => {
    setPending(true);
    const r = await leads.lead<{ kept?: string; merged?: number }>(action, { lead, ...p });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.message });
    if (!r.ok) return;
    setDone(key);
    // the lead that was kept may be the other one: its page is where the work goes on
    if (r.data?.kept && r.data.kept !== lead) ctx.open(`${base}/${r.data.kept}`); else ctx.reload();
  };
  if (!rows.length) return null;
  return (
    <View testID="lead-duplicates">
      <Text style={[type.small, { color: color.body, marginBottom: space.md }]}>The same person wrote more than once. Merge keeps the oldest lead and moves everything from the other onto it: the message, calls, texts, chats and notes. Nothing is deleted.</Text>
      {newestFirst(rows, 'created_at').map((d) => (
        <View key={d.id} testID="lead-duplicate" style={{ borderTopWidth: 1, borderColor: color.line, paddingVertical: space.sm, opacity: done === d.id ? 0.5 : 1 }}>
          <Pressable accessibilityRole="link" accessibilityLabel={d.name ?? d.phone ?? d.email ?? 'Lead'} onPress={() => ctx.open(`${base}/${d.id}`)} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
            <Text style={{ fontFamily: font.semi, color: color.red, textDecorationLine: 'underline' }} numberOfLines={2}>{d.name ?? d.phone ?? d.email ?? 'Lead'}</Text>
          </Pressable>
          <Text style={type.small}>{d.source} · {age(d.created_at)} · {d.handled ? 'handled' : d.outcome ?? d.status} · {d.why}</Text>
          {d.excerpt ? <Text style={[type.small, { color: color.body }]} numberOfLines={3}>{d.excerpt}</Text> : null}
          <Wrap style={{ marginTop: space.sm }}>
            <Button label="Merge" busy={pending} onPress={() => void run('lead_merge', { other: d.id }, 'Merged.', d.id)} testID="lead-merge" />
            <Button label="Different person" variant="outline" disabled={pending} onPress={() => void run('lead_not_duplicate', { other: d.id }, 'Kept apart. We will not suggest this pair again.', d.id)} testID="lead-not-duplicate" />
          </Wrap>
        </View>))}
      {rows.length > 1 ? <Button label={`Merge all ${rows.length + 1} into the oldest`} variant="outline" busy={pending} onPress={() => void run('lead_merge_all', {}, 'All merged into the oldest lead.', 'all')} testID="lead-merge-all" /> : null}
      {msg ? <Appear><Text accessibilityLiveRegion="polite" style={[type.small, { color: msg.ok ? color.ok : color.red }]} testID="lead-merge-msg">{msg.text}</Text></Appear> : null}
    </View>
  );
};
