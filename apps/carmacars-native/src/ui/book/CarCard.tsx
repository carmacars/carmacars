import { useKiosk } from '@/ui/kiosk/context';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, FlatList, Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Canvas, Image as SkImage, Mask, useImage } from '@shopify/react-native-skia';
import { useApp } from '@/app-state';
import { DRIVE_MS } from '@/shared';
import type { CardCar, PhotoFit } from '@/logic/book/web';
import { money } from '@/logic/format';
import { FLEET } from '@/logic/book/web';
import { color, font, radius, shadow, space, textSize, type } from '@/theme';
import { Appear, useReducedMotion } from '@/ui/kit';
import { Icon, type IconName } from '@/ui/icons';
import { RAISED } from '@/ui/look';
import { CarPhoto } from '@/ui/car-photo';
import { PhotoMark } from '@/ui/PhotoMark';
import { useCarList } from './lists';
import { img } from './img';
import { onLoopDrag } from '@/ui/loopPaging';
import { CAR_DRIVE as D } from '@/shared';
import { PlainPressable } from '@/touch';

// The website's car card (components/CarCard.tsx, R50 and REQ-823) drawn natively: a 3:2 photo that swipes through the
// car's studio photos with dots under it, the name and price in the display face, the spec line, Save, and the badges.
// A tap sinks the card, then only the car (its matte over the empty studio, REQ-1032) drives off toward where it faces as the car page opens (the website's
// drive-off, DRIVE_MS from the website's model, under a second (REQ-1032); Dec 11: the page opens once the car has driven out, never before, as the owner saw the page jump in
// while the car was still there). With Reduce Motion on, the card simply opens.
const W = FLEET.card;
const DRIVE_NAV_MS = DRIVE_MS + 80; const DRIVE_RESET_MS = 1600;
type Slide = { url: string; alt: string; fit?: PhotoFit | null };
const photoCache = new Map<string, Promise<Slide[]>>();

