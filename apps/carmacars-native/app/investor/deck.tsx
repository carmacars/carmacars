import { useRef, useState, type ReactNode } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useWindow } from '@/ui/layout';
import { Stack, useRouter } from 'expo-router';
import { ABOUT, BUSINESS_LINES, COMPETITORS, COVER, DECK_PAGE, DEMAND, DIFFERENCE, FOOTNOTES, PER_CAR, PITCH_MODEL, PLATFORM, PLATFORM_TODAY, RAISE, SLIDES, dollars, monthlyInterest, perCarRevenue,
  type DeckSearch, type DeckTraction, type PitchSlide } from '@/logic/investor';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, Chip, Row, Screen } from '@/ui/kit';
import { Gate, Panel, SearchTraction, Traction, useInvestor } from '@/ui/investor';
import { TextLink } from '@/ui/investor-sheets';
import { VideoView, useVideoPlayer } from 'expo-video';

// The investor deck (app/investor/deck/page.tsx): the closed notice while the Admin has not shown it, else the 2026 pitch
// deck (features/deck/PitchDeck.tsx) as a pager of slides, one swipe each, with the counter, Previous and Next and a jump
// to any slide; then Traction and Search traction. Every word and number comes from app-words (investor-pitch.ts).
// REQ-239: the narrated deck video above the slides (features/deck/DeckVideo.tsx), when it is uploaded.
interface Deck { shown: boolean; multiplier: number; search: DeckSearch | null; traction: DeckTraction | null; video?: { sd: string; poster: string } | null; today: string }
type Tone = PitchSlide['tone'];
const NOTICE = `${FOOTNOTES.internal} ${FOOTNOTES.offer}.`;

export default function InvestorDeck() {
  const router = useRouter();
  const l = useInvestor<Deck>('investor.deck', 'investor.deck');
  if (!l.data) return <><Stack.Screen options={{ title: DECK_PAGE.title }} /><Gate l={l} label="Loading the deck" failed="The deck could not be loaded." /></>;
  const d = l.data;
  return (
    <Screen grouped testID="investor-deck" onRefresh={l.reload} refreshing={l.refreshing}>
      <Stack.Screen options={{ title: DECK_PAGE.title }} />
      {!d.shown ? (
        <Panel testID="deck-closed">
          <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{DECK_PAGE.closedTitle}</Text>
          <Text style={type.body}>{DECK_PAGE.closedBody} <TextLink label={DECK_PAGE.closedLink} onPress={() => router.push('/investor' as never)} />.</Text>
        </Panel>
      ) : <>
        {d.video ? <DeckVideo uri={d.video.sd} /> : null}
        <Pitch multiplier={d.multiplier} />
        <Traction t={d.traction} today={d.today} />
        <SearchTraction s={d.search} />
      </>}
    </Screen>
  );
}

function DeckVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <View testID="deck-video" style={{ marginBottom: space.lg, gap: space.sm }}>
    <Text accessibilityRole="header" style={type.h3}>{DECK_PAGE.video}</Text>
    <VideoView player={player} nativeControls contentFit="contain" accessibilityLabel={DECK_PAGE.videoLabel} style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: color.black, borderRadius: radius.lg }} />
  </View>;
}

