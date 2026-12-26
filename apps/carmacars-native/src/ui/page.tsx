import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Parade, SlotScene, Turns } from '@/ui/slot-scene';
import { EDGE, FoldCard, GAP, IconTile, RAISED, SectionHead } from '@/ui/look';
import type { IconName } from '@/ui/icons';
import { useBarTop } from '@/ui/bar-top';
import Svg, { Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { PageScroll } from '@/ui/system-bar';
import { PullActions } from '@/ui/screen/pull-actions';
import { Linking, Platform, Pressable, Settings, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance, type TextStyle, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from '@/ui/safe';
import { Image } from 'expo-image';
import { reloadAllLoaded, useApp } from '@/app-state';
import type { AppScene, PageBlock, PageDoc, PageLink, Rich } from '@/shared';
import { color, font, radius, shadow, space, textSize, type } from '@/theme';
import { Appear, GROUPED_BG, useViewport, Button, Card, Notice, Row, useReducedMotion, Wrap } from '@/ui/kit';
import { PagesB } from '@/ui/pagesb/blocks';
import { NOT_FOUND } from '../../../../web/src/features/site-pages/copy.ts';
import { Columns, useInTabs, useLayout, useWindow } from '@/ui/layout';

// A public page of the site, drawn natively from its blocks (REQ-844; the blocks come from the mobile API's content
// route, web/src/server/mobile/content.ts, with the website's own words). One renderer for every page: a new page is new
// blocks on the server, never a new screen here. Slots the screen fills itself (the date search, the car rail, the
// contact form) are passed in. PageScreen is the page's screen: the head, the blocks, the in-page links ("#id" scrolls to
// its anchor) and the phone's sticky action at the foot.
export interface Slots { search?: ReactNode; cars?: (b: Extract<PageBlock, { t: 'cars' }>) => ReactNode; form?: (b: Extract<PageBlock, { t: 'form' }>) => ReactNode }

type Ctx = { anchor: (id: string, y: number) => void; scrollTo: (id: string) => boolean; query: string; setQuery: (q: string) => void; blocks: PageBlock[] };
const PageCtx = createContext<Ctx>({ anchor: () => undefined, scrollTo: () => false, query: '', setQuery: () => undefined, blocks: [] });

/** REQ-1039 (Dec 12): the title bar's short name. The page's own H1 sits right under it, so the bar takes the last
 *  breadcrumb ("Careers", "Detailing") rather than repeating a long H1 cut off with "..."; no breadcrumb row in the app
 *  (the back chevron is the way up). */
export function navTitle(doc: PageDoc): string {
  const crumbs = doc.blocks[0]?.t === 'crumbs' ? doc.blocks[0].items : [];
  const last = crumbs.length > 1 ? crumbs[crumbs.length - 1]!.label : '';
  if (last && last.length <= 22) return last;
  return doc.title.length <= 22 ? doc.title : '';
}

function HeroAction({ a }: { a: PageLink & { primary?: boolean } }) {
  const go = useOpen();
  return <Button label={a.label} variant={a.primary ? 'primary' : 'outline'} style={a.primary ? undefined : { backgroundColor: 'transparent', borderColor: color.white }} textStyle={a.primary ? undefined : { color: color.white }} onPress={() => go(a.to)} />;
}

/** REQ-1323 (the owner, Dec 24: "Almost every screen is bothering me"): the Home of an app, not the top of a web page: its two
 *  lines, the fleet's cars in turn on a lit stage, and the date search standing over the stage's edge (HOME_LAP). */
const HOME_LAP = 36;
/** A band's cars on its own colour: the same cars and timing as the site's scene, on a floor line, without the plate's empty
 *  sky (REQ-1323: half the band was black). */
function BandCars({ sc, alt, red }: { sc: AppScene; alt?: string | null; red: boolean }) {
  // the page's own width until the band has said its: on an iPad it once never did, and the band stayed empty (Delivery, Dec 25)
  const page = useWindow().width; const [own, setW] = useState(0); const w = own || page;
  const still = useReducedMotion();
  const parade = sc.mode === 'parade';
  const all = sc.spots.flatMap((x) => x.cars);
  const cw = Math.min(w * (parade ? 0.62 : 0.84), 420);
  const h = Math.max(...all.map((c) => cw * (c.height / c.width)), 40) + 40;
  const spot = { ...sc.spots[0]!, cars: parade ? all : sc.spots[0]!.cars, left: w ? ((w - cw) / 2 / w) * 100 : 0, width: w ? (cw / w) * 100 : 80, bottom: (12 / h) * 100 };
  return (
    <View style={{ height: h, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityRole="image" accessibilityLabel={alt ?? undefined}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 100 40" preserveAspectRatio="none">
        <Defs><LinearGradient id={red ? 'band-r' : 'band-k'} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={red ? color.redTop : color.nightMid} /><Stop offset="0.72" stopColor={red ? color.redEnd : color.nightTop} /><Stop offset="1" stopColor={red ? color.red : color.black} /></LinearGradient></Defs>
        <Rect width="100" height="40" fill={`url(#${red ? 'band-r' : 'band-k'})`} /><Rect x="0" y="36" width="100" height="0.3" fill={color.black} fillOpacity={0.25} />
      </Svg>
      {w > 0 && all.length ? (parade ? <Parade spot={spot} w={w} h={h} dir={sc.dir} step={sc.step} still={still} /> : <Turns spot={spot} w={w} h={h} step={sc.step} fade={sc.fade} still={still} />) : null}
    </View>
  );
}
function HomeHead({ doc }: { doc: PageDoc }) {
  const page = useWindow().width; const [own, setW] = useState(0); const w = own || page;
  const still = useReducedMotion();
  const sc = doc.hero?.scene;
  const cars = sc?.spots[0]?.cars ?? [];
  const cw = Math.min(w * 0.86, 460);
  const h = cars.length && cw ? Math.max(...cars.map((c) => cw * (c.height / c.width))) + 18 : 128;
  return (
    <View style={[s.head, { backgroundColor: color.black, paddingTop: 12, paddingBottom: HOME_LAP + 14 }]}>
      <Appear>
        {doc.eyebrow ? <Text style={type.eyebrow}>{doc.eyebrow}</Text> : null}
        <Text accessibilityRole="header" style={[type.d1, { marginTop: space.xs, color: color.white, fontSize: textSize.big, lineHeight: 36 }]}>{doc.h1.replace(', ', ',\n')}</Text>
      </Appear>
      <View style={{ height: h, marginTop: 6, marginHorizontal: -EDGE }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityRole="image" accessibilityLabel={doc.hero?.alt ?? undefined}>
        {cars.length ? (<>
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 100 40" preserveAspectRatio="none">
            <Defs>
              <RadialGradient id="hm-glow" cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor={color.white} stopOpacity={0.42} /><Stop offset="1" stopColor={color.white} stopOpacity={0} /></RadialGradient>
              <LinearGradient id="hm-disc" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={color.mark} /><Stop offset="1" stopColor={color.nightTop} /></LinearGradient>
              <RadialGradient id="hm-shade" cx="50%" cy="50%" rx="50%" ry="50%"><Stop offset="0" stopColor={color.black} stopOpacity={0.85} /><Stop offset="1" stopColor={color.black} stopOpacity={0} /></RadialGradient>
            </Defs>
            <Ellipse cx="50" cy="22" rx="48" ry="20" fill="url(#hm-glow)" />
            <Ellipse cx="50" cy="35.6" rx="46" ry="4" fill={color.stage} /><Ellipse cx="50" cy="34.9" rx="46" ry="4" fill="url(#hm-disc)" />
            <Ellipse cx="50" cy="35.2" rx="42" ry="2.4" fill="url(#hm-shade)" />
          </Svg>
          {w > 0 ? <View style={{ position: 'absolute', left: (w - cw) / 2, width: cw, top: 0, bottom: 0 }}><Turns spot={{ ...sc!.spots[0]!, left: 0, width: 100, bottom: (12 / h) * 100 }} w={cw} h={h} step={sc!.step} fade={sc!.fade} still={still} /></View> : null}
        </>) : doc.hero ? <Image source={{ uri: doc.hero.url }} contentFit="cover" contentPosition="bottom" transition={200} accessibilityIgnoresInvertColors style={StyleSheet.absoluteFill} /> : null}
      </View>
    </View>
  );
}

const darkTop = (doc: PageDoc) => doc.page === 'home' || !!doc.dark || !!doc.hero || doc.blocks[0]?.t === 'crumbs';
export function PageHead({ doc }: { doc: PageDoc }) {
  if (doc.page === 'home') return <HomeHead doc={doc} />;
  // REQ-1144: every site page opens on the black hero (the website's PageHero); a page with breadcrumbs is a site page
  const dark = darkTop(doc);
  return (
    <View style={[s.head, dark && { backgroundColor: color.black }]}>
      <Appear>
        {doc.eyebrow ? <Text style={[type.eyebrow, !dark && { color: color.red }]}>{doc.eyebrow}</Text> : null}
        <Text accessibilityRole="header" style={[type.d1, { marginTop: space.xs }, dark && { color: color.white }]}>{doc.h1}</Text>
        {doc.lead ? <Text style={[type.lead, { marginTop: space.md }, dark && { color: color.line }]}>{doc.lead}</Text> : null}
        {/* REQ-1144: the site hero's buttons (KitCta): the red one, then a white-outlined one */}
        {doc.actions?.length ? <View style={{ marginTop: space.lg, gap: space.sm, flexDirection: 'row', flexWrap: 'wrap' }}>{doc.actions.map((a, i) => <HeroAction key={i} a={a} />)}</View> : null}
      </Appear>
      {/* the hero picture stands whole under the words, as on the site's phone layout (Dec 12: behind the words the car
          was cut off and the words sat on it) */}
      {doc.hero?.scene ? dark ? <View style={{ marginTop: space.md, marginHorizontal: -EDGE, marginBottom: -space.xl }}><BandCars sc={doc.hero.scene} alt={doc.hero.alt} red={false} /></View> : <View style={{ marginTop: space.md }}><SlotScene sc={doc.hero.scene} alt={doc.hero.alt} radius={radius.lg} /></View>
        : doc.hero ? <Image source={{ uri: doc.hero.url }} accessibilityLabel={doc.hero.alt ?? undefined} contentFit="cover" contentPosition="bottom" transition={200} accessibilityIgnoresInvertColors
        style={{ width: '100%', aspectRatio: 16 / 10, marginTop: space.md, borderRadius: radius.lg }} /> : null}
    </View>
  );
}

/** The page's screen: pull to refresh, the head and blocks, "#id" links that scroll, and the sticky action of the page. */
export function PageScreen({ doc, slots = {}, onRefresh, refreshing = false, testID }: { doc: PageDoc; slots?: Slots; onRefresh?: () => void; refreshing?: boolean; testID?: string }) {
  const ref = useRef<ScrollViewInstance>(null);
  const at = useRef(new Map<string, number>());
  const base = useRef(0);
  const [query, setQuery] = useState('');
  const [headH, setHeadH] = useState(1);
  // under an iPhone's own bar the page starts at the top of the screen; a page with no dark top is kept clear of it by its frame
  const barTop = useBarTop() * (darkTop(doc) ? 1 : 0);
  const scrollTo = useCallback((id: string) => {
    const y = at.current.get(id);
    if (y === undefined) return false;
    ref.current?.scrollTo({ y: Math.max(0, base.current + y - space.md), animated: true });
    return true;
  }, []);
  const ctx = useMemo<Ctx>(() => ({ anchor: (id, y) => { at.current.set(id, y); }, scrollTo, query, setQuery, blocks: doc.blocks }), [scrollTo, query, doc.blocks]);
  const bar = doc.blocks.find((b): b is Extract<PageBlock, { t: 'sticky' }> => b.t === 'sticky');
  const view = useViewport();
  const inTabs = useInTabs();
  const low = useSafeAreaInsets().bottom;
  // REQ-777: the layout pictures of a real iOS build (scripts/sim-shots.sh) start the app with `-shotScroll 1600`: the page
  // scrolls that far once drawn, so every stretch of a long page is seen, not only its top
  useEffect(() => {
    const y = Platform.OS === 'ios' ? Number(Settings.get('shotScroll')) : 0;
    if (!(y > 0)) return;
    const t = setTimeout(() => ref.current?.scrollTo({ y, animated: false }), 4000);
    return () => clearTimeout(t);
  }, []);
  return (
    <PageCtx.Provider value={ctx}>
      <SafeAreaView style={s.screen} edges={['left', 'right']} testID={testID}>
        {/* REQ-1251: the public pages take the same branded pull-down as every other screen */}
        <PullActions onRefresh={onRefresh ?? reloadAllLoaded} refreshing={refreshing} onScrollTick={view.onScroll} grouped flush dark={darkTop(doc) ? headH : 0} list={(pl) => (
        <PageScroll on={darkTop(doc)}><ScrollView {...pl} ref={ref} contentContainerStyle={{ flexGrow: 1, paddingBottom: inTabs || bar ? 0 : low }} keyboardShouldPersistTaps="handled">
          <view.Provider value={view.vp}>
          <View onLayout={(e) => setHeadH(e.nativeEvent.layout.height)} style={darkTop(doc) ? { backgroundColor: color.black, paddingTop: barTop } : { paddingTop: barTop }}><PageHead doc={doc} /></View>
          <View onLayout={(e) => { base.current = e.nativeEvent.layout.y; }}><PageBlocks doc={doc} slots={slots} /></View>
          </view.Provider>
        </ScrollView></PageScroll>)}>{null}</PullActions>
        {bar ? <Sticky b={bar} low={inTabs ? 0 : low} /> : null}
      </SafeAreaView>
    </PageCtx.Provider>
  );
}

/** The site's 404 page ("Wrong turn."), for a page the site no longer has. */
export function PageMissing() {
  const go = useOpen();
  const N = NOT_FOUND;
  return (
    <ScrollView style={{ backgroundColor: color.black }} contentContainerStyle={[s.head, { backgroundColor: color.black, flexGrow: 1 }]} testID="page-missing">
      <Appear>
        <Text style={[type.d1, { color: color.body, fontSize: 96, lineHeight: 100 }]} accessibilityElementsHidden>{N.code}</Text>
        <Text accessibilityRole="header" style={[type.d1, { color: color.white }]}>{N.h1}</Text>
        <Text style={[type.lead, { color: color.quiet, marginTop: space.md, marginBottom: space.lg }]}>{N.lead}</Text>
        <Button label={N.buttons[0]![0]} onPress={() => go(N.buttons[0]![1])} />
        <Button label={N.buttons[1]![0]} variant="outline" style={{ backgroundColor: color.white, borderColor: color.white }} onPress={() => go(N.buttons[1]![1])} />
        <View style={{ marginTop: space.lg, gap: space.sm }}>{N.links.map(([l, h]) => <Pressable key={h} accessibilityRole="link" onPress={() => go(h)} style={s.goLink}><Text style={[type.body, s.link]}>{l}</Text></Pressable>)}</View>
      </Appear>
    </ScrollView>
  );
}

export function PageBlocks({ doc, slots = {} }: { doc: PageDoc; slots?: Slots }) {
  // REQ-853: on an iPad or a spanned dual screen the blocks sit in the website's page frame (centred, --maxw, --gutter)
  const l = useLayout();
  const frame = l.tablet ? { width: '100%' as const, maxWidth: l.frame, alignSelf: 'center' as const, paddingHorizontal: Math.max(0, l.gutter - space.lg) } : null;
  const home = doc.page === 'home';
  const { list, last } = useMemo(() => tidy(doc), [doc]);
  return (
    <View style={[{ paddingBottom: space.xxl }, home && { marginTop: -HOME_LAP }, frame]}>
      {list.map((b, i) => <Block key={i} b={b} slots={slots} home={home} />)}
      {last.length ? <FoldCard icon="shield" title={last[0]!.title} style={{ marginHorizontal: EDGE, marginTop: space.xl }}>{last.flatMap((g) => g.blocks).map((b, i) => <View key={i} style={b.t === 'alert' ? undefined : { marginHorizontal: -EDGE + 2 }}><Block b={b} slots={slots} plain /></View>)}</FoldCard> : null}
    </View>);
}

/** A page's blocks as an app shows them (REQ-1323). The words are the site's, their places are the app's: the summary
 *  written for search engines ("The short answer" and its What, Where, Price rows) is one folded line at the end, never the
 *  first thing on the screen; the one link after a title sits on the title's line; on Home a section with nothing in it
 *  yet (no reviews) is left out. */
type Head = Extract<PageBlock, { t: 'h' }> & { action?: PageLink };
const ANSWER = /^The short answer/;
function tidy(doc: PageDoc): { list: PageBlock[]; last: Array<{ title: string; blocks: PageBlock[] }> } {
  const list: PageBlock[] = []; const last: Array<{ title: string; blocks: PageBlock[] }> = [];
  const B = doc.blocks; const home = doc.page === 'home';
  for (let i = 0; i < B.length; i++) {
    const b = B[i]!; const next = B[i + 1];
    if (b.t === 'h' && ANSWER.test(b.text)) {
      const inside: PageBlock[] = home && doc.lead ? [{ t: 'p', text: doc.lead }] : [];
      while (B[i + 1] && (B[i + 1]!.t === 'p' || B[i + 1]!.t === 'facts')) { const x = B[++i]!; inside.push(x); if (x.t === 'p' && x.tone === 'small') break; }
      last.push({ title: b.text, blocks: inside }); continue;
    }
    if (home && b.t === 'h' && next?.t === 'reviews' && !next.items.length) { i++; continue; }
    // the places served are a list for search engines (two rows of 20 pills); the app has them under More, Areas
    if (home && b.t === 'h' && next?.t === 'links' && next.items.some((x) => x.to === '/car-rental')) { while (B[i + 1]?.t === 'links') i++; continue; }
    // "How it works", its sentence, then the link "The full walkthrough": the link goes up beside the title when it is short
    const at = next?.t === 'links' ? i + 1 : home && (next?.t === 'p' || next?.t === 'facts') && B[i + 2]?.t === 'links' ? i + 2 : -1;
    const l = at > 0 ? B[at] as Extract<PageBlock, { t: 'links' }> : null;
    if (b.t === 'h' && l?.go && l.items.length === 1 && b.level !== 3 && b.text.length + l.items[0]!.label.length <= 34) {
      list.push({ ...b, action: l.items[0] } as Head); if (at === i + 2) list.push(next!); i = at; continue;
    }
    // on Home a section's link stands at its end, after what it is about
    if (home && b.t === 'links' && b.go && B[i - 1] && (B[i - 1]!.t === 'h' || B[i - 1]!.t === 'p')) {
      while (B[i + 1] && ['p', 'facts', 'steps', 'faq', 'options', 'links'].includes(B[i + 1]!.t)) list.push(B[++i]!);
    }
    list.push(b);
  }
  return { list, last };
}
/** The icon of a fact by what its name says; a list where one has none shows none. */
const FACT_ICON: Array<[RegExp, IconName]> = [[/whatsapp|email|message|booking or a request|your personal/i, 'mail'], [/identity|check/i, 'camera'], [/cover|insur|claim/i, 'shield'], [/driver|\bage\b|licen|who/i, 'user'], [/deposit|price|payment|request|fee|cost|from\b|hst|tax|pay|paid|rate/i, 'money'], [/^card|credit/i, 'wallet'],
  [/phone|call/i, 'phone'], [/length|day|date|book/i, 'calendar'], [/hour|time|pickup and return|when|notice/i, 'clock'], [/where|area|address|location|airport/i, 'map'], [/deliver|car|what|vehicle|km|kilomet|fuel/i, 'car']];
const factIcon = (k: string): IconName | null => FACT_ICON.find(([re]) => re.test(k))?.[1] ?? null;
/** The website's reading width for running text (core.css .measure: 42em), on screens wider than it. */
const MEASURE = { maxWidth: 42 * 16 + 2 * space.lg } as const;

const pad = { paddingHorizontal: space.lg } as const;

function useOpen() {
  const { open } = useApp();
  const { scrollTo } = useContext(PageCtx);
  return (to: string) => {
    if (to.startsWith('#')) { if (!scrollTo(to.slice(1)) && to === '#cars') open('/cars'); return; }
    if (/^(tel|mailto|sms):|^https:\/\//.test(to)) { void Linking.openURL(to).catch(() => undefined); return; }
    open(to);
  };
}

/** Text with links in it: a link is red and underlined, as the site's .link. */
export function RichText({ text, style }: { text: Rich; style?: StyleProp<TextStyle> }) {
  const go = useOpen();
  if (typeof text === 'string') return <Text style={style}>{text}</Text>;
  // a lone link (a phone number, an email, "RBC's guide") is a 44 pt tap target, not a 20 pt line of red text (REQ-1039)
  const only = text.filter((x) => typeof x !== 'string' || x.trim());
  if (only.length === 1 && typeof only[0] !== 'string') { const l = only[0]!; return <Pressable accessibilityRole="link" onPress={() => go(l.to)} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={[style, s.link]}>{l.label}</Text></Pressable>; }
  return (
    <Text style={style}>
      {text.map((x, i) => (typeof x === 'string' ? x : <Text key={i} accessibilityRole="link" onPress={() => go(x.to)} style={s.link}>{x.label}</Text>))}
    </Text>
  );
}

/** REQ-1039 (Dec 12): a table cell that is only a list of links (Delivery: 40 car names joined by commas, each a tiny
 *  red link) shows them as tappable pills, the first six and "N more" to see the rest. */
const LINK_LIST_MIN = 4, LINK_LIST_SHOW = 6;
function linkList(text: Rich): PageLink[] | null {
  if (typeof text === 'string') return null;
  const links = text.filter((x): x is PageLink => typeof x !== 'string');
  const glue = text.every((x) => typeof x !== 'string' || /^[\s,;·]*$/.test(x));
  return glue && links.length >= LINK_LIST_MIN ? links : null;
}
function LinkPills({ links, style }: { links: PageLink[]; style?: StyleProp<ViewStyle> }) {
  const go = useOpen();
  const [all, setAll] = useState(false);
  const shown = all ? links : links.slice(0, LINK_LIST_SHOW);
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }, style]}>
      {shown.map((l, i) => <Pressable key={`${l.to}-${i}`} hitSlop={4} accessibilityRole="link" onPress={() => go(l.to)} style={s.pill}><Text style={s.pillT} numberOfLines={1}>{l.label}</Text></Pressable>)}
      {links.length > LINK_LIST_SHOW ? <Pressable hitSlop={4} accessibilityRole="button" onPress={() => setAll(!all)} style={[s.pill, { backgroundColor: color.white }]}><Text style={[s.pillT, { color: color.red }]}>{all ? 'Show fewer' : `${links.length - LINK_LIST_SHOW} more`}</Text></Pressable> : null}
    </View>
  );
}

/** Links as chips: the first eight, the rest one tap away (REQ-1323: Home listed forty). */
function Chips({ items, go }: { items: PageLink[]; go: (to: string) => void }) {
  const [all, setAll] = useState(items.length <= 10);
  const shown = all ? items : items.slice(0, 8);
  return (
    <Wrap>
      {shown.map((l, i) => <Pressable key={i} hitSlop={4} accessibilityRole="link" onPress={() => go(l.to)} style={({ pressed }) => [s.chip, pressed && { backgroundColor: color.field }]}><Text style={type.label}>{l.label}</Text></Pressable>)}
      {all ? null : <Pressable hitSlop={4} accessibilityRole="button" onPress={() => setAll(true)} style={s.chip}><Text style={[type.label, { color: color.red }]}>{`${items.length - 8} more`}</Text></Pressable>}
    </Wrap>
  );
}

function StepLine({ n, st, first }: { n: number; st: Extract<PageBlock, { t: 'steps' }>['items'][number]; first: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${n}. ${st.title}`} onPress={() => setOpen(!open)}
      style={[{ flexDirection: 'row', gap: 12, paddingVertical: 12, minHeight: 56, alignItems: open ? 'flex-start' : 'center' }, !first && s.listLinkLine]}>
      <View style={[s.stepN, { backgroundColor: color.black }]}><Text allowFontScaling={false} style={{ color: color.white, fontFamily: font.display, fontSize: textSize.sub }}>{n}</Text></View>
      <View style={{ flex: 1, minWidth: 0, gap: 2, paddingTop: open ? 5 : 0 }}>
        <Text style={[type.body, { color: color.ink, fontFamily: font.semi, lineHeight: 21 }]}>{st.title}</Text>
        {st.who && !open ? <Text style={type.small}>{st.who}</Text> : null}
        {open ? <Appear><Text style={type.body}>{st.body}</Text>{st.who ? <Text style={[type.small, { color: color.red, fontFamily: font.semi, marginTop: space.xs }]}>{st.who}</Text> : null}{st.detail ? <StepDetail d={st.detail} /> : null}</Appear> : null}
      </View>
      <Text style={{ fontSize: textSize.title, lineHeight: 32, color: color.onDark }} accessibilityElementsHidden>{open ? '−' : '+'}</Text>
    </Pressable>
  );
}

function Faq({ items }: { items: Array<{ question: string; answer: string }> }) {
  const [openAt, setOpen] = useState<number | null>(null);
  return (
    <View style={s.faq}>
      {items.map((q, i) => (
        <View key={i} style={[s.faqItem, i === 0 && { borderTopWidth: 0 }]}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: openAt === i }} onPress={() => setOpen(openAt === i ? null : i)} style={s.faqQ}>
            <Text style={[type.h3, { flex: 1, fontSize: 16 }]}>{q.question}</Text>
            <Text style={{ fontSize: 22, color: color.red }} accessibilityElementsHidden>{openAt === i ? '−' : '+'}</Text>
          </Pressable>
          {openAt === i ? <Appear><Text style={[type.body, { paddingBottom: space.md }]}>{q.answer}</Text></Appear> : null}
        </View>
      ))}
    </View>
  );
}
/** The questions that hold every word typed in the page's "Search the answers" box. */
const hit = (q: string) => (x: { question: string; answer: string }) => !q || `${x.question} ${x.answer}`.toLowerCase().includes(q);

/** REQ-1144 (the owner Dec 13: home sections far too tall): a step's checklist is one tap away, not always open. */
function StepDetail({ d }: { d: { title: string; items: string[] } }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: space.xs }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.label, { color: color.red }]}>{open ? 'Hide' : d.title}</Text>
      </Pressable>
      {open ? <View style={s.stepDetail}>{d.items.map((x, j) => <Text key={j} style={[type.small, { color: color.body, marginTop: j ? 4 : 0 }]}>✓ {x}</Text>)}</View> : null}
    </View>
  );
}

/** A long fact value shows three lines and a More tap (REQ-1144). */
function ClampText({ text, style }: { text: string; style: StyleProp<TextStyle> }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Text style={style} numberOfLines={open ? undefined : 3}>{text}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[type.label, { color: color.red }]}>{open ? 'Less' : 'More'}</Text></Pressable>
    </View>
  );
}

function Facts({ rows, dark, title, plain }: { rows: Array<[string, Rich]>; dark?: boolean; title?: string; plain?: boolean }) {
  const big = useWindow().fontScale > 1.2;
  // REQ-1144: the site's dark fact strip (From / Weekly from / ...) is a grid of short tiles, value in bold, not a list
  if (dark && !title && rows.length >= 2 && rows.every(([, v]) => typeof v === 'string' && v.length <= 30)) {
    return (
      <View style={s.tiles}>
        {rows.map(([k, v], i) => { const ic = rows.every(([x]) => factIcon(x)) ? factIcon(k) : null; return (
          <View key={i} style={[s.tile, big && { width: '100%' }]}>
            {ic ? <IconTile icon={ic} size={32} /> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[type.label, { color: color.muted, fontFamily: font.text }]}>{k}</Text>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi, lineHeight: 20 }]}>{v as string}</Text>
            </View>
          </View>); })}
      </View>
    );
  }
  const icons = !dark && rows.length > 1 && rows.filter(([k]) => factIcon(k)).length * 2 >= rows.length;
  return (
    <View style={[s.facts, dark && { backgroundColor: color.black }, plain && { boxShadow: 'none', paddingVertical: 0, paddingHorizontal: 0, marginVertical: 0 } as ViewStyle]}>
      {title ? <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }, dark && { color: color.white }]}>{title}</Text> : null}
      {rows.map(([k, v], i) => (
        <View key={i} style={[s.factRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: dark ? color.body : color.line }]}>
          {icons ? <IconTile icon={factIcon(k) ?? 'info'} /> : null}
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text style={[type.label, { color: dark ? color.quiet : color.muted, fontFamily: font.text }]}>{k}</Text>
          {typeof v === 'string' && v.length > 120 ? <ClampText text={v} style={[type.body, { color: dark ? color.white : color.ink }]} /> : <RichText text={v} style={[type.body, { color: dark ? color.white : color.ink }]} />}
          </View>
        </View>
      ))}
    </View>
  );
}

/** A data table: two columns, or three short ones, stand side by side. A wider one is a card per row on a phone (its first
 *  cell the title, each other cell under its column's name), and keeps its columns on a tablet. */
function Table({ head, rows, caption }: { head: string[]; rows: Rich[][]; caption?: string }) {
  const n = Math.max(head.length, ...rows.map((r) => r.length));
  const { width } = useWindow();
  // three short columns, or four very short ones, fit the phone
  const upTo = (len: number) => rows.every((r) => r.every((c) => JSON.stringify(c).length <= len));
  const fits = (n === 3 && upTo(60)) || (n === 4 && upTo(16));
  const wide = n > 2 && !fits;
  if (wide && width < n * 180 + 2 * EDGE) return (
    <View style={[RAISED, { marginHorizontal: EDGE, marginVertical: GAP, paddingHorizontal: space.lg, paddingVertical: space.xs, overflow: 'hidden' }]} accessibilityLabel={caption}>
      {caption ? <Text style={[type.label, { marginTop: space.sm }]}>{caption}</Text> : null}
      {rows.map((r, i) => (
        <View key={i} style={{ paddingVertical: space.md, gap: space.sm, borderTopWidth: i ? StyleSheet.hairlineWidth : 0, borderTopColor: color.line }}>
          {r.map((c, j) => {
            const ls = linkList(c);
            const value = ls ? <LinkPills links={ls} /> : <RichText text={c} style={j === 0 ? type.h3 : [type.body, { color: color.ink }]} />;
            return j === 0 || !head[j] ? <View key={j}>{value}</View> : <View key={j} style={{ gap: 1 }}><Text style={[type.label, { color: color.muted, fontFamily: font.text }]}>{head[j]}</Text>{value}</View>;
          })}
        </View>
      ))}
    </View>
  );
  const cell = (j: number) => (wide ? { width: rows.every((r) => JSON.stringify(r[j] ?? '').length <= 24) ? 112 : j === 0 ? 140 : 180 } : j === 0 ? { width: n === 4 ? '26%' as const : fits ? '30%' as const : '34%' as const } : { flex: 1 });
  const grid = (
    <View style={wide ? undefined : { width: '100%' }}>
      {head.some(Boolean) ? (
        <View style={[s.tRow, s.tHead]}>{head.map((h, j) => <Text key={j} style={[type.label, s.tCell, cell(j), { color: color.muted }]}>{h}</Text>)}</View>
      ) : null}
      {rows.map((r, i) => (
        <View key={i} style={s.tRow}>
          {r.map((c, j) => { const ls = linkList(c); return ls ? <LinkPills key={j} links={ls} style={[s.tCell, cell(j)]} /> : <RichText key={j} text={c} style={[type.body, s.tCell, cell(j), { color: color.ink }, j === 0 && { fontFamily: font.semi }]} />; })}
        </View>
      ))}
    </View>
  );
  return (
    <View style={[RAISED, { marginHorizontal: EDGE, marginVertical: GAP, paddingHorizontal: space.lg, paddingVertical: space.sm, overflow: 'hidden' }]} accessibilityLabel={caption}>
      {caption ? <Text style={[type.label, { marginBottom: space.sm }]}>{caption}</Text> : null}
      {wide ? <ScrollView horizontal showsHorizontalScrollIndicator>{grid}</ScrollView> : grid}
    </View>
  );
}

function Stars({ n }: { n: number }) {
  const r = Math.round(n);
  return <Text accessibilityLabel={`${n} out of 5 stars`} style={{ color: color.red, fontSize: 16, letterSpacing: 2 }}>{'★'.repeat(r)}{'☆'.repeat(5 - r)}</Text>;
}

function EmptyBox({ title, body }: { title?: string; body: string }) {
  return <View style={s.empty}>{title ? <Text style={[type.h3, { marginBottom: space.xs }]}>{title}</Text> : null}<Text style={type.small}>{body}</Text></View>;
}

/** The phone's action at the foot of the screen (the site's KitSticky). */
function Sticky({ b, low }: { b: Extract<PageBlock, { t: 'sticky' }>; /** the home bar's room: the bar's white runs to the screen's edge */ low: number }) {
  const go = useOpen();
  return (
    <View style={[s.sticky, { paddingBottom: Math.max(low, space.sm) }]} testID="page-sticky">
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.label, { fontSize: textSize.sub }]}>{b.title}</Text>
        {b.sub ? <Text style={type.small}>{b.sub}</Text> : null}
      </View>
      <Button label={b.label} onPress={() => go(b.to)} />
    </View>
  );
}

function FaqSearch({ b }: { b: Extract<PageBlock, { t: 'faqSearch' }> }) {
  const { query, setQuery, blocks } = useContext(PageCtx);
  const q = query.trim();
  const n = blocks.reduce((k, x) => k + (x.t === 'faq' ? x.items.filter(hit(q)).length : 0), 0);
  return (
    <View style={[pad, { marginTop: space.lg }]}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{b.label}</Text>
      <TextInput accessibilityLabel={b.label} value={query} onChangeText={(v) => setQuery(v.toLowerCase())} placeholder={b.placeholder} placeholderTextColor={color.muted}
        autoCorrect={false} autoCapitalize="none" returnKeyType="search" style={s.input} testID="faq-search" />
      {q ? (n ? <Text accessibilityLiveRegion="polite" style={[type.small, { marginTop: space.xs }]}>{b.count.replace('{n}', String(n)).replace('{s}', n === 1 ? '' : 's')}</Text>
        : <View style={[s.empty, { marginTop: space.md }]}><Text style={[type.h3, { marginBottom: space.xs }]}>{b.none}</Text><RichText text={b.noneBody} style={type.small} /></View>) : null}
    </View>
  );
}

function Block({ b, slots, home = false, plain = false }: { b: PageBlock; slots: Slots; home?: boolean; /** inside a folded card: no card of its own */ plain?: boolean }) {
  const go = useOpen();
  const { anchor, scrollTo, query } = useContext(PageCtx);
  switch (b.t) {
    case 'h': if (b.level !== 3 && (b as Head).action) { const a = (b as Head).action!; return <SectionHead title={b.text} action={a.label} onAction={() => go(a.to)} style={{ marginHorizontal: EDGE, marginTop: 28 }} />; }
      return <Text accessibilityRole="header" style={[b.level === 3 ? type.h3 : type.h2, pad, MEASURE, { marginTop: b.level === 3 ? space.lg : space.xl, marginBottom: space.sm }]}>{b.text}</Text>;
    case 'p': return <RichText text={b.text} style={[b.tone === 'lead' ? type.lead : b.tone === 'small' || b.tone === 'muted' ? type.small : type.body, pad, MEASURE, { marginBottom: space.sm }]} />;
    case 'list': return (
      <View style={[pad, MEASURE, { marginBottom: space.md }]}>
        {b.title ? <Text style={[type.label, { marginBottom: space.xs }]}>{b.title}</Text> : null}
        {b.items.map((x, i) => <Row key={i} style={{ alignItems: 'flex-start', marginBottom: space.xs }}><Text style={{ color: b.dots ? color.ink : color.red, fontFamily: font.semi, width: 18 }} accessibilityElementsHidden>{b.ordered ? `${i + 1}` : b.dots ? '•' : '✓'}</Text><Text style={[type.body, { flex: 1 }]}>{x}</Text></Row>)}
      </View>);
    case 'facts': return <Facts rows={b.rows} dark={b.dark} title={b.title} plain={plain} />;
    case 'steps': return home ? (
      // on Home the five steps are five lines; one opens on a tap
      <View style={[RAISED, { marginHorizontal: EDGE, marginTop: space.sm, paddingHorizontal: 14 }]}>{b.items.map((st, i) => <StepLine key={i} n={i + 1} st={st} first={i === 0} />)}</View>
    ) : (
      <Columns style={[RAISED, { marginHorizontal: EDGE, marginTop: space.md, padding: space.lg, paddingBottom: 0 }]} gap={0}>
        {b.items.map((st, i) => (
          <Appear key={i} delay={Math.min(i, 5) * 50} style={s.step}>
            <View style={s.stepN}><Text style={{ color: color.white, fontFamily: font.displayHeavy, fontSize: 16 }}>{i + 1}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={type.h3}>{st.title}</Text>
              <Text style={[type.body, { marginTop: 2 }]}>{st.body}</Text>
              {st.who ? <Text style={[type.small, { color: color.red, fontFamily: font.semi, marginTop: space.xs }]}>{st.who}</Text> : null}
              {st.detail ? <StepDetail d={st.detail} /> : null}
            </View>
          </Appear>
        ))}
      </Columns>);
    case 'faq': {
      const items = b.items.filter(hit(query.trim()));
      if (!items.length) return null;
      return <View style={{ marginTop: space.lg }}>{b.title ? <Text accessibilityRole="header" style={[type.h2, pad, { marginBottom: space.sm }]}>{b.title}</Text> : null}<Faq items={items} /></View>;
    }
    case 'table': return <Table head={b.head} rows={b.rows} caption={b.caption} />;
    case 'options': return home ? <View style={pad}>{b.items.map((o, i) => <FoldCard key={i} icon={(['shield', 'wallet', 'car'] as const)[i % 3]} title={o.title}><Text style={type.body}>{o.body}</Text></FoldCard>)}</View> : <Columns style={pad} gap={0}>{b.items.map((o, i) => <Card key={i}><Text style={[type.eyebrow, { color: color.red }]}>{`Option ${i + 1}`}</Text><Text style={[type.h3, { marginTop: 2 }]}>{o.title}</Text><Text style={[type.small, { marginTop: space.xs }]}>{o.body}</Text></Card>)}</Columns>;
    case 'links': return (
      <View style={[pad, { marginTop: space.sm, marginBottom: space.sm }]}>
        {b.title ? <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm, marginTop: space.md }]}>{b.title}</Text> : null}
        {b.chips ? <Chips items={b.items} go={go} />
          : b.go ? b.items.map((l, i) => <Pressable key={i} accessibilityRole="link" onPress={() => go(l.to)} hitSlop={8} style={s.goLink}><Text style={[type.body, { color: color.red, fontFamily: font.semi }]}>{l.label} →</Text></Pressable>)
          // REQ-1039: a list of links is a list of 44 pt rows (a red name, its note under it), not lines of small text links
          : b.items.map((l: PageLink, i) => <Pressable key={i} accessibilityRole="link" accessibilityLabel={l.note ? `${l.label}: ${l.note}` : l.label} onPress={() => go(l.to)}
              style={({ pressed }) => [s.listLink, i > 0 && s.listLinkLine, pressed && { opacity: 0.7 }]}>
              <Text style={[type.body, { color: color.red, fontFamily: font.semi }]}>{l.label}</Text>
              {l.note ? <Text style={[type.small, { color: color.muted }]}>{l.note}</Text> : null}
            </Pressable>)}
      </View>);
    case 'cta': return (
      <View style={[s.cta, b.tone === 'dark' && { backgroundColor: color.black }, !b.title && { backgroundColor: 'transparent', paddingVertical: space.sm }]}>
        {b.title ? <Text accessibilityRole="header" style={[type.d1, { color: color.white, fontSize: 30, lineHeight: 34 }]}>{b.title}</Text> : null}
        {b.body ? <Text style={[type.lead, { color: color.white, marginVertical: space.sm }]}>{b.body}</Text> : null}
        <Button label={b.label} variant={b.title ? 'outline' : b.tone ? 'primary' : 'outline'} style={b.title ? { backgroundColor: color.white, borderColor: color.white } : undefined} onPress={() => go(b.to)} />
        {b.second ? <Button label={b.second.label} variant="outline" onPress={() => go(b.second!.to)} /> : null}
      </View>);
    case 'band': return (
      <View style={[s.band, { backgroundColor: b.tone === 'red' ? color.red : color.black }]}>
        {b.photo?.scene ? <BandCars sc={b.photo.scene} alt={b.photo.alt} red={b.tone === 'red'} />
          : b.photo ? <Image source={{ uri: b.photo.url }} style={s.bandPhoto} contentFit="cover" transition={200} accessibilityLabel={b.photo.alt ?? ''} /> : null}
        <View style={{ padding: space.lg }}>
          <Text accessibilityRole="header" style={[type.d1, { color: color.white, fontSize: 30, lineHeight: 34 }]}>{b.title}</Text>
          <Text style={[type.lead, { color: color.line, marginTop: space.sm }]}>{b.body}</Text>
          {b.facts?.length ? <Row style={{ marginTop: space.md, gap: space.xl }}>{b.facts.map(([k, v], i) => <View key={i} style={{ flexShrink: String(v).length > 12 ? 1 : 0 }}><Text style={[type.label, { color: color.quiet }]}>{k}</Text><Text style={[type.h3, { color: color.white }]}>{v}</Text></View>)}</Row> : null}
          {b.note ? <Text style={[type.small, { color: color.quiet, marginTop: space.md }]}>{b.note}</Text> : null}
          {b.link ? <Button label={b.link.label} variant="outline" style={{ backgroundColor: color.white, borderColor: color.white, marginTop: space.md }} onPress={() => go(b.link!.to)} /> : null}
        </View>
      </View>);
    case 'alert': return <View style={pad}><Notice tone={b.tone} title={b.title}><RichText text={b.body} style={[type.body, { color: b.tone === 'bad' ? color.red : b.tone === 'ok' ? color.ok : color.warn }]} /></Notice></View>;
    case 'contact': return (
      <Columns style={[pad, { marginTop: space.md }]} gap={0}>
        {b.items.map((c, i) => (
          <Card key={i} onPress={() => go(c.href)} label={`${c.label}: ${c.value}`}>
            <Text style={type.label}>{c.label}</Text><Text style={[type.h3, { color: c.kind === 'roadside' ? color.red : color.ink }]}>{c.value}</Text>
          </Card>
        ))}
      </Columns>);
    case 'reviews': return (
      <View style={pad}>
        {b.items.length ? <Columns gap={0}>{b.items.map((r, i) => (
          <Card key={i}>
            <Stars n={r.rating} />
            {r.title ? <Text style={[type.h3, { marginTop: space.xs }]}>{r.title}</Text> : null}
            {r.body ? <Text style={[type.body, { marginTop: 2 }]}>{r.body}</Text> : null}
            <Text style={[type.small, { marginTop: space.sm }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{r.by}</Text>{r.meta ? `  ${r.meta}` : ''}</Text>
            {r.reply ? <Text style={[type.small, { marginTop: space.xs }]}>{r.reply}</Text> : null}
          </Card>
        ))}</Columns> : <EmptyBox title={b.emptyTitle} body={b.empty} />}
        {b.google ? (
          <View style={{ marginTop: space.lg }}>
            <Text style={[type.label, { marginBottom: space.sm }]}>{b.google.source}</Text>
            <EmptyBox title={b.google.emptyTitle} body={b.google.empty} />
            <RichText text={[b.google.foot, ...(b.google.link ? [' ', b.google.link] : [])]} style={[type.small, { marginTop: space.sm }]} />
          </View>
        ) : null}
      </View>);
    case 'cars': return slots.cars ? <>{slots.cars(b)}</> : null;
    case 'search': return slots.search ? <View style={pad}>{slots.search}</View> : null;
    case 'form': return slots.form ? <View style={[pad, { marginTop: space.lg }]}>{slots.form(b)}</View> : null;
    // ---- REQ-844 wave 3 (pages)
    case 'crumbs': return null;
    case 'anchor': return <View onLayout={(e) => anchor(b.id, e.nativeEvent.layout.y)} />;
    case 'nav': return (
      <View style={[pad, { marginTop: space.lg }]}>
        {b.note ? <Text style={[type.small, { marginBottom: space.sm }]}>{b.note}</Text> : null}
        {b.items.length ? <Wrap>{b.items.map((x) => <Pressable key={x.id} hitSlop={4} accessibilityRole="link" onPress={() => scrollTo(x.id)} style={({ pressed }) => [s.chip, pressed && { backgroundColor: color.field }]}><Text style={type.label}>{x.label}</Text></Pressable>)}</Wrap> : null}
        {b.plain?.length ? <View style={{ marginTop: space.md }}>{b.plain.map((l) => <Pressable key={l.to} accessibilityRole="link" onPress={() => go(l.to)} style={s.plainLink}><Text style={[type.body, { color: color.ink }]}>{l.label}</Text></Pressable>)}</View> : null}
      </View>);
    case 'twofacts': return (
      <View style={pad}>{b.items.map((x, i) => (
        <Appear key={i} delay={i * 60} style={s.two}>
          <Text style={[type.d1, { fontSize: 36, lineHeight: 40 }]}>{x.n}</Text>
          <Text style={[type.h3, { marginTop: space.xs }]}>{x.title}</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>{x.body}</Text>
        </Appear>))}</View>);
    case 'sticky': return null;
    case 'articles': return (
      <View style={[pad, { marginTop: space.md }]}>{b.items.map((a, i) => (
        <Appear key={i} delay={Math.min(i, 5) * 40}>
          <Card onPress={() => go(a.to)} label={a.title}>
            {a.kicker ? <Text style={[type.eyebrow, { color: color.red }]}>{a.kicker}</Text> : null}
            <Text style={[type.h3, { marginTop: 2 }]}>{a.title}</Text>
            <Text style={[type.body, { marginTop: space.xs }]}>{a.body}</Text>
            {a.meta ? <Text style={[type.small, { marginTop: space.xs }]}>{a.meta}</Text> : null}
          </Card>
        </Appear>))}</View>);
    case 'faqSearch': return <FaqSearch b={b} />;
    case 'earnings': {
      const { Earnings } = require('./pages/earnings') as typeof import('./pages/earnings');
      return <Earnings data={b.data} />;
    }
    // ---- group A blocks
    // REQ-844 slice 1 (pages A): the search page kit and the data board, drawn by src/ui/pages/seo.tsx (loaded here so this
    // shared file keeps its imports)
    case 'seoCars': case 'trust': case 'prices': case 'board': case 'compare': {
      const { SeoBlock } = require('./pages/seo') as typeof import('./pages/seo');
      return <SeoBlock b={b} />;
    }
    // ---- end group A
    // ---- group B blocks
    case 'b-buttons':
    case 'b-head':
    case 'b-trust':
    case 'b-tiles':
    case 'b-prices':
    case 'b-stats':
    case 'b-box':
    case 'b-photo':
    case 'b-depth':
    case 'b-promo':
    case 'b-form':
    case 'b-cards':
    case 'b-gift':
      return <PagesB b={b} />;
    // ---- end group B
  }
}

const s = StyleSheet.create({
  pill: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: color.field, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  pillT: { fontFamily: font.medium, fontSize: 14, color: color.ink },
  screen: { flex: 1, backgroundColor: GROUPED_BG },
  head: { paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: space.xl, backgroundColor: GROUPED_BG, overflow: 'hidden' },
  link: { color: color.red },
  goLink: { minHeight: 44, justifyContent: 'center' },
  plainLink: { minHeight: 44, justifyContent: 'center' },
  listLink: { minHeight: 44, justifyContent: 'center', paddingVertical: space.sm },
  listLinkLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  faq: { ...RAISED, marginHorizontal: EDGE, paddingHorizontal: 14 },
  faqItem: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  faqQ: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.md },
  facts: { ...RAISED, marginHorizontal: EDGE, marginVertical: GAP, paddingHorizontal: 14, paddingVertical: 6 },
  tiles: { ...RAISED, marginHorizontal: EDGE, marginVertical: GAP, padding: 6, flexDirection: 'row', flexWrap: 'wrap' },
  tile: { minWidth: '50%', flexGrow: 1, width: '50%', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 },
  factRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  tRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, paddingVertical: space.md },
  tHead: { borderBottomWidth: 2, borderBottomColor: color.ink, paddingVertical: space.sm },
  tCell: { paddingRight: space.md, flexShrink: 1 },
  step: { flexDirection: 'row', gap: space.md, marginBottom: space.lg },
  stepN: { width: 32, height: 32, borderRadius: 16, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  stepDetail: { marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.field },
  chip: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, justifyContent: 'center' },
  cta: { marginHorizontal: space.lg, marginTop: space.xl, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.red, gap: space.sm },
  band: { marginTop: 28, marginHorizontal: EDGE, borderRadius: radius.lg, overflow: 'hidden' },
  bandPhoto: { width: '100%', aspectRatio: 16 / 10 },
  empty: { ...RAISED, padding: space.lg },
  two: { borderTopWidth: 2, borderTopColor: color.ink, paddingVertical: space.md, marginBottom: space.sm },
  sticky: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm, backgroundColor: color.white, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, ...shadow },
  input: { minHeight: 48, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.md, paddingHorizontal: space.md, fontFamily: font.text, fontSize: 16, color: color.ink, backgroundColor: color.white }
});
