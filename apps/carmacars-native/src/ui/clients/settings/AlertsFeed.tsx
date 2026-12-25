// Mirrors web/src/features/alerts/AlertsFeed.tsx
import { newestFirst } from '@/ui/clients/common/rules';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Chip, Notice, Wrap } from '@/ui/kit';
import { Icon, type IconName } from '@/ui/icons';
import { IconTile, Nothing, Pill, RAISED } from '@/ui/look';
import { hhmm, useCall } from './_ui';
import { color, font, textSize } from '@/theme';
import type { ClientComp } from '../types';
import { hotTone, kindWords, lineText, reasonsOf, scoreOf, TONE_WORDS, urgentIds } from '../../../../../../web/src/features/alerts/person.ts';
import type { AlertItem } from '../../../../../../web/src/features/alerts/types.ts';

type Tier = 'urgent' | 'normal' | 'digest';
type Item = AlertItem;
type Filter = 'all' | 'unread' | 'urgent';
const FILTERS: Array<[Filter, string]> = [['unread', 'Unread'], ['all', 'All alerts'], ['urgent', 'Urgent']];
const TIER_LABEL: Record<Tier, string> = { urgent: 'Urgent', normal: 'Alert', digest: 'For the digest' };
/** What an alert is about, as a picture before its words. */
const ICONS: Array<[RegExp, IconName]> = [[/lead|visitor/i, 'spark'], [/message|text|chat/i, 'chat'], [/call|phone/i, 'phone'], [/pay|money|refund|deposit|invoice|toll/i, 'money'], [/pickup|return|field|job|car|fleet/i, 'car'], [/request|booking|offer|trip/i, 'calendar'], [/document|licen|sign/i, 'file'], [/owner|customer|renter|staff/i, 'user'], [/win|review/i, 'heart']];
const iconOf = (x: Item): IconName => (ICONS.find(([r]) => r.test(x.title)) ?? ICONS.find(([r]) => r.test(`${x.code} ${x.group}`)))?.[1] ?? 'bell';
function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
}

