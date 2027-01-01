import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { CarPhoto } from '@/ui/car-photo';
import { money } from '@/logic/format';
import { noFilters, searchCars, type Hit } from '@/logic/search';
import { color, radius, space, textSize, type } from '@/theme';
import { Appear, Badge, Card, Row, Small } from '@/ui/kit';
import { img } from '@/ui/book/img';
import { TypeRow } from '@/ui/book/TypeRow';
import { EDGE, GAP, IconTile, RAISED, SectionHead } from '@/ui/look';

// A car as a card (the fleet list, the Home tab's rail, a deal's cars): the website's CarCard, drawn natively.
export function CarRow({ hit, index, onPress }: { hit: Hit; index: number; onPress: () => void }) {
  const c = hit.car;
  const name = `${c.year ? `${c.year} ` : ''}${c.make} ${hit.family}`;
  const rate = hit.quote?.daily_rate_cents ?? c.daily_rate_cents;
  return (
    <Appear delay={Math.min(index, 6) * 40} style={{ paddingHorizontal: space.lg }}>
      <Card onPress={onPress} label={`${name}, ${money(rate)} a day`} style={{ padding: 0, overflow: 'hidden' }} testID={`car-${c.slug}`}>
        <CarPhoto uri={c.cover ? img(c.cover.url) : null} alt={c.cover?.alt ?? name} icon={56} style={s.cover} />
        <View style={{ padding: space.lg }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={type.h3}>{name}</Text>
              <Small>{[c.trim && c.trim !== hit.family ? c.trim : null, c.seats ? `${c.seats} seats` : null, c.transmission].filter(Boolean).join(' · ')}</Small>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[type.h3, { color: color.red, fontVariant: ['tabular-nums'] }]}>{money(rate)}</Text>
              <Small>a day</Small>
            </View>
          </Row>
          {hit.quote ? <Small style={{ marginTop: space.xs, color: color.ink }}>{money(hit.quote.total_cents)} for {hit.quote.billable_days} day{hit.quote.billable_days === 1 ? '' : 's'}, tax in</Small> : null}
          {c.insurance_included ? <View style={{ marginTop: space.sm }}><Badge label="Insurance included" tone="ok" /></View> : null}
        </View>
      </Card>
    </Appear>
  );
}
const s = StyleSheet.create({ cover: { width: '100%', aspectRatio: 3 / 2, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg } });

/** The fleet as a swipeable rail (the website's home "Pick your car." rail), then a card that opens every car. */
export function CarRail({ title, lead, limit = 7 }: { title?: string; lead?: string; limit?: number }) {
  const { api } = useApp();
  const router = useRouter();
  const fleet = useLoad('cars', () => api.call('cars'));
  const hits = searchCars(fleet.data?.cars ?? [], noFilters(), null).slice(0, limit);
  if (!hits.length) return null;
  return (
    <View style={{ marginTop: 4 }}>
      {title ? <SectionHead title={title} action="See every car" onAction={() => router.push('/cars' as never)} style={{ marginHorizontal: EDGE, marginTop: 24, marginBottom: 4 }} /> : null}
      {lead ? <Small style={{ paddingHorizontal: EDGE }}>{lead}</Small> : null}
      {/* REQ-1323: the space under the row is the cards' shadow, which the scroll view would cut */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={RAIL + GAP} decelerationRate="fast" contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: 10, paddingBottom: 18, gap: GAP }}>
        {hits.map((h) => {
          const c = h.car; const name = `${c.year ? `${c.year} ` : ''}${c.make} ${h.family}`; const rate = h.quote?.daily_rate_cents ?? c.daily_rate_cents;
          return (
            <Pressable key={c.vehicle_id} testID={`car-${c.slug}`} accessibilityRole="button" accessibilityLabel={`${name}, ${money(rate)} a day`} onPress={() => router.push({ pathname: '/car/[slug]', params: { slug: c.slug } } as never)}
              style={({ pressed }) => [RAISED, { width: RAIL }, pressed && { opacity: 0.85 }]}>
              <CarPhoto uri={c.cover ? img(c.cover.url) : null} alt={c.cover?.alt ?? name} icon={56} style={{ width: '100%', aspectRatio: 3 / 2, borderTopLeftRadius: 16, borderTopRightRadius: 16 }} />
              <View style={{ padding: 14, gap: 2, flexGrow: 1 }}>
                <Text style={[type.h3, { fontSize: textSize.lead, lineHeight: 22 }]} numberOfLines={2}>{name}</Text>
                <Small>{[c.seats ? `${c.seats} seats` : null, c.transmission].filter(Boolean).join(' · ')}</Small>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5, marginTop: 'auto', paddingTop: 6 }}><Text style={[type.h3, { fontVariant: ['tabular-nums'] }]}>{money(rate)}</Text><Small>a day</Small></View>
              </View>
            </Pressable>);
        })}
        <Pressable onPress={() => router.push('/cars' as never)} accessibilityRole="button" accessibilityLabel="See every car" style={({ pressed }) => [RAISED, { width: 160, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 14 }, pressed && { backgroundColor: color.field }]}>
          <IconTile icon="car" size={56} tone="ink" />
          <Text style={[type.h3, { fontSize: textSize.lead, lineHeight: 22, textAlign: 'center' }]}>See every car</Text>
          <Text style={[type.label, { color: color.red, fontSize: textSize.sm }]}>Open the fleet</Text>
        </Pressable>
      </ScrollView>
      <TypeRow tint={color.grouped} />
    </View>
  );
}
const RAIL = 252;
