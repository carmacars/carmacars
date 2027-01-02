import { useBarAct } from '@/ui/head';
import { useCarList } from '@/ui/book/lists';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, LayoutAnimation, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { Columns, useWindow } from '@/ui/layout';
import { Modal } from '@/ui/modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PageScroll } from '@/ui/system-bar';
import { PullActions } from '@/ui/screen/pull-actions';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { money, torontoDay } from '@/logic/format';
import { BOOKING as W, photoLocked, type BookHow, type BookResponses } from '@/logic/book/web';
import { COLOR } from '@/shared';
import { color, font, radius, space, textSize, type } from '@/theme';
import { Badge, Busy, Button, Chip, Failed, Glow, Notice, Wrap } from '@/ui/kit';
import { CarCard } from '@/ui/book/CarCard';
import { rememberCar } from '@/ui/book/lists';
import { img } from '@/ui/book/img';
import { PageBlocks } from '@/ui/page';
import { onLoopDrag } from '@/ui/loopPaging';
import { usePhoneGate } from '@/ui/book/Gate';
import { AddonList, BookChoice, Calendar, Chevron, Choice, Estimate, Item, RequestNotice, Sheet, TimeSelect, Tween, type AddonPick } from '@/ui/book/parts';
import { Icon } from '@/ui/icons';
import { FactRows, IconFacts } from '@/ui/book/facts';
import { FoldCard, IconTile } from '@/ui/look';
import { PhotoMark } from '@/ui/PhotoMark';

// /cars/[slug] in the app: the website's car page, section by section, in its words (the server sends them, filled).
// Every price is the server's: the rates and fees from book.car, the estimate from book.quote (public.quote_booking).
type Page = BookResponses['book.car'];
type Quote = BookResponses['book.quote'];
type Age = '26_plus' | '21_to_25' | '18_to_20';
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Share and Save, in the bar over the photo. */
function CarBar({ slug, onShare }: { slug: string; onShare: () => void }) {
  const saved = useCarList('saved'); const on = saved.list.includes(slug);
  useBarAct('share', { label: 'Share', onPress: onShare });
  useBarAct('save', { label: on ? 'Saved, take it out' : 'Save', sf: on ? 'heart.fill' : 'heart', icon: on ? 'heartOn' : 'heart', on, onPress: () => void saved.flip(slug) });
  return null;
}

