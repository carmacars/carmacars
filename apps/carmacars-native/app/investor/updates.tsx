import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { AREAS, UPDATES, filterUpdates, type Area, type Update } from '@/logic/investor';
import { color, font, space, type } from '@/theme';
import { Appear, Chip, Field, Screen, Small, Wrap } from '@/ui/kit';
import { FoldCard } from '@/ui/look';
import { Gate, Panel, WhatsNew, useInvestor, type FeedItem } from '@/ui/investor';

// Updates (app/investor/updates/page.tsx): What's new for investors, then every release by area, with a search and
// an area filter (features/investor/UpdatesView.tsx, the same filter function).
const longDay = (d: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));

export default function InvestorUpdates() {
  const router = useRouter();
  const l = useInvestor<{ feed: FeedItem[]; updates: Update[]; preview: boolean }>('investor.updates', 'investor.updates');
  const [q, setQ] = useState('');
  const [area, setArea] = useState<Area | ''>('');
  const shown = useMemo(() => (l.data ? filterUpdates(l.data.updates, q, area) : []), [l.data, q, area]);
  if (!l.data) return <><Stack.Screen options={{ title: UPDATES.title }} /><Gate l={l} label="Loading the updates" failed={UPDATES.loadFailed} /></>;
  const count = shown.reduce((n, u) => n + u.areas.reduce((m, a) => m + a.items.length, 0), 0);
  return (
    <Screen grouped testID="investor-updates" onRefresh={l.reload} refreshing={l.refreshing}>
      <Stack.Screen options={{ title: UPDATES.title }} />
      <WhatsNew feed={l.data.feed} />
      <Panel title={UPDATES.title}>
        <Small>{UPDATES.lead}</Small>
        {l.data.preview ? <Small testID="updates-preview">{UPDATES.preview}</Small> : null}
        <Field label={UPDATES.search} value={q} onChangeText={setQ} placeholder={UPDATES.searchHint} returnKeyType="search" testID="updates-search" />
        <Text style={type.label}>{UPDATES.area}</Text>
        <Wrap style={{ marginVertical: space.sm }}>
          <Chip label={UPDATES.everyArea} on={area === ''} onPress={() => setArea('')} />
          {AREAS.map((a) => <Chip key={a} label={a} on={area === a} onPress={() => setArea(a)} testID={`updates-area-${a}`} />)}
        </Wrap>
        <Small accessibilityLiveRegion="polite" testID="updates-count">{UPDATES.count(shown.length, count)}</Small>
      </Panel>
      {shown.map((u, i) => (
        <Appear key={u.release} delay={Math.min(i, 6) * 40}>
          <FoldCard key={`${q}${area}`} icon="spark" title={u.title} sub={UPDATES.live(longDay(u.date))} start={!!q || !!area} testID={`release-${u.release}`}>
            <Text style={[type.body, { marginVertical: space.sm }]}>{u.summary}</Text>
            {u.areas.map((a) => (
              <View key={a.area} style={{ marginBottom: space.sm }}>
                <Text style={[type.label, { color: color.ink, fontFamily: font.semi }]}>{a.area}</Text>
                {a.items.map((it) => <Small key={it}>• {it.replaceAll('**', '')}</Small>)}
              </View>
            ))}
          </FoldCard>
        </Appear>
      ))}
      {!shown.length ? <Panel testID="updates-none"><Small>{UPDATES.none}</Small></Panel> : null}
      {router ? null : null}
    </Screen>
  );
}
