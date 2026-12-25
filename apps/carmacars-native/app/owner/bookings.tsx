import { WEEKDAY } from '@/ui/layout';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Busy, Button, Card, Chip, Empty, Failed, Notice, Pair, Row, Screen, Small, Wrap } from '@/ui/kit';
import { FoldCard } from '@/ui/look';
import { FadeRow } from '@/ui/fade-row';
import { as, BOOKINGS, CARS, CARS_TAB_LABELS, HISTORY, OwnBookingForm, PillBadge, Tiles, Timeline, type BookingCard, type OwnerBookingsPage } from '@/ui/owner-cars';
import { useListSort } from '@/ui/sorted-list';
import type { SortKey } from '@/ui/clients/common/rules';

// Cars > Bookings (/owner/bookings; on the site /owner/vehicles?tab=bookings, web app/owner/vehicles/BookingsTab.tsx and
// RentalHistory.tsx): the next and last six weeks, what is out now, booked ahead and finished, the rental history, the
// calendar, and Book my own car.
type Bucket = 'trip' | 'upcoming' | 'past';
const DAY_NAMES = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function Booking({ b }: { b: BookingCard }) {
  return (
    <Card testID="owner-booking">
      <Row style={{ alignItems: 'flex-start', gap: space.md }}>
        <View style={{ alignItems: 'center', minWidth: 48 }}>
          <Text style={[type.h3, { color: color.red }]}>{b.from.d}</Text><Small>{b.from.m}</Small>
          <Small>to</Small>
          <Text style={type.body}>{b.to.d} {b.to.m}</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', rowGap: 4 }}><Text style={[type.h3, { flexGrow: 1, flexShrink: 1, flexBasis: 150 }]}>{b.car ?? b.number ?? ''}</Text><PillBadge pill={b.pill} /></Row>
          {b.number && b.car ? <Small>{b.number}</Small> : null}
          <Small>{b.range.replace(/,? 20\d\d/g, '')} · {b.days}</Small>
          {b.lines.map((l) => <Small key={l}>{l}</Small>)}
          <Pair k={b.moneyLabel} v={b.amount} strong={b.kind === 'amount'} />
          {b.note ? <Small>{b.note}</Small> : null}
        </View>
      </Row>
    </Card>
  );
}