// ---------------------------------------------------------------- the pager (features/deck/DeckFrame.tsx)
function Pitch({ multiplier }: { multiplier: number }) {
  const { width } = useWindow();
  const w = width;
  const list = useRef<FlatList<number>>(null);
  const [cur, setCur] = useState(0);
  const slides = pitchSlides(multiplier);
  const go = (i: number) => {
    const n = Math.max(0, Math.min(slides.length - 1, i));
    setCur(n);
    list.current?.scrollToIndex({ index: n, animated: true });
  };
  return (
    <View testID="deck" style={{ marginBottom: space.lg }}>
      <Row style={{ justifyContent: 'space-between', marginBottom: space.sm }}>
        <Button variant="outline" label="Previous" hint={DECK_PAGE.previous} onPress={() => go(cur - 1)} disabled={cur === 0} testID="deck-prev" style={{ minWidth: 110 }} />
        <Text accessibilityLiveRegion="polite" style={[type.label, { fontVariant: ['tabular-nums'] }]} testID="deck-count">{DECK_PAGE.slideOf(cur + 1, slides.length)}</Text>
        <Button variant="outline" label="Next" hint={DECK_PAGE.next} onPress={() => go(cur + 1)} disabled={cur >= slides.length - 1} testID="deck-next" style={{ minWidth: 110 }} />
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingBottom: space.md }} accessibilityLabel="Go to slide">
        {SLIDES.map((x, i) => <Chip key={x.id} label={`${i + 1}. ${x.title}`} on={cur === i} onPress={() => go(i)} testID={`deck-jump-${i + 1}`} />)}
      </ScrollView>
      <FlatList ref={list} horizontal pagingEnabled showsHorizontalScrollIndicator={false} data={slides.map((_, i) => i)} keyExtractor={(i) => SLIDES[i]!.id}
        getItemLayout={(_, i) => ({ length: w, offset: w * i, index: i })} style={{ marginHorizontal: -space.lg }}
        onMomentumScrollEnd={(e) => setCur(Math.max(0, Math.min(slides.length - 1, Math.round(e.nativeEvent.contentOffset.x / w))))}
        renderItem={({ item: i }) => <View style={{ width: w, paddingHorizontal: space.lg }}><Slide s={SLIDES[i]!} n={i + 1}>{slides[i]}</Slide></View>} />
    </View>
  );
}

// ---------------------------------------------------------------- the slides (features/deck/PitchDeck.tsx)
const ink = (t: Tone) => t === 'dark' || t === 'red';
const fg = (t: Tone) => (ink(t) ? color.white : color.ink);
const sub = (t: Tone) => (t === 'dark' ? color.quiet : t === 'red' ? color.redLine : color.body);

function Slide({ s, n, children }: { s: PitchSlide; n: number; children: ReactNode }) {
  const bg = s.tone === 'dark' ? color.black : s.tone === 'red' ? color.red : s.tone === 'grey' ? color.field : color.white;
  return (
    <View accessibilityLabel={`Slide ${n}: ${s.title}`} style={[st.slide, { backgroundColor: bg, borderColor: ink(s.tone) ? bg : color.line }]} testID="deck-slide">
      <View style={{ gap: space.md }}>{children}</View>
      <View style={[st.foot, { borderTopColor: ink(s.tone) ? sub(s.tone) : color.line }]}>
        <Text accessibilityLabel="CarmaCars" style={{ fontFamily: font.displayHeavy, fontSize: 15, color: fg(s.tone) }}>CarmaCars</Text>
        <Text style={[type.small, { fontSize: 11, lineHeight: 15, color: sub(s.tone) }]}>{NOTICE}</Text>
      </View>
    </View>
  );
}
const Kicker = ({ t, children }: { t: Tone; children: ReactNode }) => <Text style={[type.eyebrow, { color: ink(t) ? (t === 'red' ? color.white : color.redOnInk) : color.red }]}>{children}</Text>;
const Title = ({ t, children, hero }: { t: Tone; children: ReactNode; hero?: boolean }) => <Text accessibilityRole="header" style={[hero ? type.d1 : type.h1, { color: fg(t) }]}>{children}</Text>;
const Lead = ({ t, children, testID }: { t: Tone; children: ReactNode; testID?: string }) => <Text style={[type.lead, { color: sub(t) }]} testID={testID}>{children}</Text>;
const Note = ({ t, children }: { t: Tone; children: ReactNode }) => <Text style={[type.small, { color: sub(t) }]}>{children}</Text>;
function Head({ s, lead }: { s: PitchSlide; lead?: string }) {
  return <View style={{ gap: space.sm }}><Kicker t={s.tone}>{s.kicker}</Kicker><Title t={s.tone}>{s.title}</Title>{lead ? <Lead t={s.tone}>{lead}</Lead> : null}</View>;
}
/** A slide card (dk-card); `accent`: the red rule on its left. */
function DkCard({ t, accent, title, big, text, children, testID, delay = 0 }: { t: Tone; accent?: boolean; title?: string; big?: string; text?: string; children?: ReactNode; testID?: string; delay?: number }) {
  const card = ink(t) ? { backgroundColor: 'transparent', borderColor: sub(t) } : { backgroundColor: t === 'grey' ? color.white : color.field, borderColor: color.line };
  return (
    <Appear delay={delay}>
      <View style={[st.card, card, accent && { borderLeftWidth: 4, borderLeftColor: ink(t) ? color.white : color.red }]} testID={testID}>
        {big ? <Text style={[type.d1, { color: ink(t) ? color.white : color.red, fontVariant: ['tabular-nums'] }]}>{big}</Text> : null}
        {title ? <Text style={[type.h3, { color: fg(t) }]}>{title}</Text> : null}
        {text ? <Text style={[type.body, { color: sub(t) }]}>{text}</Text> : null}
        {children}
      </View>
    </Appear>
  );
}
const Bullets = ({ t, items }: { t: Tone; items: readonly ReactNode[] }) => <View style={{ gap: 4, marginTop: space.xs }}>{items.map((x, i) => <Text key={i} style={[type.body, { color: sub(t) }]}>• {x}</Text>)}</View>;