export const AlertsFeed: ClientComp<{ initial: Item[]; filter: Filter; base: string }> = ({ p, ctx }) => {
  const [items, setItems] = useState(p.initial);
  // REQ-1192: a new alert joins the open list when the page is read again; what was read here stays
  const [from, setFrom] = useState({ initial: p.initial, filter: p.filter });
  if (from.initial !== p.initial) {
    setFrom({ initial: p.initial, filter: p.filter });
    if (from.filter !== p.filter) setItems(p.initial);
    const have = new Set(items.map((x) => x.id));
    const fresh = p.initial.filter((x) => !have.has(x.id));
    if (from.filter === p.filter && fresh.length) setItems([...fresh, ...items]);
  }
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
  const swept = useRef(false);
  useEffect(() => {
    const ids = p.initial.filter((x) => !x.read_at).flatMap((x) => x.ids ?? [x.id]).slice(0, 200);
    if (!ids.length && (p.filter === 'urgent' || swept.current)) return;
    const t = setTimeout(() => { swept.current = true; void read(p.filter === 'urgent' ? ids : null); }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.initial, p.filter]);
  // a joined card snoozes each of its urgent alerts (its newest one may not be the urgent one)
  const snooze = async (card: Item) => {
    let until: string | null = null;
    for (const id of urgentIds(card)) {
      const r = await fn<string | null>('settings.snoozeAlert', { id, minutes: 30 });
      if (!r.ok) { setMsg(r.message); return; }
      until = r.data ?? until;
    }
    setItems((xs) => xs.map((x) => (x.id === card.id ? { ...x, snoozed_until: until } : x)));
    setMsg(until ? `Snoozed until ${hhmm(until)}. It comes again then.` : 'Already read.');
  };
  return (
    <View testID="alerts-feed">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Wrap style={{ flexGrow: 1 }}>{FILTERS.map(([f, label]) => <Chip key={f} label={label} on={f === p.filter} onPress={() => ctx.open(f === 'unread' ? p.base : `${p.base}?f=${f}`)} testID={`alerts-filter-${f}`} />)}</Wrap>
        {unread > 0 ? <Pressable accessibilityRole="button" accessibilityHint={`${unread} unread`} disabled={busy} onPress={() => void read(null)} testID="alerts-read-all" style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ fontFamily: font.semi, fontSize: textSize.sub, color: color.red }}>Mark all read</Text></Pressable> : null}
      </View>
      {msg ? <Notice>{msg}</Notice> : null}
      {items.length === 0 ? (
        <Nothing icon={p.filter === 'urgent' ? 'tick' : 'bell'} title={p.filter === 'unread' ? 'Nothing unread. You are up to date.' : p.filter === 'urgent' ? 'No urgent alerts.' : 'No alerts yet.'} body={p.filter === 'all' ? 'New leads, requests, payments and anything urgent show here.' : undefined} />
      ) : <View style={[RAISED, { overflow: 'hidden' }]}>{newestFirst(items, 'created_at').map((x, i) => {
        const fresh = !x.read_at, hot = x.tier === 'urgent';
        const slept = fresh && x.snoozed_until && new Date(x.snoozed_until).getTime() > now ? `Snoozed until ${hhmm(x.snoozed_until)}` : null;
        return (
          <View key={x.id} testID="alert-item" style={[s.row, i > 0 && s.line]}>
            <Pressable accessibilityRole="link" accessibilityLabel={`${fresh ? 'Unread: ' : ''}${x.title}${x.body ? `. ${x.body}` : ''}`} onPress={() => { if (fresh) void read(x.ids ?? [x.id]); ctx.open(x.url || '/'); }} style={({ pressed }) => [s.main, pressed && { opacity: 0.6 }]}>
              <IconTile icon={iconOf(x)} size={40} tone={hot && fresh ? 'red' : 'light'} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={[s.title, !fresh && { fontFamily: font.medium, color: color.nightMid }]} numberOfLines={3}>{x.title}</Text>
                {x.body && !(x.lines && x.lines.length > 1) ? <Text style={s.body} numberOfLines={3}>{x.body}</Text> : null}
                {x.names && x.ids && x.ids.length > 1 ? <Text style={s.body}>{`Who (${x.names.length}): ${x.names.join(', ')}`}</Text> : null}
                <Text style={s.when}>{[x.tier === 'digest' ? TIER_LABEL.digest : null, x.group === 'Other' ? null : x.group, ago(x.created_at, now), slept].filter(Boolean).join(' · ')}</Text>
              </View>
            </Pressable>
            {fresh ? <Pressable accessibilityRole="button" accessibilityLabel="Mark read" disabled={busy} onPress={() => void read(x.ids ?? [x.id])} testID="alert-read" style={s.tick}><View style={s.tickIn}><Icon name="tick" size={16} tint={color.ink} stroke={2.4} /></View></Pressable> : null}
            <Hot x={x} />
            {x.lines && x.lines.length > 1 ? <View style={s.under} testID="alert-lines"><Text style={s.when}>{x.lines.length} alerts in a row</Text>
              {newestFirst(x.lines, 'created_at').map((l) => (
                <Pressable key={l.id} accessibilityRole="link" onPress={() => { if (fresh) void read(x.ids ?? [x.id]); ctx.open(l.url || '/'); }} style={({ pressed }) => [s.lineRow, pressed && { opacity: 0.6 }]}>
                  <Text style={[s.body, !l.read_at && { color: color.ink }]}><Text style={{ fontFamily: font.semi }}>{`${hhmm(l.created_at)} ${kindWords(l.code)}`}</Text>{` ${lineText(l)}`}</Text></Pressable>))}</View> : null}
            {hot ? <View style={s.hot}><Pill label={TIER_LABEL.urgent} tone={fresh ? 'red' : 'grey'} />
              {fresh ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => void snooze(x)} testID="alert-snooze" hitSlop={8} style={s.snooze}><Icon name="clock" size={15} tint={color.ink} /><Text style={s.snoozeT}>Snooze 30 min</Text></Pressable> : null}</View> : null}
          </View>);
      })}</View>}
    </View>
  );
};

/** REQ-1248: a hot visitor alert shows the score out of 100, its band and the reasons. */
function Hot({ x }: { x: Item }) {
  const l = x.code === 'staff_hot_visitor' ? x : x.lines?.find((y) => y.code === 'staff_hot_visitor');
  if (!l) return null;
  const src = { code: 'staff_hot_visitor', body: l.body, data: x.data };
  const score = scoreOf(src), reasons = reasonsOf(src);
  if (score === null && !reasons.length) return null;
  const tone = score === null ? null : hotTone(score);
  return (
    <View style={s.under} testID="alert-hot">
      {tone ? <Pill label={`${score} of 100, ${TONE_WORDS[tone]}`} tone={tone === 'blazing' || tone === 'hot' ? 'red' : tone === 'warm' ? 'warn' : 'grey'} /> : null}
      {reasons.map((r, i) => <Text key={i} style={s.body}>{typeof r.weight === 'number' ? `+${r.weight} ` : ''}{r.label}</Text>)}
    </View>
  );
}

const s = StyleSheet.create({
  under: { width: '100%', alignItems: 'flex-start', gap: 4, paddingLeft: 52, paddingRight: 10, marginTop: 6 },
  lineRow: { minHeight: 44, justifyContent: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', paddingLeft: 14, paddingRight: 4, paddingVertical: 12 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.fillLine },
  main: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', gap: 12, paddingRight: 8 },
  title: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 21, color: color.ink },
  body: { fontFamily: font.text, fontSize: textSize.sm, lineHeight: 19, color: color.groupedText },
  when: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 18, color: color.mark, marginTop: 2 },
  tick: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  tickIn: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' },
  hot: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingLeft: 52, marginTop: 8 },
  snooze: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: color.fill },
  snoozeT: { fontFamily: font.semi, fontSize: textSize.xs, color: color.ink }
});
