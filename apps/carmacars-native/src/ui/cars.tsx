import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { Image } from 'expo-image';
import { money } from '@/logic/format';
import { noFilters, searchCars, type Hit } from '@/logic/search';
import { color, radius, space, type } from '@/theme';
import { Appear, Badge, Card, Row, Small } from '@/ui/kit';
import { img } from '@/ui/book/img';

// A car as a card (the fleet list, the Home tab's rail, a deal's cars): the website's CarCard, drawn natively.
export function CarRow({ hit, index, onPress }: { hit: Hit; index: number; onPress: () => void }) {
  const c = hit.car;
  const name = `${c.year ? `${c.year} ` : ''}${c.make} ${hit.family}`;
  const rate = hit.quote?.daily_rate_cents ?? c.daily_rate_cents;
  return (
    <Appear delay={Math.min(index, 6) * 40} style={{ paddingHorizontal: space.lg }}>
      <Card onPress={onPress} label={`${name}, ${money(rate)} a day`} style={{ padding: 0, overflow: 'hidden' }} testID={`car-${c.slug}`}>
        {c.cover ? <Image source={{ uri: img(c.cover.url) }} style={s.cover} contentFit="cover" transition={150} accessibilityLabel={c.cover.alt ?? name} /> : <View style={[s.cover, { backgroundColor: color.field }]} />}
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
const s = StyleSheet.create({ cover: { width: '100%', aspectRatio: 16 / 10, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg } });

/** The fleet as a swipeable rail (the website's home "Pick your car." rail), then a card that opens every car. */
export function CarRail({ title, lead, limit = 7 }: { title?: string; lead?: string; limit?: number }) {
  const { api } = useApp();
  const router = useRouter();
  const fleet = useLoad('cars', () => api.call('cars'));
  const hits = searchCars(fleet.data?.cars ?? [], noFilters(), null).slice(0, limit);
  if (!hits.length) return null;
  return (
    <View style={{ marginTop: space.xl }}>
      {title ? <Text accessibilityRole="header" style={[type.d1, { paddingHorizontal: space.lg, fontSize: 30, lineHeight: 34 }]}>{title}</Text> : null}
      {lead ? <Small style={{ paddingHorizontal: space.lg, marginTop: space.xs, fontSize: 15 }}>{lead}</Small> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={300} decelerationRate="fast" contentContainerStyle={{ paddingHorizontal: space.sm, paddingTop: space.md }}>
        {hits.map((h, i) => (
          <View key={h.car.vehicle_id} style={{ width: 300 }}>
            <CarRow hit={h} index={i} onPress={() => router.push({ pathname: '/car/[slug]', params: { slug: h.car.slug } } as never)} />
          </View>
        ))}
        <View style={{ width: 220, paddingHorizontal: space.sm }}>
          <Card onPress={() => router.push('/cars' as never)} label="See every car" style={{ flex: 1, justifyContent: 'center', backgroundColor: color.black, borderColor: color.black }}>
            <Text style={[type.h2, { color: color.white }]}>See every car</Text>
            <Text style={[type.body, { color: color.redOnInk, marginTop: space.xs }]}>Open the fleet ›</Text>
          </Card>
        </View>
      </ScrollView>
    </View>
  );
}
