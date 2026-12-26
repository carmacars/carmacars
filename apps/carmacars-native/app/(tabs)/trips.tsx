import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { CarPhoto } from '@/ui/car-photo';
import { useRouter } from 'expo-router';
import { keepAhead, useAct, useApp, useLoad } from '@/app-state';
import type { HomeView, TripRow } from '@/logic/renter/shared';
import { color, space, textSize, type } from '@/theme';
import { Appear, Busy, Button, Card, Failed, Notice, P, Row, Screen, Small } from '@/ui/kit';
import { CheckinLine, HeroCard, NextPanel, OwedList, StatusBadge, Tracker, useGo } from '@/ui/renter/parts';
import { IconTile, ItemRow, Nothing, SectionHead } from '@/ui/look';
import { LoyaltyCard } from '@/ui/renter/loyalty';
import { BookNowPopup } from '@/ui/renter/book-now';
import { RenterTop } from '@/ui/account/top';
import { PullActions } from '@/ui/screen/pull-actions';
import { PULL_LISTS } from '../../../../web/src/features/pull-refresh/lists.ts';
import { Discounts } from '../account/rewards';
import type { SavedDiscount } from '@/logic/account/shared';
import { SortedList } from '@/ui/sorted-list';

// Your trips (the site's /account and /account/bookings): the notice of earlier requests found by the email, Do this
// next for the nearest trip with its steps, the check-in visit, every other trip still to sign or pay, the nearest trip's
// hero, the other trips, the past trips (folded when there are others) and the trips where you are a driver.
export default function Trips() {
  const { api, session } = useApp();
  const router = useRouter();
  const go = useGo();
  const home = useLoad<HomeView>(session ? 'renter.home' : null, () => api.call('renter.home'));
  const seen = useAct();
  const [every, setEvery] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const [numbersOpen, setNumbersOpen] = useState(false);
  // REQ-1321: the nearest trip and its incident card are kept on the phone for a place with no signal
  const near = home.data?.hero?.number ?? null;
  const card = home.data?.incident ?? null;
  useEffect(() => {
    if (near) void keepAhead(`renter.booking:${near}`, () => api.call('renter.booking', { params: { number: near } }));
    if (card === null) return;
    const b = new URLSearchParams(card.split('?')[1] ?? '').get('b') ?? '';
    for (const x of new Set(['', b])) void keepAhead(`account:incident:${x}`, () => api.call('account.incident', { query: x ? { b: x } : {} }));
  }, [api, near, card]);
  if (!session) return <Screen grouped><Nothing icon="calendar" title="Your trips live here" body="Sign in to see your bookings, sign your agreement, pay and check in." action={<Button label="Sign in" onPress={() => router.push('/sign-in')} />} /></Screen>;
  if (home.loading) return <Screen grouped><Busy label="Loading your trips" shape="cards" /></Screen>;
  if (!home.data) return <Failed message={home.error ?? 'Your trips could not be loaded.'} onRetry={home.reload} />;
  const h = home.data;
  const l = h.linked;
  const n = l?.bookings.length ?? 0;
  const pastList = <View><SortedList list="renter-trips" rows={h.past}>{(t) => <PastCard key={t.number} t={t} />}</SortedList></View>;

  return (
    <PullActions onRefresh={home.reload} refreshing={home.refreshing} testID="trips" grouped
      actions={PULL_LISTS['/account']!.actions.map((a) => ({ key: a.key, label: a.label, glyph: a.glyph, onPress: () => go(a.to) }))}>
      {home.error ? <Notice tone="warn">{home.error}</Notice> : null}
      <RenterTop />
      {l ? (
        <Appear><Notice tone="ok" title="We found earlier requests made with your email">
          {/* past three numbers, the count and the list folded (the site's LinkedNotice) */}
          <P>{n > 0 && n <= 3 ? `${n === 1 ? 'Request' : 'Requests'} ${l.bookings.join(', ')} ${n === 1 ? 'is' : 'are'} now in your trips. ` : ''}{n > 3 ? `${n} requests are now in your trips. ` : ''}
            {l.drivers > 0 ? `You are named as a driver on ${l.drivers === 1 ? 'a booking' : `${l.drivers} bookings`}; see below. ` : ''}</P>
          {n > 3 ? <Button label={numbersOpen ? 'Hide the numbers' : 'Show the numbers'} variant="text" size="sm" testID="linked-numbers" onPress={() => setNumbersOpen(!numbersOpen)} /> : null}
          {n > 3 && numbersOpen ? <Appear><Small>{l.bookings.join(', ')}</Small></Appear> : null}
          <Button label="Got it" variant="text" size="sm" busy={!!seen.busy} testID="linked-seen"
            onPress={() => void seen.act('seen', () => api.call('renter.linkedSeen')).then((r) => { if (r.ok) home.reload(); })} />
        </Notice></Appear>
      ) : null}
      {h.empty ? (
        <Nothing icon="calendar" title="No trips yet" body="Pick a car and dates and send a request. Nothing is charged until you approve an offer." action={<Button label="Find a car" onPress={() => router.push('/cars' as never)} testID="trips-empty" />} />
      ) : (<>
        {h.next ? <NextPanel a={h.next} car={h.hero} onCar={h.hero ? () => router.push(`/trip/${h.hero!.number}` as never) : undefined} extra={<>
          {h.phone ? <Button label="Call us" variant="outline" onPress={() => go(`tel:${h.phone!.tel}`)} testID="now-call" /> : null}
          {h.incident ? <Button label="Incident card" variant="outline" onPress={() => go(h.incident!)} testID="now-incident-card" /> : null}
        </>} /> : null}
        {h.hero && h.book_now ? <BookNowPopup number={h.hero.number} path={h.book_now} car={h.hero.car} /> : null}
        <OwedList rows={h.owed ?? []} go={go} />
        {h.track ? <Tracker t={h.track} /> : null}
        {h.checkin && h.hero ? <CheckinLine line={h.checkin} number={h.hero.number} /> : null}
        {h.sign_pay.map((s) => (
          <Appear key={s.number}><Card testID={`sign-pay-${s.number}`}>
            <Row style={{ gap: 12 }}><IconTile icon="wallet" />
              <View style={{ flex: 1, minWidth: 0 }}><Text style={type.h3}>{s.title}<Text style={[type.small, { color: color.muted }]}> · {s.label}</Text></Text><Small>{s.left}</Small></View>
              <Button label={s.cta} variant="outline" size="sm" flat style={{ marginBottom: 0 }} onPress={() => go(s.href)} /></Row>
          </Card></Appear>
        ))}
        {h.hero ? <HeroCard h={h.hero} bare={!!h.next} brief onPress={() => router.push(`/trip/${h.hero!.number}` as never)} /> : null}
        {h.others.length ? <><SectionHead title={h.others_title} count={h.others.length} />{(every ? h.others : h.others.slice(0, 5)).map((t) => <TripCard key={t.number} t={t} />)}
          {h.others.length > 5 ? <Button label={every ? 'Show fewer' : `Show all ${h.others.length}`} variant="text" onPress={() => setEvery(!every)} testID="trips-all" /> : null}</> : null}
        {/* REQ-1323: the way to a new trip stands after the trips there are, a row with its icon, not a button over them */}
        <ItemRow testID="book-a-car" lead={<IconTile icon="plus" />} title="Book a car" onPress={() => router.push('/cars' as never)} />
        {h.past.length ? (h.past_folded ? (<>
          <Button label={`Past trips (${h.past.length})`} variant="outline" onPress={() => setPastOpen(!pastOpen)} testID="past-trips" style={{ marginTop: space.lg }} />
          {pastOpen ? <Appear>{pastList}</Appear> : null}
        </>) : <><SectionHead title="Past trips" />{pastList}</>) : null}
      </>)}

      {h.loyalty ? <LoyaltyCard l={h.loyalty} onRewards={() => router.push('/account/rewards' as never)} /> : null}
      <Discounts list={h.discounts as SavedDiscount[]} compact onAll={() => router.push('/account/rewards' as never)} />
      {h.driver_trips.length ? (
        <View testID="driver-trips">
          <SectionHead title="Trips where you are a driver" />
          {h.driver_trips.map((d) => (
            <ItemRow key={d.number} lead={<IconTile icon="user" />} title={d.car} sub={`${d.dates}. ${d.note}`}
              foot={<Text accessibilityRole="link" style={[type.label, { color: color.red, fontSize: textSize.sm, minHeight: 24 }]} onPress={() => go(`/account/incident?b=${encodeURIComponent(d.number)}`)} testID={`driver-incident-${d.number}`}>Incident card</Text>} />
          ))}
        </View>
      ) : null}
    </PullActions>
  );

  function TripCard({ t }: { t: TripRow }) {
    return <ItemRow testID="trip-row" lead={<Thumb t={t} />} title={t.car} sub={t.meta} badge={<><StatusBadge s={t.status} /><Small>{t.number}</Small></>} label={`${t.car}, ${t.status.label}`} onPress={() => router.push(`/trip/${t.number}` as never)} />;
  }
  function PastCard({ t }: { t: TripRow }) {
    return (
      <ItemRow testID="past-trip" lead={<Thumb t={t} />} title={t.car} sub={t.meta} badge={<><StatusBadge s={t.status} /><Small>{t.number}</Small></>} label={`${t.number}, ${t.car}`} onPress={() => router.push(`/trip/${t.number}` as never)}
        foot={<Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { fontVariant: ['tabular-nums'] }]}>{t.total}</Text>
          <Button label="Book again" variant="outline" size="sm" flat style={{ marginBottom: 0 }} onPress={() => go(t.slug ? `/cars/${t.slug}` : '/cars')} testID="book-again" /></Row>} />
    );
  }
}

function Thumb({ t }: { t: TripRow }) {
  return <CarPhoto uri={t.photo?.url} alt={t.photo?.alt ?? t.car} icon={28} style={{ width: 104, height: 70, borderRadius: 12 }} />;
}