function pitchSlides(multiplier: number): ReactNode[] {
  const [cover, model, lines, competitors, difference, platform, today, demand, perCar, ask, about] = SLIDES as [PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide];
  const mult = `${+multiplier.toFixed(2)}x`;
  return [
    <View key="cover" style={{ gap: space.lg, paddingVertical: space.xl }}>
      <Kicker t={cover.tone}>{COVER.kicker}</Kicker>
      <Text accessibilityLabel="CarmaCars" style={[type.hero, { color: color.white }]}>CarmaCars</Text>
      <Title t={cover.tone} hero>{COVER.title}</Title>
      <Lead t={cover.tone} testID="deck-tagline">{COVER.line}</Lead>
    </View>,

    <View key="model" style={{ gap: space.md }}>
      <Head s={model} />
      {PITCH_MODEL.supply.map((x, i) => <DkCard key={x} t={model.tone} accent title={x} delay={i * 40} />)}
      <Lead t={model.tone}>{PITCH_MODEL.lead}</Lead>
      <View testID="deck-extras" style={st.chips}>{PITCH_MODEL.extras.map((x) => <View key={x} style={[st.chip, { borderColor: color.line }]}><Text style={[type.label, { color: color.ink }]}>{x}</Text></View>)}</View>
    </View>,

    <View key="lines" style={{ gap: space.md }} testID="deck-lines">
      <Head s={lines} />
      {BUSINESS_LINES.map((x, i) => <DkCard key={x.title} t={lines.tone} accent title={`${i + 1}. ${x.title}`} text={x.text} delay={i * 40} />)}
    </View>,

    <View key="competitors" style={{ gap: space.md }}>
      <Head s={competitors} />
      {COMPETITORS.others.map((x) => <DkCard key={x.title} t={competitors.tone} title={x.title} text={x.text} />)}
      <DkCard t={competitors.tone} accent title={DECK_PAGE.us} testID="deck-us"><Bullets t={competitors.tone} items={COMPETITORS.carmacars} /></DkCard>
    </View>,

    <View key="difference" style={{ gap: space.md }}>
      <Head s={difference} />
      {DIFFERENCE.map((x, i) => <DkCard key={x} t={difference.tone} accent title={x} delay={i * 40} />)}
    </View>,

    <View key="platform" style={{ gap: space.md }}>
      <Head s={platform} />
      <View testID="deck-seo" style={{ gap: space.md }}>{PLATFORM.search.map((x) => <DkCard key={x.text} t={platform.tone} big={x.big} text={x.text} />)}</View>
      <Lead t={platform.tone} testID="deck-programmatic">{PLATFORM.programmatic}</Lead>
      <View testID="deck-ai" style={{ gap: space.md }}>{PLATFORM.ai.map((x) => <DkCard key={x} t={platform.tone} accent text={x} />)}</View>
      <Note t={platform.tone}>{DECK_PAGE.searchFollows}</Note>
    </View>,

    <View key="platform-today" style={{ gap: space.md }}>
      <Head s={today} />
      <DkCard t={today.tone} accent title={DECK_PAGE.live} testID="deck-live"><Bullets t={today.tone} items={PLATFORM_TODAY.live} /></DkCard>
      <DkCard t={today.tone} title={DECK_PAGE.building} testID="deck-building"><Bullets t={today.tone} items={PLATFORM_TODAY.next} /></DkCard>
      <Note t={today.tone}>{DECK_PAGE.buildingNote}</Note>
    </View>,

    <View key="demand" style={{ gap: space.md }} testID="deck-demand">
      <Head s={demand} />
      {DEMAND.map((x, i) => <DkCard key={x.text} t={demand.tone} big={x.big} text={x.text} delay={i * 40} />)}
    </View>,

    <View key="per-car" style={{ gap: space.md }}>
      <Head s={perCar} />
      <DkCard t={perCar.tone} accent text={DECK_PAGE.perDay}><Text style={[type.d1, { color: color.red }]} testID="deck-per-day">{dollars(PER_CAR.perRentedDay)}</Text></DkCard>
      <DkCard t={perCar.tone} text={DECK_PAGE.perCar(PER_CAR.exampleDays)}><Text style={[type.d1, { color: color.red }]} testID="deck-per-car">{dollars(perCarRevenue())}</Text></DkCard>
      <DkCard t={perCar.tone} text={DECK_PAGE.multiplier(mult)}><Text style={[type.d1, { color: color.red }]} testID="deck-multiplier">{mult}</Text></DkCard>
      <Note t={perCar.tone}>{FOOTNOTES.illustration} {FOOTNOTES.internal}</Note>
    </View>,

    <View key="ask" style={{ gap: space.md }}>
      <Head s={ask} />
      <DkCard t={ask.tone} title={DECK_PAGE.funds} testID="deck-funds">
        <Bullets t={ask.tone} items={RAISE.funds.map((f) => <Text key={f.label}><Text style={{ fontFamily: font.semi, color: color.white }}>{dollars(f.amount)}</Text> {f.label.toLowerCase()}</Text>)} />
      </DkCard>
      <DkCard t={ask.tone} title={DECK_PAGE.option1(RAISE.option1.lowPct, RAISE.option1.highPct)} testID="deck-option-1"
        text={DECK_PAGE.option1Text(dollars(monthlyInterest(RAISE.amount, RAISE.option1.lowPct)), dollars(monthlyInterest(RAISE.amount, RAISE.option1.highPct)), dollars(RAISE.amount))} />
      <DkCard t={ask.tone} title={DECK_PAGE.option2(RAISE.option2.lowPct, RAISE.option2.highPct)} text={DECK_PAGE.option2Text} testID="deck-option-2" />
      <Note t={ask.tone}>{FOOTNOTES.offer}.</Note>
    </View>,

    <View key="about" style={{ gap: space.md }}>
      <Head s={about} lead={ABOUT.text} />
      {ABOUT.people.map((p, i) => <DkCard key={i} t={about.tone} title={p.name} text={p.role} />)}
    </View>
  ];
}

const st = StyleSheet.create({
  slide: { flex: 1, borderRadius: radius.lg, borderWidth: 1, padding: space.lg, justifyContent: 'space-between', gap: space.lg, minHeight: 520 },
  foot: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.sm, gap: 4 },
  card: { borderWidth: 1, borderRadius: radius.md, padding: space.md, gap: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs }
});