export default function OwnerBookings() {
  const { api } = useApp();
  const [car, setCar] = useState<string | null>(null);
  const [hq, setHq] = useState<{ hcar: string | null; page: number }>({ hcar: null, page: 1 });
  const [bucket, setBucket] = useState<Bucket | null>(null);
  const [book, setBook] = useState(false);
  const [all, setAll] = useState(false);
  const [sort, setSort] = useListSort('owner-rental-history', ['newest', 'oldest']);
  const reorder = (s: SortKey) => { setSort(s); setHq({ ...hq, page: 1 }); };
  const query = { car: car ?? undefined, hcar: hq.hcar ?? undefined, order: sort, page: hq.page > 1 ? hq.page : undefined };
  const p = useLoad<OwnerBookingsPage>(`owner.bookingsPage:${car}:${hq.hcar}:${sort}:${hq.page}`, () => as<OwnerBookingsPage>(api.call('owner.bookingsPage', { query })));
  if (p.loading) return <><Stack.Screen options={{ title: CARS_TAB_LABELS.bookings }} /><Screen grouped><Busy label="Loading bookings" shape="cards" /></Screen></>;
  if (!p.data) return <><Stack.Screen options={{ title: CARS_TAB_LABELS.bookings }} /><Failed message={p.error ?? 'The bookings could not be loaded.'} onRetry={p.reload} /></>;
  const d = p.data;
  const on = bucket ?? d.first;
  const b = d.buckets.find((x) => x.key === on)!;
  const h = d.history;
  return (
    <Screen grouped onRefresh={p.reload} refreshing={p.refreshing} testID="owner-bookings">
      <Stack.Screen options={{ title: CARS_TAB_LABELS.bookings }} />
      <Small style={{ marginBottom: space.md }}>{CARS.purposeBookings}</Small>
      {d.cars.length > 1 ? (
        <FadeRow tint={color.grouped} contentContainerStyle={{ gap: space.sm }} style={{ marginBottom: space.md }}>
          <Chip label={BOOKINGS.allCars} on={!car} onPress={() => setCar(null)} testID="bookings-car-all" />
          {d.cars.map((c) => <Chip key={c.vehicle_id} label={c.name} on={car === c.vehicle_id} onPress={() => setCar(c.vehicle_id)} />)}
        </FadeRow>
      ) : null}
      <Wrap style={{ marginTop: space.md, marginBottom: space.md }}>
        {d.buckets.map((x) => <Chip key={x.key} label={`${x.label} (${x.count})`} on={x.key === on} onPress={() => { setBucket(x.key); setAll(false); }} testID={`bookings-bucket-${x.key}`} />)}
      </Wrap>
      {b.totals ? <Card><Tiles rows={b.totals} /></Card> : null}
      {b.cards.length ? (all ? b.cards : b.cards.slice(0, 8)).map((c, i) => <Appear key={c.id} delay={Math.min(i, 6) * 30}><Booking b={c} /></Appear>) : <Empty title={BOOKINGS.empty[on][0]} body={BOOKINGS.empty[on][1]} />}
      {!all && b.cards.length > 8 ? <Button label={`Show all ${b.cards.length}`} variant="outline" onPress={() => setAll(true)} testID="bookings-all" /> : null}
      {b.older ? <Small>{b.older}</Small> : null}
      <Small style={{ marginTop: space.sm }}>{BOOKINGS.explain}</Small>

      <Button label={BOOKINGS.bookOwn} variant={book ? 'ghost' : 'outline'} onPress={() => setBook((x) => !x)} testID="owner-book-own" />
      {book ? <Card><OwnBookingForm cars={d.bookable} initial={car ?? undefined} /></Card> : null}

      <View style={{ height: space.md }} />
      {d.ahead ? <FoldCard icon="calendar" title={d.ahead.title}><Timeline t={d.ahead} bare /></FoldCard> : null}
      {d.back ? <FoldCard icon="calendar" title={d.back.title}><Timeline t={d.back} bare /></FoldCard> : null}
      <FoldCard icon="clock" title={HISTORY.title} testID="bookings-history">
      <Small style={{ marginBottom: space.sm }}>{HISTORY.lead}</Small>
      {h.failed ? <Notice tone="warn">{HISTORY.failed}</Notice> : (
        <View testID="rental-history">
          <Tiles rows={h.totals} />
          {h.cars.length > 1 ? (
            <FadeRow tint={color.grouped} contentContainerStyle={{ gap: space.sm }} style={{ marginBottom: space.sm }}>
              <Chip label={HISTORY.allCars} on={!h.car} onPress={() => setHq({ ...hq, hcar: null, page: 1 })} />
              {h.cars.map((c) => <Chip key={c.vehicle_id} label={c.label} on={h.car === c.vehicle_id} onPress={() => setHq({ ...hq, hcar: c.vehicle_id, page: 1 })} />)}
            </FadeRow>
          ) : null}
          <Wrap style={{ marginBottom: space.sm }}>
            <Chip label={HISTORY.oldest} on={!h.newest} onPress={() => reorder('oldest')} />
            <Chip label={HISTORY.newest} on={h.newest} onPress={() => reorder('newest')} testID="history-newest" />
          </Wrap>
          {h.showing ? <Small>{h.showing}</Small> : null}
          {h.empty ? <Small>{h.empty}</Small> : null}
          {h.rows.map((r) => (
            <View key={r.id} testID="history-row" style={{ paddingVertical: space.md, borderTopWidth: 1, borderTopColor: color.line }}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flex: 1 }]}>{r.booking}</Text><Text style={type.h3}>{r.earned}</Text></Row>
              <Small>{r.car}</Small>
              <Small>{HISTORY.cols.pickup}: {r.pickup}</Small>
              <Small>{HISTORY.cols.ret}: {r.ret}</Small>
              <Small>{BOOKINGS.days(r.days)} · {r.status}</Small>
            </View>
          ))}
          {h.pages > 1 ? (
            <Row>
              <Button label={HISTORY.previous} variant="outline" disabled={h.page <= 1} onPress={() => setHq({ ...hq, page: h.page - 1 })} style={{ flex: 1 }} />
              <Small>{HISTORY.page(h.page, h.pages)}</Small>
              <Button label={HISTORY.next} variant="outline" disabled={h.page >= h.pages} onPress={() => setHq({ ...hq, page: h.page + 1 })} style={{ flex: 1 }} />
            </Row>
          ) : null}
          <Small>{HISTORY.foot}</Small>
        </View>
      )}
      </FoldCard>

      <FoldCard icon="grid" title={BOOKINGS.calendar} testID="bookings-calendar">
      {d.calendar.map((m) => (
        <View key={m.title} testID="owner-calendar" style={{ marginBottom: space.lg }}>
          <Text style={type.h3}>{m.title}</Text>
          <Small style={{ marginBottom: space.sm }}>{m.summary}</Small>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {DAY_NAMES.map((n, i) => <Text key={`h${i}`} style={[type.small, { width: WEEKDAY, textAlign: 'center' }]}>{n}</Text>)}
            {Array.from({ length: m.lead }, (_, i) => <View key={`l${i}`} style={{ width: WEEKDAY }} />)}
            {m.days.map((x) => (
              <View key={x.d} accessibilityLabel={`${x.d}: ${x.booked.map((k) => k.label).join(', ') || 'free'}`} style={{ width: WEEKDAY, aspectRatio: 1, padding: 2 }}>
                <View style={{ flex: 1, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: x.booked.length ? (x.booked.some((k) => k.own) ? color.okSoft : color.redSoft) : color.field }}>
                  <Text style={[type.small, { color: x.booked.length ? color.ink : color.muted, fontFamily: x.booked.length ? font.semi : font.text }]}>{x.d}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ))}
      </FoldCard>
    </Screen>
  );
}