export function CarCard({ c, index = 0, onOpen, price, unit, booked = false, row = false, testID }: {
  c: CardCar; index?: number; onOpen: () => void; price?: string; unit?: string; booked?: boolean; testID?: string;
  /** the fleet list on a phone (/cars, pages.css #fleet-grid under 40rem): the photo on the left, the words on the right */
  row?: boolean;
}) {
  const { api } = useApp();
  const reduce = useReducedMotion();
  const saved = useCarList('saved');
  const isSaved = saved.list.includes(c.slug);
  const [width, setWidth] = useState(0);
  const [slides, setSlides] = useState<Slide[]>(c.cover ? [{ url: c.cover.url, alt: c.cover.alt, fit: c.cover.fit }] : []);
  const [at, setAt] = useState(0);
  const strip = useRef<FlatList>(null);
  const scale = useRef(new Animated.Value(1)).current;
  const drive = useRef(new Animated.Value(0)).current;
  const busy = useRef(false);
  const [armed, setArmed] = useState(false);
  const cutReady = useRef(false);
  const [cut, setCut] = useState(false);
  const setReady = useCallback((r: boolean) => { cutReady.current = r; }, []);
  const [dir, setDir] = useState(1);
  const n = c.photos;
  // the card's other photos load once it is about to be swiped (as the website fills its slides on intent)
  const more = () => {
    if (n < 2 || slides.length > 1) return;
    if (!photoCache.has(c.slug)) photoCache.set(c.slug, api.call('book.photos', { params: { slug: c.slug } }).then((r) => (r.ok ? r.data : [])));
    void photoCache.get(c.slug)!.then((list) => setSlides((s) => [...s.slice(0, 1), ...list.slice(0, n - 1)]));
  };
  // REQ-1252 (the owner, Dec 16: "the car drive off from the cutout sometimes has the entire image move ... if u go back and then click it again, the cutoff moves"):
  // only the cutout ever moves. Never the whole photo (a card with no cutout, or one that is not loaded in time, just opens),
  // and the drive is put back at once whenever the screen is left or comes back, so a second tap starts from the same place.
  const kiosk = useKiosk();
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const reset = useCallback(() => {
    timers.current.forEach(clearTimeout); timers.current = [];
    drive.stopAnimation(); drive.setValue(0); busy.current = false; setCut(false);
  }, [drive]);
  useFocusEffect(useCallback(() => { reset(); return reset; }, [reset]));
  useEffect(() => { if (c.cover?.matte) void Image.prefetch([img(c.cover.url), img(c.cover.matte.url), img(c.cover.matte.plate)]).catch(() => undefined); }, [c.cover?.url, c.cover?.matte]);
  const open = () => {
    if (busy.current) return;
    if (reduce || !c.cover || c.cover.sample || c.cover.placeholder || !c.cover.matte) { onOpen(); return; }
    busy.current = true;
    const dir = c.cover.facing === 'right' ? 1 : -1;
    let opened = false;
    const go = () => { if (opened) return; opened = true; onOpen(); };
    const start = () => {
      setCut(true); setDir(dir);
      // the site's keyframes (tokens CAR_DRIVE): the roll back to 18% on cubic-bezier(0.3, 0, 0.4, 1), then away on (0.6, 0, 0.9, 0.5)
      Animated.sequence([
        Animated.timing(drive, { toValue: D.at, duration: DRIVE_MS * D.at, easing: Easing.bezier(0.3, 0, 0.4, 1), useNativeDriver: true }),
        Animated.timing(drive, { toValue: 1, duration: DRIVE_MS * (1 - D.at), easing: Easing.bezier(0.6, 0, 0.9, 0.5), useNativeDriver: true })
      ]).start(go);
      timers.current.push(setTimeout(go, DRIVE_NAV_MS));
      timers.current.push(setTimeout(reset, DRIVE_RESET_MS));
    };
    // the cutout may still be decoding on the first tap: wait for it a moment, then open without moving anything
    let waited = 0;
    const wait = () => {
      if (cutReady.current) { start(); return; }
      if (waited >= 400) { reset(); go(); return; }
      waited += 40; timers.current.push(setTimeout(wait, 40));
    };
    wait();
  };
  const sink = (v: number) => { if (!reduce) Animated.spring(scale, { toValue: v, speed: 40, bounciness: 0, useNativeDriver: true }).start(); };
  const name = `${c.make} ${c.model}`;
  const specList = [c.class_text, c.seats ? `${c.seats} seats` : null, c.transmission, c.fuel_label].filter(Boolean) as string[];
  // the phone list hides the fourth spec, as the website's does
  const specs = row ? specList.slice(0, 3) : specList;
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  // dir 1: the car faces right and drives right (the site's --dir is the other sign)
  const w = width || 400;
  const tx = drive.interpolate({ inputRange: [0, D.at, 1], outputRange: [0, -dir * D.back * w, dir * D.out * w] });

  const line = <Text style={[type.small, { marginTop: 2 }]}>{[[c.year, c.trim].filter(Boolean).join(' '), c.car_code ? W.code(c.car_code).replace(/^ · /, '') : ''].filter(Boolean).join(' · ')}</Text>;
  const cost = (
    <View style={row ? { flexDirection: 'row', alignItems: 'baseline', gap: space.xs, marginTop: space.sm, flexWrap: 'wrap' } : { alignItems: 'flex-end' }}>
      <Text style={[type.h2, { fontVariant: ['tabular-nums'] }, row ? { fontSize: 20, lineHeight: 24 } : { fontSize: textSize.d3, lineHeight: 26 }]}>{price ?? money(c.daily_rate_cents)}</Text>
      <Text style={type.small}>{unit ?? W.aDay}</Text>
    </View>);
  return (
    <Appear delay={Math.min(index, 6) * 40}>
      <Animated.View style={[row ? s.row : s.card, booked && { opacity: 0.6 }, { transform: [{ scale }] }]} testID={testID ?? `car-${c.slug}`}>
        <View style={row ? s.rowMedia : s.media} onLayout={onLayout}>
          {width > 0 && slides.length ? (
            <FlatList ref={strip} data={slides} horizontal pagingEnabled getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} onScrollEndDrag={onLoopDrag(slides.length, (i) => { strip.current?.scrollToIndex({ index: i }); setAt(i); })} showsHorizontalScrollIndicator={false} keyExtractor={(p, i) => `${i}-${p.url}`}
              onScrollBeginDrag={more} onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))} scrollEnabled={n > 1}
              accessibilityLabel={n > 1 ? `Photos of the ${name}: ${n}. Swipe to see the next one.` : undefined}
              renderItem={({ item, index: i }) => (
                <PlainPressable onPress={open} onPressIn={() => { setArmed(true); sink(0.985); }} onPressOut={() => sink(1)} accessibilityRole="link" accessibilityLabel={`${name}, ${price ?? money(c.daily_rate_cents)} ${unit ?? W.aDay}`}>
                  <View style={{ width, aspectRatio: 3 / 2, overflow: 'hidden' }}>
                    <CarPhoto uri={img(item.url)} style={[StyleSheet.absoluteFill, { transform: fitMoves(item.fit, width) }]} transition={150} accessibilityIgnoresInvertColors />
                  </View>
                </PlainPressable>
              )} />
          ) : <CarPhoto alt={width > 0 ? c.cover?.alt : undefined} style={{ aspectRatio: 3 / 2 }} />}
          {width > 0 && armed && !reduce && c.cover?.matte ? <CutDrive render={c.cover.url} matte={c.cover.matte} fit={c.cover.fit} width={width} ratio={2 / 3} tx={tx} show={cut} onReady={setReady} /> : null}
          {width > 0 && c.studio?.length ? <StudioTurn photos={c.studio} width={width} reduce={reduce} /> : null}
          {width > 0 && slides.length ? <PhotoMark /> : null}
          {n > 1 ? <View style={s.dots} pointerEvents="none">{Array.from({ length: n }, (_, i) => <View key={i} style={[s.dot, i === at && s.dotOn]} />)}</View> : null}
          {c.cover?.sample && !c.cover.placeholder ? <Text numberOfLines={1} style={s.caption}>{W.repPhoto}</Text> : null}
          {c.cover?.placeholder ? <Text style={s.caption}>{W.soon}</Text> : null}
          {c.is_sample ? <Text style={[s.flag, { left: space.sm }]}>{W.example}</Text> : null}
          {/* Save on the photo's corner, a round heart (Dec 12: "make them side by side or something"; under the words it
              made each car tall) */}
          {!c.is_sample && !kiosk ? (
            <Pressable accessibilityRole="button" accessibilityState={{ selected: isSaved }} accessibilityLabel={`${isSaved ? W.saved : W.save} ${name}`} hitSlop={6}
              onPress={() => { if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => undefined); void saved.flip(c.slug); }} style={s.save} testID={`save-${c.slug}`}>
              <Icon name={isSaved ? 'heartOn' : 'heart'} tint={isSaved ? color.red : color.ink} size={22} />
            </Pressable>
          ) : null}
          {booked ? <Text style={[s.flag, { left: space.sm, backgroundColor: color.ink }]}>{W.booked}</Text> : c.hot && !c.is_sample ? <Text style={[s.flag, { left: space.sm, backgroundColor: color.red }]}>{W.hot}</Text> : null}
        </View>
        <View style={row ? { flex: 1 } : undefined}>
        <PlainPressable onPress={open} onPressIn={() => sink(0.985)} onPressOut={() => sink(1)} accessibilityRole="link" accessibilityLabel={name} style={row ? { gap: 3 } : { padding: 14, paddingBottom: 6 }}>
          {row ? <Text style={[type.h3, { fontSize: textSize.d4, lineHeight: 22 }]} numberOfLines={2}>{c.make} <Text style={{ fontFamily: font.displaySemi }}>{c.model}</Text></Text> : (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 170, minWidth: 0 }}><Text style={[type.h3, { fontSize: textSize.d4, lineHeight: 24 }]} numberOfLines={2}>{c.make} <Text style={{ fontFamily: font.displaySemi }}>{c.model}</Text></Text>{line}</View>
              {cost}
            </View>)}
          {row ? line : null}
          {c.insurance_included ? <Text style={[type.small, { color: color.ok, fontFamily: font.semi, marginTop: space.xs }]}>{W.perk(c.no_credit_card)}</Text> : null}
          {row ? cost : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: row ? space.xs : 10 }}>{specs.map((x) => row ? <Text key={x} style={type.small}>{x}</Text> : <View key={x} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Icon name={specIcon(x)} size={16} tint={color.groupedText} /><Text style={type.small}>{x}</Text></View>)}</View>
        </PlainPressable>
        {row ? null : <View style={{ height: space.sm }} />}
        </View>
      </Animated.View>
    </Appear>
  );
}

