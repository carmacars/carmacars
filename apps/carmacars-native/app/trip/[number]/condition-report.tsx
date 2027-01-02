import { Linking, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { money } from '@/logic/format';
import { color, font, radius, space, type } from '@/theme';
import { Busy, Pair, Screen, Small } from '@/ui/kit';
import { TripFailed } from '@/ui/renter/not-yours';
import { Dl, Section, StepHead } from '@/ui/renter/parts';
import { useView } from '@/ui/renter/load';
import type { ReportPhoto } from '@/logic/renter/shared';

// The photo report (the site's /account/bookings/[number]/condition-report): the check-in and check-out of the rental,
// times, kilometres, fuel, the dashboard photos, the return charges, then each side's facts, damage and photos.
function Photo({ p, wide }: { p: ReportPhoto; wide?: boolean }) {
  return (
    <View style={{ width: wide ? '100%' : '48%', marginBottom: space.sm }}>
      {p.url ? <Pressable accessibilityRole="imagebutton" accessibilityLabel={p.caption} onPress={() => void Linking.openURL(p.url!)}>
        <Image source={{ uri: p.url }} style={{ width: '100%', aspectRatio: 3 / 2, borderRadius: radius.md, backgroundColor: color.track }} contentFit="cover" />
      </Pressable> : <View style={{ aspectRatio: 3 / 2, borderRadius: radius.md, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' }}><Small>Not available</Small></View>}
      <Text style={[type.small, { marginTop: 2 }]}>{p.caption}{p.where ? <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => void Linking.openURL(p.where!)}> · where</Text> : null}</Text>
    </View>
  );
}

export default function ConditionReport() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const v = useView('renter.report', number);
  if (v.loading) return <Screen grouped><Busy /></Screen>;
  if (!v.data) return <TripFailed v={v} message="This page could not be loaded." />;
  const r = v.data;
  return (
    <Screen grouped testID="renter-report" onRefresh={v.reload} refreshing={v.refreshing}>
      <Stack.Screen options={{ title: `Booking ${number}` }} />
      <StepHead kicker="Check-in and check-out" title="Photo report" meta={`${r.car} · ${r.dates}`} />
      <Section title={r.title} testID="report-facts">
        {r.facts.map(([k, val]) => k === 'Late' && r.late
          ? <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: space.xs }}><Text style={type.small}>{k}</Text><Text style={[type.body, { color: color.red, fontFamily: font.semi, flexShrink: 1, textAlign: 'right' }]}>{val}</Text></View>
          : <Pair key={k} k={k} v={val} />)}
      </Section>
      {r.readings ? <Section title="Odometer and fuel" testID="report-readings">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          {r.readings.cells.map((c) => c.url ? <Photo key={c.label} p={{ url: c.url, caption: c.caption, where: null }} />
            : <View key={c.label} style={{ width: '48%' }}><View style={{ aspectRatio: 3 / 2, borderRadius: radius.md, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' }}><Small>No dashboard photo</Small></View><Small>{c.caption}</Small></View>)}
        </View>
        {r.readings.line ? <Small>{r.readings.line}</Small> : null}
        {r.readings.charges.length ? <Dl rows={r.readings.charges.map((c) => [c.label, money(c.amount_cents)])} /> : null}
      </Section> : null}
      {r.charges.length ? <Section title="Return charges" testID="report-charges">
        <Small>From the readings and the times above. Your itemized statement follows.</Small>
        <Dl rows={r.charges.map((c) => [c.label, money(c.amount_cents)])} />
      </Section> : null}
      {r.sides.length === 0 ? <Small>Nothing is recorded yet. The photo report appears here once staff save one.</Small> : null}
      {r.sides.map((s) => (
        <Section key={s.id} title={s.title} testID={`report-${s.id}`}>
          {s.rows.map(([k, val]) => <Pair key={k} k={k} v={val} />)}
          <Text style={[type.eyebrow, { color: color.muted, marginTop: space.md }]}>Damage</Text>
          {s.damages.length ? s.damages.map((d) => <Text key={d} style={type.small}>{'•'} {d}</Text>) : <Small>None recorded.</Small>}
          <Text style={[type.eyebrow, { color: color.muted, marginTop: space.md, marginBottom: space.xs }]}>Photos ({s.photos.length})</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>{s.photos.map((p, i) => <Photo key={`${p.caption}-${i}`} p={p} />)}</View>
        </Section>))}
    </Screen>
  );
}