export default function CarScreen() {
  const p = useLocalSearchParams<{ slug: string; from?: string; to?: string; tf?: string; tt?: string; deliver?: string; collect?: string }>();
  const { api, config, session, open } = useApp();
  const router = useRouter();
  const today = torontoDay();
  const page = useLoad<Page>(`book.car:${p.slug}`, () => api.call('book.car', { params: { slug: p.slug } }));
  const account = useLoad<{ canBookNow: boolean; cardsOn: boolean }>(session ? 'request.account' : null, () => api.call('request.account') as never);
  const [from, setFrom] = useState(DAY.test(p.from ?? '') && p.from! >= today ? p.from! : '');
  const [to, setTo] = useState(DAY.test(p.to ?? '') && from ? p.to! : '');
  const [tf, setTf] = useState(TIME.test(p.tf ?? '') ? p.tf! : '10:00');
  const [tt, setTt] = useState(TIME.test(p.tt ?? '') ? p.tt! : '10:00');
  const [deliver, setDeliver] = useState(!!p.deliver);
  const [collect, setCollect] = useState(!!p.collect);
  const [age, setAge] = useState<Age>('26_plus');
  const [ageOpen, setAgeOpen] = useState(false);
  const [addons, setAddons] = useState<AddonPick[]>([]);
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [how, setHow] = useState<BookHow>('request');
  const [at, setAt] = useState(0);
  const [full, setFull] = useState<number | null>(null);
  const [faqOpen, setFaqOpen] = useState<number | null>(null);
  // the sticky Request to book bar (CarBooking.tsx BookBar): on once the car's header has scrolled away, off while the
  // estimate's own button is on screen
  const [barOn, setBarOn] = useState(false);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y; const h = e.nativeEvent.layoutMeasurement.height; const t = tops.current;
    const ctaIn = t.cta !== undefined && t.cta > y && t.cta < y + h;
    const on = y > (t.top ?? Infinity) && !ctaIn;
    if (on !== barOn) { LayoutAnimation.easeInEaseOut(); setBarOn(on); }
  };
  const scroll = useRef<ScrollViewInstance>(null);
  const tops = useRef<Record<string, number>>({});
  const gallery = useRef<FlatList>(null);
  const fullList = useRef<FlatList>(null);
  const { width, height, fontScale } = useWindow();
  const [darkH, setDarkH] = useState(1);
  // the bar lies over the photo until the photo has gone up under it
  // on a phone turned on its side the whole photo fits the screen's height, and the words keep clear of its rounded ends
  const low = height < 500;
  // the photo starts under the phone's clock: behind it the top of the picture (the sign on the wall, a tall roof) was lost (REQ-1425)
  const clock = useSafeAreaInsets().top;
  const topH = Math.round(low ? Math.min(width / 1.5, height * 0.86) : width / 1.5);
  const big = fontScale > 1.2;
  // the page runs to the phone's bottom edge; the book bar and the last words keep clear of the home indicator
  const { bottom: foot, left, right } = useSafeAreaInsets();
  const side = space.lg + Math.max(left, right);

  const gate = usePhoneGate(page.data?.gate);
  useEffect(() => { if (p.slug) void rememberCar(p.slug); }, [p.slug]);
  // a slug that is not a car (a make page, a car no longer listed): the website's page for that path
  useEffect(() => { if (page.code === 'not_found') router.replace(`/p/cars/${p.slug}` as never); }, [page.code, p.slug, router]);

  const ready = !!(from && to);
  const options = useMemo(() => ({
    pickup_method: deliver ? 'delivered' : 'collected', return_method: collect ? 'picked_up' : 'returned',
    ...(deliver ? { pickup_location: { kind: 'delivery' } } : {}), ...(collect ? { return_location: { kind: 'delivery' } } : {}),
    drivers: [{ role: 'renter', age_band: age }], addons: addons.filter((c) => c.quantity > 0).map((c) => ({ code: c.code, quantity: c.quantity, ...(c.hours ? { hours: c.hours } : {}) }))
  }), [deliver, collect, age, addons]);
  const qKey = ready ? `book.quote:${p.slug}:${from}:${to}:${tf}:${tt}:${JSON.stringify(options)}` : null;
  const quote = useLoad<Quote>(qKey, () => api.call('book.quote', { body: { car: p.slug, from, to, tf, tt, options } }));
  const hasAddons = !!page.data?.addons;
  const addonList = useLoad<BookResponses['book.addons']>(hasAddons ? `book.addons:${p.slug}:${ready ? `${from}:${to}:${tf}:${tt}` : ''}` : null,
    () => api.call('book.addons', { body: ready ? { car: p.slug, from, to, tf, tt } : { car: p.slug, from: undefined, to: undefined, tf: undefined, tt: undefined } }));

  if (page.loading && !page.data) return <Busy label="Loading the car" shape="cards" rows={1} />;
  if (!page.data) return page.code === 'not_found' ? <Busy /> : <Failed message={page.error ?? 'This car could not be loaded.'} onRetry={page.reload} />;
  const d = page.data;
  const c = d.car;
  const w = d.words;
  const q = ready ? quote.data : null;
  const carOk = !c.is_sample && c.instant_book !== false && !(ready && (!!q?.problem || q?.quote?.available === false));
  const canBookNow = account.data?.canBookNow ?? false;
  const cardsOn = account.data?.cardsOn ?? true;
  const instant = how === 'instant' && canBookNow && carOk;
  const photos = d.photos;

  // sections sit in the padded body; Similar cars is outside it
  const go = (id: string) => scroll.current?.scrollTo({ y: Math.max(0, (tops.current[id] ?? 0) + (id === 'similar' ? 0 : tops.current.body ?? 0) - space.md), animated: true });
  const mark = (id: string) => (e: { nativeEvent: { layout: { y: number } } }) => { tops.current[id] = e.nativeEvent.layout.y; };
  const share = () => { const url = `${config?.site_url ?? 'https://carmacars.ca'}${c.canonical_path}`; void Share.share({ title: w.name, message: url, url }); };
  const book = () => {
    const params: Record<string, string> = { slug: c.slug };
    if (ready) Object.assign(params, { from, to, tf, tt });
    if (instant) params.how = 'instant';
    if (deliver) params.deliver = '1'; if (collect) params.collect = '1'; if (age !== '26_plus') params.age = age;
    const chosen = addons.filter((x) => x.quantity > 0);
    if (chosen.length) params.addons = chosen.map((x) => [x.code, x.quantity, x.hours ?? ''].join(':').replace(/:$/, '')).join(',');
    router.push({ pathname: '/book/[slug]', params } as never);
  };
  // the gallery's phone number box (Gallery.tsx): the studio renders and the first free photos are open, the rest ask
  const rendered = photos.filter((x) => x.generated).length;
  const ungated = rendered < photos.length ? rendered : 0;
  const free = Math.max(1, d.gate?.free_photos ?? 4) + ungated;
  const locked = (i: number) => !gate.passed && i >= ungated && photoLocked(i - ungated, photos.length - ungated, d.gate as never);
  const show = (i: number) => {
    const to = (n: number) => { gallery.current?.scrollToIndex({ index: n }); setAt(n); };
    if (locked(i)) gate.ask('gallery', () => to(i), () => to(Math.min(free, photos.length) - 1)); else to(i);
  };
  const onSwipe = (e: NativeSyntheticEvent<NativeScrollEvent>) => { const i = Math.round(e.nativeEvent.contentOffset.x / width); if (locked(i)) show(i); else setAt(i); };
  const ages: Array<[Age, string]> = [['26_plus', W.ageOlder(d.tokens.fullAge)], ['21_to_25', d.tokens.youngB], ...(c.allows_18_to_20 ? [['18_to_20', d.tokens.youngA] as [Age, string]] : [])];
  const barNote = ready && q?.quote && q.dates.days !== null
    ? `${q.dates.days} ${q.dates.days === 1 ? 'day' : 'days'}, ${q.dates.from.split(', ')[1]} to ${q.dates.to.split(', ')[1]}, with HST` : W.barPick;

  return (
    <View style={{ flex: 1, backgroundColor: c.taking_requests && !barOn ? color.black : color.white }} testID="car">
      <Stack.Screen options={{ title: w.name }} />
      <CarBar slug={c.slug} onShare={share} />
      <PullActions onRefresh={page.reload} refreshing={page.refreshing} testID="car-pull" flush padded={false} dark={darkH} photo={topH + clock} list={(pl) => (
      <PageScroll><ScrollView ref={scroll} {...pl} contentContainerStyle={{ paddingBottom: space.xxl + foot }} keyboardShouldPersistTaps="handled" onScroll={(e) => { pl.onScroll(e); onScroll(e); }} scrollEventThrottle={64}>
        {/* the gallery: swipe, a counter, thumbnails, a tap opens it full screen */}
        <View style={s.dark} onLayout={(e) => { tops.current.top = e.nativeEvent.layout.height; setDarkH(e.nativeEvent.layout.height); }}>
          <View style={{ height: clock }} />
          {photos.length ? (
            <View>
              <FlatList ref={gallery} data={photos} horizontal pagingEnabled showsHorizontalScrollIndicator={false} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} keyExtractor={(ph, i) => `${i}-${ph.url}`} onMomentumScrollEnd={onSwipe} onScrollEndDrag={onLoopDrag(photos.length, show)}
                accessibilityLabel={`${w.name} photos`}
                renderItem={({ item, index }) => (
                  <Pressable onPress={() => setFull(index)} accessibilityRole="imagebutton" accessibilityLabel={`${index + 1} of ${photos.length}. ${item.alt}`}>
                    <Image source={{ uri: img(item.url) }} style={{ width, height: topH, backgroundColor: color.ink }} contentFit={low ? 'contain' : 'cover'} transition={150} />
                  </Pressable>)} />
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: Math.round(topH * 0.42) }}><Glow id="car-shade" tone="shade" /></View>
              <PhotoMark size={28} />
            </View>
          ) : <View style={{ width, height: topH, backgroundColor: color.ink }} />}
          {photos.length ? (
            <View style={[s.galUi, { paddingHorizontal: side }]}>
              <Text style={s.countT} accessibilityLiveRegion="polite"><Text style={{ fontFamily: font.semi, color: color.white, fontVariant: ['tabular-nums'] }}>{at + 1} / {photos.length}</Text>   {photos[at]?.label}{photos[at]?.generated ? ' (rendered)' : photos[at]?.real && rendered > 0 ? ' (real photo)' : ''}</Text>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Pressable hitSlop={4} accessibilityRole="button" accessibilityLabel="Previous photo" onPress={() => show((at - 1 + photos.length) % photos.length)} style={s.galBtn}><Icon name="prev" size={18} tint={color.white} /></Pressable>
                <Pressable hitSlop={4} accessibilityRole="button" accessibilityLabel="Next photo" onPress={() => show((at + 1) % photos.length)} style={s.galBtn}><Icon name="next" size={18} tint={color.white} /></Pressable>
              </View>
            </View>) : null}

          <View style={{ paddingHorizontal: side, paddingBottom: space.xl }}>
            <Text accessibilityRole="header" style={[type.d1, s.name]}><Text style={s.make}>{w.heading.make}{'\n'}</Text>{w.heading.rest}</Text>
            <Text style={[type.body, { color: color.onDarkSoft, marginTop: 6 }]}>{w.lead}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 6, marginTop: 14 }}>
              <Text style={s.per}>From</Text><Text style={s.price} testID="car-from-price">{w.from}</Text><Text style={s.per}>a day</Text>
            </View>
            {w.guideline ? <Text style={[type.small, { color: color.onDarkSoft }]}>{w.guideline}</Text> : null}
            {w.perks.length || w.example ? <Wrap style={{ marginTop: 10 }}>{w.example ? <Badge label={'Example car'} tone="muted" /> : null}{w.perks.map((x) => <Badge key={x} label={x} tone="ok" />)}</Wrap> : null}
            <View style={{ marginTop: 16 }}><IconFacts dark facts={w.keySpecs.map(([label, value]) => ({ label, value }))} /></View>
            {c.taking_requests ? (
              <View style={{ gap: space.sm, marginTop: 18 }}>
                <Button label={w.cta.check} onPress={() => go('dates')} style={{ marginBottom: 0 }} testID="car-check" />
                {!c.is_sample ? <Pressable accessibilityRole="button" accessibilityLabel={w.cta.direct} onPress={book} testID="car-request-direct" style={({ pressed }) => [s.second, pressed && { backgroundColor: color.night }]}><Text style={[type.button, { color: color.white }]}>{w.cta.direct}</Text></Pressable> : null}
              </View>
            ) : <View style={{ marginTop: 18 }}><Notice><Text style={type.body}>{w.cta.bookedUp} <Text style={s.link} onPress={() => go('similar')}>{w.cta.similarReady}</Text>.</Text></Notice></View>}
          </View>
        </View>

        {/* on this page */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xl, paddingHorizontal: side }} style={{ borderBottomWidth: 1, borderBottomColor: color.line, flexGrow: 0 }} accessibilityLabel="On this page">
          {w.nav.map(([id, l]) => <Pressable key={id} accessibilityRole="link" onPress={() => go(id === 'h-sim' ? 'similar' : id)} style={s.navItem}><Text style={s.navT}>{l}</Text></Pressable>)}
        </ScrollView>

        <View style={{ paddingHorizontal: side }} onLayout={(e) => { tops.current.body = e.nativeEvent.layout.y; }}>
          <View style={{ paddingTop: space.lg, gap: 14 }}>
            {w.description.map((x, i) => <Text key={i} style={[type.body, { fontSize: textSize.lead, lineHeight: 25, color: color.ink }]}>{x}</Text>)}
            {w.trust.length ? <View style={s.tile}>{w.trust.map((x) => <View key={x} style={s.tickRow}><Icon name="tick" size={18} tint={color.okStrong} stroke={2.4} /><Text style={s.tickT}>{x}</Text></View>)}</View> : null}
            {w.popular ? <Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>{w.popular.lead}</Text> {w.popular.body} <Text style={s.link} onPress={() => go('similar')}>{w.popular.link}</Text> {w.popular.after}</Text> : null}
          </View>
          <Section id="rates" title="Rates" mark={mark}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {w.rates.rows.map(([k, v, n]) => <View key={k} accessible accessibilityLabel={`${k}: ${v}. ${n ?? ''}`} style={[s.tile, s.rate, big && { width: '100%' }]}><Text style={s.rateK}>{k}</Text><Text style={s.rateV}>{v}</Text>{n ? <Text style={s.rateN}>{n}</Text> : null}</View>)}
            </View>
            {/* the tiles say the price; tax stays in sight, the small print opens on a tap */}
            {w.clarity.length ? <Text style={[type.body, { color: color.ink, marginVertical: 14 }]}>{w.clarity[w.clarity.length - 1]}</Text> : null}
            <FoldCard icon="info" title="How the rate works" sub={w.code || null} style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: color.hair }}>
              <View style={{ gap: 6 }}>{w.clarity.slice(0, -1).map((x) => <Item key={x} style={type.body}>{x}</Item>)}<Text style={type.small}>{w.rates.note}</Text><Text style={type.small}>{w.note}</Text></View>
            </FoldCard>
            {w.rates.guideline ? <Text style={[type.small, { color: color.ink }]}>{w.rates.guideline}</Text> : null}
          </Section>

          {c.taking_requests ? (
            <Section id="dates" title={W.title} mark={mark}>
              {d.maxDays && Object.keys(d.days).length === 0 && !page.data ? <Notice tone="warn" title={W.noLive}>{W.noLiveBody}</Notice> : null}
              <Text style={[type.small, { marginBottom: space.sm }]} testID="full-availability">{gate.gated('dates')
                ? <Text style={s.link} accessibilityRole="button" onPress={() => gate.ask('dates', () => undefined)} testID="see-full-availability">{W.seeFull}</Text> : W.crossed}</Text>
              <Calendar min={today} days={gate.gated('dates') ? {} : d.days} maxDays={d.maxDays} from={from} to={to} onChange={(v) => { setFrom(v.from); setTo(v.to); }} />
              <View style={{ flexDirection: 'row', gap: space.sm }}><TimeSelect label={W.pickupTime} value={tf} onChange={setTf} /><TimeSelect label={W.returnTime} value={tt} onChange={setTt} /></View>
              {c.delivery_fee_cents > 0 ? <Toggle label={W.deliver} note={W.plusDistance(money(c.delivery_fee_cents))} on={deliver} onChange={setDeliver} /> : null}
              {c.pickup_fee_cents > 0 ? <Toggle label={W.collect} note={W.plusDistance(money(c.pickup_fee_cents))} on={collect} onChange={setCollect} /> : null}
              <Text style={[type.label, { marginTop: space.sm, marginBottom: space.xs }]}>{W.age}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`${W.age}: ${ages.find(([v]) => v === age)?.[1] ?? ''}`} onPress={() => setAgeOpen(true)} style={s.select}><Text style={[type.body, { color: color.black }]}>{ages.find(([v]) => v === age)?.[1]}</Text><Chevron /></Pressable>
              <Sheet open={ageOpen} onClose={() => setAgeOpen(false)} title={W.age}>{ages.map(([v, l]) => <Choice key={v} label={l} on={v === age} onPress={() => { setAge(v); setAgeOpen(false); }} />)}</Sheet>
              {hasAddons && (addonList.data ?? []).length ? (
                <View style={{ marginTop: space.md }}>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: addonsOpen || addons.length > 0 }} onPress={() => { LayoutAnimation.easeInEaseOut(); setAddonsOpen(!addonsOpen); }} style={{ paddingVertical: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <View style={{ transform: [{ rotate: addonsOpen || addons.length ? '0deg' : '-90deg' }] }}><Chevron /></View>
                    <Text style={type.label}>{W.addons} <Text style={type.small}>{W.optional}</Text>{addons.length ? <Text style={type.small}>{W.chosen(addons.length)}</Text> : null}</Text>
                  </Pressable>
                  {addonsOpen || addons.length ? <AddonList options={addonList.data ?? []} value={addons} onChange={setAddons} /> : null}
                </View>) : null}
              <Text style={[type.small, { marginTop: space.md }]}>{W.notice(d.tokens.notice)}</Text>

              <Text style={[type.h3, { marginTop: space.lg, marginBottom: space.sm }]}>{W.estimate}</Text>
              {q?.match ? <Notice tone="ok" title={q.match.title}><Text style={type.body}>{q.match.body} <Text style={s.link} onPress={() => router.push({ pathname: '/book/[slug]', params: { slug: q.match!.slug, from, to, tf, tt } } as never)}>{q.match.name}</Text></Text></Notice> : null}
              <Estimate words={w.estimate.words as never} rates={[]} q={q} loading={quote.loading} dated={ready} />
              {!instant ? <View style={{ marginTop: space.md }}><RequestNotice /></View> : null}
              <BookChoice value={instant ? 'instant' : 'request'} onChange={setHow} canBookNow={canBookNow} cardsOn={cardsOn} carOk={carOk} onRewards={() => open('/account/rewards')} />
              <View onLayout={(e) => { tops.current.cta = (tops.current.body ?? 0) + (tops.current.dates ?? 0) + e.nativeEvent.layout.y; }}><Button label={instant ? W.instant : W.request} onPress={book} testID="car-book-go" /></View>
              {/* REQ-1000: a request is explained once, by the notice above */}
              {instant ? <Text style={[type.small, { marginTop: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{W.instantAssure(cardsOn)[0]}</Text>{W.instantAssure(cardsOn)[1]}</Text> : null}
            </Section>
          ) : null}

          <Section id="specs" title="Specs" mark={mark}>
            <IconFacts facts={[...w.specs.vehicle, ...w.specs.driving].map(([label, value]) => ({ label, value }))} />
            {w.specs.features.length ? <><Text style={[type.h3, { marginTop: space.md, marginBottom: space.xs }]}>{w.specs.featuresTitle}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{w.specs.features.map((x) => <View key={x} style={s.has}><Icon name="tick" size={14} tint={color.okStrong} stroke={2.4} /><Text style={[type.label, { color: color.ink }]}>{x}</Text></View>)}</View></> : null}
            <Text style={[type.small, { marginTop: space.sm }]}>{w.specs.photosNote}</Text>
          </Section>

          <Section id="included" title={w.included.title} mark={mark}>
            {([['speed', w.included.km], ['shield', w.included.deposit]] as const).map(([icon, x]) => (
              <View key={x.h} style={[s.tile, { marginBottom: 10, gap: 8 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><IconTile icon={icon} size={44} /><View style={{ flex: 1, minWidth: 0 }}><Text style={s.rateV}>{x.n}</Text><Text style={s.rateK}>{x.h}</Text></View></View>
                <Text style={type.small}>{x.body}</Text>
              </View>))}
          </Section>

          <Section id="need" title="What you need" mark={mark}>
            <FactRows rows={w.need} />
            <Text style={[s.link, { marginTop: space.sm }]} accessibilityRole="link" onPress={() => open('/requirements')}>{w.needLink}</Text>
          </Section>

          <Section id="coverage" title="Coverage" mark={mark}>
            {w.coverage.included ? <Text style={type.body}>{w.coverage.included}</Text> : (<>
              <Text style={type.body}>{w.coverage.intro}</Text>
              <View style={{ gap: 10, marginTop: 12 }}>{w.coverage.options.map((o) => <View key={o.title} style={[s.tile, { gap: 4 }]}><Text style={[type.label, { color: color.red }]}>{o.n}</Text><Text style={type.h3}>{o.title}</Text><Text style={type.small}>{o.body}</Text></View>)}</View>
            </>)}
            <Text style={[type.small, { color: color.ink, marginTop: space.sm }]}>{w.coverage.damage} <Text style={s.link} onPress={() => open('/requirements#coverage')}>{w.coverage.more}</Text>.</Text>
          </Section>

          <Section id="delivery" title={w.delivery.title} mark={mark}>
            <FactRows rows={w.delivery.rows} />
            <Text style={[type.small, { marginTop: space.sm }]}>{w.delivery.note} <Text style={s.link} onPress={() => open('/delivery')}>{w.delivery.more}</Text>.</Text>
          </Section>

          <Section id="cancel" title={w.cancelling.title} mark={mark}>
            <FactRows rows={w.cancelling.rows} flip />
            <Text style={[type.small, { marginTop: space.sm }]}>{w.cancelling.note} <Text style={s.link} onPress={() => open('/cancellation-policy')}>{w.cancelling.more}</Text>.</Text>
          </Section>

          {w.reviews ? (
            <Section id="reviews" title={w.reviews.title} mark={mark}>
              <Text style={[type.small, { marginBottom: space.sm }]}>{w.reviews.line}</Text>
              {w.reviews.items.map((r, i) => (
                <View key={i} style={s.review}>
                  <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]} accessibilityLabel={r.score}><Text style={{ color: color.red }}>{'★'.repeat(Math.round(r.rating))}</Text> {r.score}</Text>
                  {r.body ? <Text style={type.body}>{r.body}</Text> : null}
                  <Text style={type.small}>{r.by} <Text style={s.source}> {r.source} </Text></Text>
                  {r.rewarded ? <Text style={type.small}>{r.rewarded}</Text> : null}
                  {r.reply ? <Text style={type.small}>{r.reply}</Text> : null}
                </View>))}
            </Section>) : null}

          {d.depth.length ? <View style={{ marginHorizontal: -space.lg, marginTop: space.xl }}><PageBlocks doc={{ page: c.canonical_path, title: w.name, h1: w.name, blocks: d.depth }} /></View> : null}
          <Section id="questions" title={w.questions.title} mark={mark}>
            {w.questions.items.map((x, i) => (
              <View key={x.question} style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line }}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: faqOpen === i }} onPress={() => { LayoutAnimation.easeInEaseOut(); setFaqOpen(faqOpen === i ? null : i); }} style={s.faqQ}>
                  <Text style={[type.body, { flex: 1, color: color.ink, fontFamily: font.semi }]}>{x.question}</Text><Text style={type.h3}>{faqOpen === i ? '−' : '+'}</Text>
                </Pressable>
                {faqOpen === i ? <Text style={[type.body, { paddingBottom: space.md }]}>{x.answer}</Text> : null}
              </View>))}
          </Section>
        </View>

        <View style={[s.grey, { paddingHorizontal: side }]} onLayout={mark('similar')}>
          {w.places.length ? <><Text style={[type.small, { marginBottom: space.xs }]}>Delivered to</Text><Wrap style={{ marginBottom: space.md }}>{w.places.map((x) => <Chip key={x.path} label={x.label} on={false} onPress={() => open(x.path)} />)}</Wrap></> : null}
          {w.landing.length ? <Wrap style={{ marginBottom: space.md }}>{w.landing.map((x) => <Chip key={x.path} label={x.label} on={false} onPress={() => open(x.path)} />)}</Wrap> : null}
          <Text accessibilityRole="header" style={type.h2}>{w.similar.title}</Text>
          <Wrap style={{ marginVertical: space.sm }}>
            <Text style={s.link} accessibilityRole="link" onPress={() => open(w.similar.morePath)}>{w.similar.more}</Text>
            <Text style={s.link} accessibilityRole="link" onPress={() => router.push('/cars' as never)}>{w.similar.all}</Text>
          </Wrap>
          <Columns gap={0}>{d.similar.map((x, i) => <CarCard key={x.slug} c={x} index={i} onOpen={() => router.push({ pathname: '/car/[slug]', params: { slug: x.slug, ...(ready ? { from, to, tf, tt } : {}) } } as never)} />)}</Columns>
        </View>
        {d.promo.length ? <View style={{ paddingHorizontal: side - space.lg }}><PageBlocks doc={{ page: c.canonical_path, title: w.name, h1: w.name, blocks: d.promo }} /></View> : null}
      </ScrollView></PageScroll>)}>{null}</PullActions>

      {gate.sheet}
      {c.taking_requests && barOn ? (
        <View style={[s.bar, { paddingBottom: Math.max(foot, space.md), paddingHorizontal: side - space.lg + space.md }]} accessibilityRole="toolbar" accessibilityLabel={W.request}>
          <View style={{ flex: 1 }}>
            {ready && q?.quote ? <Tween text={q.total} cents={q.quote.total_cents} /> : <Text style={[type.h3, { fontVariant: ['tabular-nums'] }]}>{W.barFrom(money(c.daily_rate_cents))}</Text>}
            <Text style={type.small} numberOfLines={1}>{barNote}</Text>
            <Text style={[s.link, type.small]} onPress={() => go('dates')}>{W.changeDates}</Text>
          </View>
          <Button label={instant ? W.instant : W.request} onPress={book} testID="book" />
        </View>) : null}

      <Modal visible={full !== null} animationType="fade" onRequestClose={() => setFull(null)}>
        <View style={{ flex: 1, backgroundColor: color.black, justifyContent: 'center' }}>
          <FlatList ref={fullList} data={photos} horizontal pagingEnabled onScrollEndDrag={onLoopDrag(photos.length, (i) => fullList.current?.scrollToIndex({ index: i }))} initialScrollIndex={full ?? 0} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} keyExtractor={(ph, i) => `f${i}-${ph.url}`}
            showsHorizontalScrollIndicator={false} renderItem={({ item, index }) => <Image source={{ uri: img(item.url) }} style={{ width, height: '100%' }} contentFit="contain" accessibilityLabel={`${index + 1} of ${photos.length}. ${item.alt}`} />} />
          <Pressable onPress={() => setFull(null)} accessibilityRole="button" accessibilityLabel="Close photos" hitSlop={12} style={s.close}><Icon name="close" tint={color.white} size={26} /></Pressable>
        </View>
      </Modal>
    </View>
  );
}