/** REQ-1032 (the owner, Dec 7: "only the cut out moves and it drives off"): the empty studio stays, and only the car (the render's
 *  matte over the photo, drawn by Skia) travels with the card's drive value. Shown only while the drive plays and once both
 *  pictures have loaded; before that the whole photo drives, as before. */
function CutDrive({ render, matte, fit, width, ratio, tx, show, onReady }: { render: string; matte: { url: string; plate: string }; fit?: PhotoFit | null; width: number; ratio: number; tx: Animated.AnimatedInterpolation<number>; show: boolean; onReady: (r: boolean) => void }) {
  const car = useImage(img(render));
  const mask = useImage(img(matte.url));
  const height = width * ratio;
  const ok = !!car && !!mask;
  useEffect(() => { onReady(ok); return () => onReady(false); }, [ok, onReady]);
  if (!ok) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { opacity: show ? 1 : 0 }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="card-drive">
      <Image source={{ uri: img(matte.plate) }} style={[StyleSheet.absoluteFill, { transform: fitMoves(fit, width) }]} contentFit="cover" />
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: tx }, ...fitMoves(fit, width)] }]}>
        <Canvas style={{ width, height }}>
          <Mask mode="alpha" mask={<SkImage image={mask} x={0} y={0} width={width} height={height} fit="fill" />}>
            <SkImage image={car} x={0} y={0} width={width} height={height} fit="cover" />
          </Mask>
        </Canvas>
      </Animated.View>
    </View>
  );
}

