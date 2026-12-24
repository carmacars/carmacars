import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { keepAhead, useAct, useApp, useLoad } from '@/app-state';
import type { HomeView, TripRow } from '@/logic/renter/shared';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Busy, Button, Card, Empty, Failed, H1, H2, Notice, P, Row, Screen, Small } from '@/ui/kit';
import { CheckinLine, HeroCard, NextPanel, StatusBadge, Tracker, useGo } from '@/ui/renter/parts';
import { LoyaltyCard } from '@/ui/renter/loyalty';
import { RenterTop } from '@/ui/account/top';
import { PullActions } from '@/ui/screen/pull-actions';
import { PULL_LISTS } from '../../../../web/src/features/pull-refresh/lists.ts';
import { Discounts } from '../account/rewards';
import type { SavedDiscount } from '@/logic/account/shared';

// Your trips (the site's /account and /account/bookings): the notice of earlier requests found by the email, Do this
// next for the nearest trip with its steps, the check-in visit, every other trip still to sign or pay, the nearest trip's
// hero, the other trips, the past trips (folded when there are others) and the trips where you are a driver.
export default function Trips() {
  const { api, session } = useApp();
  const router = useRouter();
  const go = useGo();
  const home = useLoad<HomeView>(session ? 'renter.home' : null, () => api.call('renter.home'));
  const seen = useAct();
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
  if (!session) return <Screen><Empty title="Your trips live here" body="Sign in to see your bookings, sign your agreement, pay and check in." action={<Button label="Sign in" onPress={() => router.push('/sign-in')} />} /></Screen>;
  if (home.loading) return <Busy label="Loading your trips" shape="cards" />;
  if (!home.data) return <Failed message={home.error ?? 'Your trips could not be loaded.'} onRetry={home.reload} />;
  const h = home.data;
  const l = h.linked;
  const n = l?.bookings.length ?? 0;
  const pastList = <View style={{ gap: space.sm }}>{h.past.map((t) => <PastCard key={t.number} t={t} />)}</View>;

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
      {/* REQ-998: the title bar names the screen; the page keeps one small action */}
      {!h.empty ? <Row style={{ justifyContent: 'flex-end', marginBottom: space.sm }}>
        <Button label="Book a car" variant="outline" size="sm" flat onPress={() => router.push('/cars' as never)} testID="book-a-car" />
      </Row> : null}

      {h.empty ? (
        <Empty title="No trips yet" body="Pick a car and dates and send a request. Nothing is charged until you approve an offer." action={<Button label="Find a car" onPress={() => router.push('/cars' as never)} testID="trips-empty" />} />
      ) : (<>
        {h.next ? <NextPanel a={h.next} extra={<>
          {h.phone ? <Button label="Call us" variant="outline" onPress={() => go(`tel:${h.phone!.tel}`)} testID="now-call" /> : null}
          {h.incident ? <Button label="Incident card" variant="outline" onPress={() => go(h.incident!)} testID="now-incident-card" /> : null}
        </>} /> : null}
        {h.track ? <Tracker t={h.track} /> : null}
        {h.checkin && h.hero ? <CheckinLine line={h.checkin} number={h.hero.number} /> : null}
        {h.sign_pay.map((s) => (
          <Appear key={s.number}><Card testID={`sign-pay-${s.number}`}>
            <Text style={type.h3}>{s.title}<Text style={[type.small, { color: color.muted }]}> · {s.label}</Text></Text>
            <P style={{ marginTop: space.xs }}>{s.left}</P>
            <Button label={s.cta} variant="outline" onPress={() => go(s.href)} />
          </Card></Appear>
        ))}
        {h.hero ? <HeroCard h={h.hero} onPress={() => router.push(`/trip/${h.hero!.number}` as never)} /> : null}
        {h.others.length ? <><H2>{h.others_title}</H2><View style={{ gap: space.sm }}>{h.others.map((t) => <TripCard key={t.number} t={t} />)}</View></> : null}
        {h.past.length ? (h.past_folded ? (<>
          <Button label={`Past trips (${h.past.length})`} variant="outline" onPress={() => setPastOpen(!pastOpen)} testID="past-trips" style={{ marginTop: space.lg }} />
          {pastOpen ? <Appear>{pastList}</Appear> : null}
        </>) : <><H2>Past trips</H2>{pastList}</>) : null}
      </>)}

      {h.loyalty ? <LoyaltyCard l={h.loyalty} onRewards={() => router.push('/account/rewards' as never)} /> : null}
      <Discounts list={h.discounts as SavedDiscount[]} compact onAll={() => router.push('/account/rewards' as never)} />
      {h.driver_trips.length ? (
        <View testID="driver-trips">
          <H2>Trips where you are a driver</H2>
          {h.driver_trips.map((d) => (
            <Card key={d.number}>
              <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{d.car}</Text>
              <Small>{d.dates}</Small>
              <Small style={{ color: color.muted }}>{d.note}</Small>
              <Text style={[type.small, { color: color.red, textDecorationLine: 'underline', marginTop: space.xs }]} onPress={() => go(`/account/incident?b=${encodeURIComponent(d.number)}`)} testID={`driver-incident-${d.number}`}>Incident card</Text>
            </Card>
          ))}
        </View>
      ) : null}
    </PullActions>
  );

  function TripCard({ t }: { t: TripRow }) {
    return (
      <Card onPress={() => router.push(`/trip/${t.number}` as never)} label={`${t.car}, ${t.status.label}`} testID="trip-row" style={{ marginBottom: 0 }}>
        <Row style={{ alignItems: 'flex-start', gap: space.md }}>
          <Thumb t={t} size={104} />
          <View style={{ flex: 1, gap: 2 }}>
            <Row><StatusBadge s={t.status} /><Small>{t.number}</Small></Row>
            <Text style={type.h3}>{t.car}</Text>
            <Small>{t.meta}</Small>
          </View>
        </Row>
      </Card>
    );
  }
  function PastCard({ t }: { t: TripRow }) {
    return (
      <Card onPress={() => router.push(`/trip/${t.number}` as never)} label={`${t.number}, ${t.car}`} testID="past-trip" style={{ marginBottom: 0 }}>
        <Row style={{ alignItems: 'flex-start', gap: space.md }}>
          <Thumb t={t} size={72} />
          <View style={{ flex: 1, gap: 2 }}>
            <Row><StatusBadge s={t.status} /><Small>{t.number}</Small></Row>
            <Text style={type.h3}>{t.car}</Text>
            <Small>{t.meta}</Small>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{t.total}</Text>
              <Button label="Book again" variant="outline" onPress={() => go(t.slug ? `/cars/${t.slug}` : '/cars')} testID="book-again" />
            </Row>
          </View>
        </Row>
      </Card>
    );
  }
}

function Thumb({ t, size }: { t: TripRow; size: number }) {
  return t.photo ? <Image source={{ uri: t.photo.url }} style={{ width: size, height: size * 0.75, borderRadius: radius.md, backgroundColor: color.field }} contentFit="cover" transition={200} accessibilityLabel={t.photo.alt} />
    : <View style={{ width: size, height: size * 0.75, borderRadius: radius.md, backgroundColor: color.field }} />;
}
