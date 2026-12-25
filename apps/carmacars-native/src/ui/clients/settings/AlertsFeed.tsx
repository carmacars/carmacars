// Mirrors web/src/features/alerts/AlertsFeed.tsx
import { newestFirst } from '@/ui/clients/common/rules';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Appear, Badge, Button, Chip, Empty, Notice, Row, Small, Wrap } from '@/ui/kit';
import { hhmm, useCall } from './_ui';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';

type Tier = 'urgent' | 'normal' | 'digest';
interface Item { id: string; code: string; tier: Tier; title: string; body: string | null; url: string; created_at: string; read_at: string | null; snoozed_until: string | null; group: string; ids?: string[]; names?: string[] }
type Filter = 'all' | 'unread' | 'urgent';
const FILTERS: Array<[Filter, string]> = [['all', 'All'], ['unread', 'Unread'], ['urgent', 'Urgent']];
const TIER_LABEL: Record<Tier, string> = { urgent: 'Urgent', normal: 'Alert', digest: 'For the digest' };
function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
}

export const AlertsFeed: ClientComp<{ initial: Item[]; filter: Filter; base: string }> = ({ p, ctx }) => {
  const [items, setItems] = useState(p.initial);
  const [msg, setMsg] = useState<string | null>(null);
  const { busy, fn } = useCall();
  const [now] = useState(() => Date.now());
  const unread = items.filter((x) => !x.read_at).length;
  const read = async (ids: string[] | null) => {
    const at = new Date().toISOString();
    setItems((xs) => xs.map((x) => (ids === null || ids.includes(x.id) || x.ids?.some((i) => ids.includes(i)) ? { ...x, read_at: x.read_at ?? at } : x)));
    const r = await fn('settings.markAlertsRead', { ids }); if (!r.ok) setMsg(r.message);
  };
  // REQ-1372: opening the feed leaves no number behind, as on the website (the Urgent view reads only what it shows)
  useEffect(() => {
    const ids = p.initial.filter((x) => !x.read_at).flatMap((x) => x.ids ?? [x.id]).slice(0, 200);
    if (p.filter === 'urgent' && !ids.length) return;
    const t = setTimeout(() => void read(p.filter === 'urgent' ? ids : null), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const snooze = async (id: string) => {
    const r = await fn<string>('settings.snoozeAlert', { id, minutes: 30 });
    if (!r.ok) { setMsg(r.message); return; }
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, snoozed_until: r.data } : x)));
    setMsg(r.data ? `Snoozed until ${hhmm(r.data)}. It comes again then.` : 'Already read.');
  };
  return (
    <View testID="alerts-feed">
      <Wrap style={{ marginBottom: space.sm }}>
        {FILTERS.map(([f, label]) => <Chip key={f} label={label} on={f === p.filter} onPress={() => ctx.open(f === 'unread' ? p.base : `${p.base}?f=${f}`)} testID={`alerts-filter-${f}`} />)}
      </Wrap>
      <Row style={{ justifyContent: 'space-between' }}>
        {unread > 0 ? <Small>{`${unread} unread`}</Small> : <View />}
        {unread > 0 ? <Button label="Mark all read" variant="outline" disabled={busy} onPress={() => void read(null)} testID="alerts-read-all" /> : null}
      </Row>
      {msg ? <Notice>{msg}</Notice> : null}
      {items.length === 0 ? (
        <Empty title={p.filter === 'unread' ? 'Nothing unread. You are up to date.' : p.filter === 'urgent' ? 'No urgent alerts.' : 'No alerts yet. New leads, requests, payments and anything urgent show here.'} />
      ) : newestFirst(items, 'created_at').map((x, i) => (
        <Appear key={x.id} delay={Math.min(i, 6) * 30}>
          <View testID="alert-item" style={{ borderBottomWidth: 1, borderBottomColor: color.line, paddingVertical: space.md, gap: 4, borderLeftWidth: x.read_at ? 0 : 3, borderLeftColor: x.tier === 'urgent' ? color.red : color.black, paddingLeft: x.read_at ? 0 : space.sm }}>
            <Pressable accessibilityRole="link" accessibilityLabel={`${x.read_at ? '' : 'Unread: '}${x.title}`} onPress={() => { if (!x.read_at) void read(x.ids ?? [x.id]); ctx.open(x.url || '/'); }}>
              <Text style={[type.h3, { color: color.ink }]}>{x.title}</Text>
            </Pressable>
            {x.body ? <Text style={type.body}>{x.body}</Text> : null}
            {x.names && x.ids && x.ids.length > 1 ? <Small>{`Who (${x.names.length}): ${x.names.join(', ')}`}</Small> : null}
            <Row style={{ flexWrap: 'wrap' }}>
              <Badge label={TIER_LABEL[x.tier]} tone={x.tier === 'urgent' ? 'red' : 'muted'} />
              <Small>{x.group}</Small>
              <Small>{ago(x.created_at, now)}</Small>
              {x.snoozed_until && !x.read_at && new Date(x.snoozed_until).getTime() > now ? <Small>{`Snoozed until ${hhmm(x.snoozed_until)}`}</Small> : null}
            </Row>
            {!x.read_at ? (
              <Row>
                {x.tier === 'urgent' ? <Button label="Snooze 30 min" variant="outline" disabled={busy} onPress={() => void snooze(x.id)} testID="alert-snooze" /> : null}
                <Button label="Mark read" variant="outline" disabled={busy} onPress={() => void read(x.ids ?? [x.id])} testID="alert-read" />
              </Row>
            ) : null}
          </View>
        </Appear>
      ))}
    </View>
  );
};