/** The website's fit of a photo (lib/car-fit.ts, REQ-1425): every car stands at one size and place, so the cards look like one set. */
const fitMoves = (f: PhotoFit | null | undefined, width: number) => (f ? [{ translateX: f.tx * width }, { translateY: f.ty * width / 1.5 }, { scaleX: f.mirror ? -f.s : f.s }, { scaleY: f.s }] : []);

/** The website's StudioTurn (components/Picture.tsx, lib/studio-covers.ts): real cars' studio covers in turn over a sample
 *  photo, each 5 seconds with a 1-second cross-fade, the room (plate) once under them; each car at the sample car's size and
 *  place (lib/car-fit.ts). One clock on the native driver; with Reduce Motion the first one only, still. */
const STEP = 5000, FADE = 1000;
type Studio = CardCar['studio'][number];
function StudioTurn({ photos, width, reduce }: { photos: Studio[]; width: number; reduce: boolean }) {
  const n = photos.length;
  const cycle = n * STEP;
  const clock = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce || n < 2) return;
    clock.setValue(0);
    const loop = Animated.loop(Animated.timing(clock, { toValue: cycle, duration: cycle, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [clock, cycle, n, reduce]);
  const plate = photos.find((p) => p.plate)?.plate;
  // photo i fades in at i * 5 s - 1 s (the first one is in at the start), stays 4 s, fades out as the next one comes in
  const opacity = (i: number) => {
    if (reduce || n < 2) return i === 0 ? 1 : 0;
    const start = (i * STEP - FADE + cycle) % cycle;
    return Animated.modulo(Animated.add(clock, cycle - start), cycle).interpolate({ inputRange: [0, FADE, STEP, STEP + FADE, cycle], outputRange: [0, 1, 1, 0, 0] });
  };
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="card-studio">
      {plate ? <Image source={{ uri: img(plate) }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      {photos.map((p, i) => (
        <Animated.View key={p.url} style={[StyleSheet.absoluteFill, { opacity: opacity(i), transform: fitMoves(p.fit, width) }]}>
          <Image source={{ uri: img(p.url) }} style={StyleSheet.absoluteFill} contentFit="cover" />
        </Animated.View>))}
    </View>
  );
}

/** The icon of a car's short fact, read from its words. */
export const specIcon = (x: string): IconName => (/seat/i.test(x) ? 'seat' : /auto|manual|speed|gear/i.test(x) ? 'gearbox' : /electric|hybrid/i.test(x) ? 'bolt' : /gas|diesel|fuel|premium/i.test(x) && !/,/.test(x) && !/sedan|suv/i.test(x) ? 'fuel' : /km/i.test(x) ? 'speed' : 'car');

const s = StyleSheet.create({
  card: { ...RAISED, marginBottom: 14, overflow: 'hidden' },
  media: { backgroundColor: color.field, overflow: 'hidden', borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  row: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start', paddingVertical: space.lg, borderBottomWidth: 1, borderBottomColor: color.line, backgroundColor: color.white },
  rowMedia: { width: '42%', backgroundColor: color.field, overflow: 'hidden', borderRadius: radius.sm },
  dots: { position: 'absolute', bottom: space.sm, alignSelf: 'center', flexDirection: 'row', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.white, opacity: 0.55 },
  dotOn: { opacity: 1, width: 14 },
  // a small tag in the corner, as the site's (Dec 12: at body size it covered half the photo)
  caption: { position: 'absolute', bottom: space.xs, left: space.xs, maxWidth: '90%', fontFamily: font.semi, fontSize: 11, lineHeight: 14, color: color.white, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.badge, overflow: 'hidden' },
  flag: { position: 'absolute', top: space.sm, ...type.label, color: color.white, backgroundColor: color.black, paddingHorizontal: space.sm, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden' },
  save: { position: 'absolute', top: space.sm, right: space.sm, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.94)', ...shadow }
});
