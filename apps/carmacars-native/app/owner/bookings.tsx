import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Busy, Button, Card, Chip, Empty, Failed, H2, Notice, Pair, Row, Screen, Small, Wrap } from '@/ui/kit';
import { FadeRow } from '@/ui/fade-row';
import { as, BOOKINGS, CARS, CARS_TAB_LABELS, HISTORY, OwnBookingForm, PillBadge, Timeline, type BookingCard, type OwnerBookingsPage } from '@/ui/owner-cars';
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
          <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flex: 1 }]}>{b.car ?? b.number ?? ''}</Text><PillBadge pill={b.pill} /></Row>
          {b.number && b.car ? <Small>{b.number}</Small> : null}
          <Small>{b.range} · {b.days}</Small>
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
  const [sort, setSort] = useListSort('owner-rental-history', ['newest', 'oldest']);
  const reorder = (s: SortKey) => { setSort(s); setHq({ ...hq, page: 1 }); };
  const query = { car: car ?? undefined, hcar: hq.hcar ?? undefined, order: sort, page: hq.page > 1 ? hq.page : undefined };
  const p = useLoad<OwnerBookingsPage>(`owner.bookingsPage:${car}:${hq.hcar}:${sort}:${hq.page}`, () => as<OwnerBookingsPage>(api.call('owner.bookingsPage', { query })));
  if (p.loading) return <><Stack.Screen options={{ title: CARS_TAB_LABELS.bookings }} /><Busy label="Loading bookings" shape="cards" /></>;
  if (!p.data) return <><Stack.Screen options={{ title: CARS_TAB_LABELS.bookings }} /><Failed message={p.error ?? 'The bookings could not be loaded.'} onRetry={p.reload} /></>;
  const d = p.data;
  const on = bucket ?? d.first;
  const b = d.buckets.find((x) => x.key === on)!;
  const h = d.history;
  return (
    <Screen onRefresh={p.reload} refreshing={p.refreshing} testID="owner-bookings">
      <Stack.Screen options={{ title: CARS_TAB_LABELS.bookings }} />
      <Small style={{ marginBottom: space.md }}>{CARS.purposeBookings}</Small>
      {d.cars.length > 1 ? (
        <FadeRow tint={color.white} contentContainerStyle={{ gap: space.sm }} style={{ marginBottom: space.md }}>
          <Chip label={BOOKINGS.allCars} on={!car} onPress={() => setCar(null)} testID="bookings-car-all" />
          {d.cars.map((c) => <Chip key={c.vehicle_id} label={c.name} on={car === c.vehicle_id} onPress={() => setCar(c.vehicle_id)} />)}
        </FadeRow>
      ) : null}
      <Button label={BOOKINGS.bookOwn} variant={book ? 'ghost' : 'outline'} onPress={() => setBook((x) => !x)} testID="owner-book-own" />
      {book ? <Card><OwnBookingForm cars={d.bookable} initial={car ?? undefined} /></Card> : null}

      {d.ahead ? <Timeline t={d.ahead} /> : null}
      {d.back ? <Timeline t={d.back} /> : null}

      <Wrap style={{ marginTop: space.md, marginBottom: space.md }}>
        {d.buckets.map((x) => <Chip key={x.key} label={`${x.label} (${x.count})`} on={x.key === on} onPress={() => setBucket(x.key)} testID={`bookings-bucket-${x.key}`} />)}
      </Wrap>
      {b.totals ? <Card>{b.totals.map(([k, v]) => <Pair key={k} k={k} v={v} />)}</Card> : null}
      {b.cards.length ? b.cards.map((c, i) => <Appear key={c.id} delay={Math.min(i, 6) * 30}><Booking b={c} /></Appear>) : <Empty title={BOOKINGS.empty[on][0]} body={BOOKINGS.empty[on][1]} />}
      {b.older ? <Small>{b.older}</Small> : null}
      <Small style={{ marginTop: space.sm }}>{BOOKINGS.explain}</Small>

      <H2>{HISTORY.title}</H2>
      <Small style={{ marginBottom: space.sm }}>{HISTORY.lead}</Small>
      {h.failed ? <Notice tone="warn">{HISTORY.failed}</Notice> : (
        <View testID="rental-history">
          <Card>{h.totals.map(([k, v]) => <Pair key={k} k={k} v={v} />)}</Card>
          {h.cars.length > 1 ? (
            <FadeRow tint={color.white} contentContainerStyle={{ gap: space.sm }} style={{ marginBottom: space.sm }}>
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
            <Card key={r.id} testID="history-row">
              <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flex: 1 }]}>{r.booking}</Text><Text style={type.h3}>{r.earned}</Text></Row>
              <Small>{r.car}</Small>
              <Small>{HISTORY.cols.pickup}: {r.pickup}</Small>
              <Small>{HISTORY.cols.ret}: {r.ret}</Small>
              <Small>{BOOKINGS.days(r.days)} · {r.status}</Small>
            </Card>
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

      <H2>{BOOKINGS.calendar}</H2>
      {d.calendar.map((m) => (
        <Card key={m.title} testID="owner-calendar">
          <Text style={type.h3}>{m.title}</Text>
          <Small style={{ marginBottom: space.sm }}>{m.summary}</Small>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {DAY_NAMES.map((n, i) => <Text key={`h${i}`} style={[type.small, { width: `${100 / 7}%`, textAlign: 'center' }]}>{n}</Text>)}
            {Array.from({ length: m.lead }, (_, i) => <View key={`l${i}`} style={{ width: `${100 / 7}%` }} />)}
            {m.days.map((x) => (
              <View key={x.d} accessibilityLabel={`${x.d}: ${x.booked.map((k) => k.label).join(', ') || 'free'}`} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 2 }}>
                <View style={{ flex: 1, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: x.booked.length ? (x.booked.some((k) => k.own) ? color.okSoft : color.redSoft) : color.field }}>
                  <Text style={[type.small, { color: x.booked.length ? color.ink : color.muted, fontFamily: x.booked.length ? font.semi : font.text }]}>{x.d}</Text>
                </View>
              </View>
            ))}
          </View>
        </Card>
      ))}
    </Screen>
  );
}