function Section({ id, title, mark, children }: { id: string; title: string; mark: (id: string) => (e: { nativeEvent: { layout: { y: number } } }) => void; children: React.ReactNode }) {
  return (
    <View onLayout={mark(id)} style={{ paddingTop: space.xl }}>
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.md }]}>{title}</Text>
      {children}
    </View>
  );
}
function Toggle({ label, note, on, onChange }: { label: string; note: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
      <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink }]}>{label} <Text style={type.small}>{note}</Text></Text></View>
      <Switch style={{ alignSelf: 'center' }} value={on} onValueChange={onChange} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} accessibilityLabel={`${label} ${note}`} />
    </View>
  );
}

const GREY500 = COLOR['grey-500'];
const s = StyleSheet.create({
  dark: { backgroundColor: color.black },
  link: { color: color.red, fontFamily: font.semi },
  select: { minHeight: 50, borderRadius: radius.sm, borderWidth: 1.5, borderColor: GREY500, backgroundColor: color.white, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  review: { paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, gap: 2 },
  source: { ...type.small, color: color.ink, borderWidth: 1, borderColor: color.line },
  faqQ: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 48 },
  grey: { backgroundColor: color.field, padding: space.lg, marginTop: space.xl },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, backgroundColor: color.white },
  galUi: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.lg, paddingVertical: space.md, paddingHorizontal: space.lg },
  countT: { ...type.small, color: COLOR['grey-400'], flexShrink: 1 },
  galBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.nightTop, alignItems: 'center', justifyContent: 'center' },
  name: { color: color.white, fontSize: textSize.hero, lineHeight: 44, letterSpacing: -1.2 },
  per: { fontFamily: font.text, fontSize: textSize.body, color: color.onDarkSoft }, price: { fontFamily: font.displayHeavy, fontSize: textSize.big, lineHeight: 38, letterSpacing: -0.8, color: color.white, fontVariant: ['tabular-nums'] },
  second: { minHeight: 48, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.nightMid, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  tile: { borderRadius: 16, backgroundColor: color.wash, padding: 14 },
  tickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 }, tickT: { flex: 1, fontFamily: font.medium, fontSize: textSize.sub, lineHeight: 20, color: color.ink },
  rate: { flexGrow: 1, width: '46%', gap: 1 }, rateK: { fontFamily: font.semi, fontSize: textSize.sm, lineHeight: 19, color: color.ink }, rateV: { fontFamily: font.displayHeavy, fontSize: textSize.figure, lineHeight: 30, letterSpacing: -0.5, color: color.ink, fontVariant: ['tabular-nums'] }, rateN: { fontFamily: font.text, fontSize: textSize.xs, lineHeight: 17, color: color.groupedText },
  has: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill, backgroundColor: color.wash, paddingHorizontal: 12, paddingVertical: 8 },
  make: { fontFamily: font.semi, fontSize: textSize.lead, lineHeight: 24, letterSpacing: -0.3, color: COLOR['grey-400'] },
  navItem: { paddingVertical: space.lg },
  navT: { ...type.small, color: color.ink, fontFamily: font.medium },
  close: { position: 'absolute', top: space.xxl, right: space.lg, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }
});
