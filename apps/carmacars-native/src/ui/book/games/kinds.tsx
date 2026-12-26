import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { coinFlip, cupSwaps, deck, dieFace, handValue, jarCookies, jarRound, jarVerdict, MYSTERY_BOXES, packCards, plinkoPath, plinkoSlots, PUMP_TARGET, pumpCents, pumpEnd, pumpMoney, settle, shortScale, slotStops,
  slotStrip, tearProgress, TORN, wheelSlices, wheelStop, type CoinSide, type GameKind, type HandResult, type PrizeWord, type PumpKnots } from '@/logic/book/web';
import { useNoSwipeBack } from '@/ui/no-swipe-back';
import { color, font, radius, space, type } from '@/theme';
import { Button } from '@/ui/kit';

// The twelve discount games of the website (web/src/features/games/games/*.tsx and games.css), drawn natively. The
// database has already drawn the prize: each game only shows it, then calls onReveal (the pump alone is a game of skill,
// read by the server). Motion runs on the native driver; with Reduce Motion each game lands at once, as on the site.
// Each game's lines are the website's words (the game files hold them).
export type Prize = PrizeWord & { min_days: number | null; rare?: boolean };
export interface PumpApi { go: () => Promise<PumpKnots | null>; stop: (ms: number) => Promise<{ cents: number; won: boolean } | null> }
export interface GameProps { prize: Prize; prizes: PrizeWord[]; reduced: boolean; onReveal: () => void; pump?: PumpApi; onLose?: (cents: number) => void }

/** The game art's own colours (games.css): the site's red, black and white, and the few colours of the props. */
const ART = { red: color.red, redDark: color.redPressed, black: color.black, white: color.white, felt: '#0f5132', silver: color.quiet, silverLight: color.line, meter: '#7dff9b', meterWon: '#ffd23f',
  meterLost: '#ff8a8f', meterBack: '#111111', tails: '#2a2a2a', glass: 'rgba(230,240,255,0.6)', back: '#a30d15' } as const;
const tap = () => { void Haptics.selectionAsync().catch(() => undefined); };
const thud = () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); };
function useTimers() {
  const t = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  useEffect(() => () => t.current.forEach(clearTimeout), []);
  return (f: () => void, ms: number) => { t.current.push(setTimeout(f, ms)); };
}
const timing = (v: Animated.Value, toValue: number, duration: number, easing: (x: number) => number = Easing.out(Easing.cubic)) => Animated.timing(v, { toValue, duration, easing, useNativeDriver: true });

function Stage({ children }: { children: ReactNode }) { return <View style={s.stage}>{children}</View>; }
/** The line under a game (.ccg-live): what happens now, the prize in red. */
function Live({ children, testID }: { children: ReactNode; testID?: string }) {
  return <Text style={s.live} accessibilityLiveRegion="polite" testID={testID}>{children}</Text>;
}
const B = ({ children }: { children: ReactNode }) => <Text style={{ color: color.red }}>{children}</Text>;

// ---------------------------------------------------------------- spin the wheel
export function Wheel({ prize, prizes, reduced, onReveal }: GameProps) {
  const slices = useMemo(() => wheelSlices(prizes), [prizes]);
  const turn = useRef(new Animated.Value(0)).current;
  const [state, setState] = useState<'idle' | 'spinning' | 'done'>('idle');
  const later = useTimers();
  const size = 360 / slices.length;
  const finish = () => { setState('done'); thud(); later(onReveal, reduced ? 600 : 1500); };
  const spin = () => {
    if (state !== 'idle') return;
    const { degrees } = wheelStop(slices, prize.key, Math.random);
    setState('spinning');
    if (reduced) { turn.setValue(degrees); later(finish, 50); return; }
    timing(turn, degrees, 5000, Easing.bezier(0.12, 0.6, 0.1, 1)).start(() => finish());
  };
  const arc = (i: number) => {
    const a0 = ((i * size - 90) * Math.PI) / 180, a1 = (((i + 1) * size - 90) * Math.PI) / 180;
    return `M100,100 L${100 + 96 * Math.cos(a0)},${100 + 96 * Math.sin(a0)} A96,96 0 0,1 ${100 + 96 * Math.cos(a1)},${100 + 96 * Math.sin(a1)} Z`;
  };
  const rotate = turn.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'], extrapolate: 'extend' });
  return (
    <Stage>
      <View style={{ width: 240, height: 240 }} accessibilityRole="image" accessibilityLabel={`A prize wheel with ${slices.length} slices: ${[...new Set(slices.map((x) => x.label))].join(', ')}`}>
        <Animated.View style={{ width: 240, height: 240, transform: [{ rotate }] }}>
          <Svg viewBox="0 0 200 200" width={240} height={240}>
            <Circle cx={100} cy={100} r={99} fill={ART.black} />
            {slices.map((x, i) => {
              const fill = x.key === slices[0]!.key ? (i % 4 === 0 ? ART.black : ART.white) : ART.red;
              const mid = i * size + size / 2;
              return (
                <G key={i}>
                  <Path d={arc(i)} fill={fill} stroke={ART.black} strokeWidth={1} />
                  <SvgText x={100} y={30} rotation={mid} origin="100,100" textAnchor="middle" fontSize={13 * shortScale(x.short)} fontWeight="800" fontFamily={font.displayHeavy}
                    fill={fill === ART.white ? ART.black : ART.white}>{x.short}</SvgText>
                </G>);
            })}
            <Circle cx={100} cy={100} r={16} fill={ART.white} stroke={ART.black} strokeWidth={3} />
          </Svg>
        </Animated.View>
        <View style={s.pin} />
      </View>
      <Live>{state === 'spinning' ? 'Spinning...' : state === 'done' ? <>It stopped on <B>{prize.label}</B></> : ''}</Live>
      <Button label="Spin the wheel" onPress={spin} disabled={state !== 'idle'} style={s.play} testID="game-action" />
    </Stage>
  );
}

// ---------------------------------------------------------------- scratch to reveal
const COLS = 10, ROWS_S = 5;
export function Scratch({ prize, reduced, onReveal }: GameProps) {
  const [gone, setGone] = useState(false);
  const [off, setOff] = useState<Set<number>>(() => new Set());
  const box = useRef({ w: 1, h: 1 });
  const shown = useRef(false);
  const fade = useRef(new Animated.Value(1)).current;
  const later = useTimers();
  const reveal = () => {
    if (shown.current) return;
    shown.current = true; setGone(true); thud();
    if (reduced) fade.setValue(0); else timing(fade, 0, 300).start();
    later(onReveal, reduced ? 600 : 1400);
  };
  const rub = (x: number, y: number) => {
    if (shown.current) return;
    const cw = box.current.w / COLS, ch = box.current.h / ROWS_S;
    setOff((prev) => {
      const next = new Set(prev);
      for (let r = 0; r < ROWS_S; r++) for (let c = 0; c < COLS; c++) {
        const dx = (c + 0.5) * cw - x, dy = (r + 0.5) * ch - y;
        if (dx * dx + dy * dy < (18 + Math.max(cw, ch) / 2) ** 2) next.add(r * COLS + c);
      }
      if (next.size !== prev.size && next.size / (COLS * ROWS_S) > 0.45) setTimeout(reveal, 0);
      return next;
    });
  };
  useNoSwipeBack();
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => rub(e.nativeEvent.locationX, e.nativeEvent.locationY),
    onPanResponderMove: (e) => rub(e.nativeEvent.locationX, e.nativeEvent.locationY)
  })).current;
  return (
    <Stage>
      <View style={s.scratch} onLayout={(e: LayoutChangeEvent) => { box.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }; }}>
        <View style={{ alignItems: 'center' }} accessibilityElementsHidden={!gone}>
          <Text style={s.scratchPrize}>{prize.short}</Text>
          <Text style={[type.label, { color: ART.white }]}>{prize.replay ? 'one more game' : prize.note ?? 'off your rental'}</Text>
        </View>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]} pointerEvents={gone ? 'none' : 'auto'} {...pan.panHandlers} accessibilityElementsHidden>
          <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', flexWrap: 'wrap' }]} pointerEvents="none">
            {Array.from({ length: COLS * ROWS_S }, (_, i) => <View key={i} style={{ width: `${99.9 / COLS}%`, height: `${100 / ROWS_S}%`, backgroundColor: off.has(i) ? 'transparent' : (i + Math.floor(i / COLS)) % 2 ? ART.silver : ART.silverLight }} />)}
          </View>
          {off.size === 0 ? <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]} pointerEvents="none"><Text style={[type.body, { fontFamily: font.display, color: color.body }]}>Scratch here</Text></View> : null}
        </Animated.View>
      </View>
      <Live>{gone ? <>You uncovered <B>{prize.label}</B></> : 'Scratch the silver layer to see your prize.'}</Live>
      <Button label="Reveal it for me" variant="outline" onPress={reveal} disabled={gone} hint={gone ? 'Already revealed' : undefined} style={s.play} testID="game-action" />
    </Stage>
  );
}

// ---------------------------------------------------------------- blackjack
const SUITS = ['♠', '♥', '♦', '♣'];
const RANK = (c: number) => (c === 1 ? 'A' : c === 11 ? 'J' : c === 12 ? 'Q' : c === 13 ? 'K' : String(c));
const NAME = (c: number) => (c === 1 ? 'ace' : c === 11 ? 'jack' : c === 12 ? 'queen' : c === 13 ? 'king' : String(c));
const HAND: Record<HandResult, string> = { blackjack: 'Blackjack! You beat the dealer.', win: 'You beat the dealer.', push: 'A tie with the dealer.', lose: 'The dealer wins this one.', bust: 'Over 21. The dealer wins this one.' };
function PlayingCard({ c, i, down, reduced }: { c: number; i: number; down?: boolean; reduced: boolean }) {
  const deal = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => { if (!reduced) timing(deal, 1, 220).start(); }, [deal, reduced]);
  const suit = SUITS[(c + i) % 4]!;
  const red = suit === '♥' || suit === '♦';
  const style = { opacity: deal, transform: [{ translateY: deal.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] }) }, { rotate: deal.interpolate({ inputRange: [0, 1], outputRange: ['-6deg', '0deg'] }) }] };
  return down ? <Animated.View style={[s.card, { backgroundColor: ART.red, borderWidth: 3, borderColor: ART.back }, style]} accessibilityRole="image" accessibilityLabel="A card face down" />
    : <Animated.View style={[s.card, style]} accessibilityRole="image" accessibilityLabel={NAME(c)}><Text style={[s.cardT, red && { color: ART.red }]}>{RANK(c)}{suit}</Text></Animated.View>;
}
export function Blackjack({ prize, reduced, onReveal }: GameProps) {
  const cards = useMemo(() => deck(Math.random), []);
  const next = useRef(4);
  const draw = () => cards[next.current++ % 52]!;
  const [player, setPlayer] = useState<number[]>(() => [cards[0]!, cards[2]!]);
  const [dealer, setDealer] = useState<number[]>(() => [cards[1]!, cards[3]!]);
  const [result, setResult] = useState<HandResult | null>(null);
  const finish = (hand: number[]) => { const r = settle(hand, dealer, draw); setDealer(r.dealer); setResult(r.result); thud(); };
  const hit = () => { const h = [...player, draw()]; setPlayer(h); if (handValue(h) >= 21) finish(h); };
  const pv = handValue(player);
  return (
    <Stage>
      <View style={s.table}>
        <Text style={s.hand}>Dealer{result ? `: ${handValue(dealer)}` : ''}</Text>
        <View style={s.cards}>{dealer.map((c, i) => <PlayingCard key={i} c={c} i={i + 1} down={!result && i === 1} reduced={reduced} />)}</View>
        <Text style={s.hand}>You: {pv}</Text>
        <View style={s.cards}>{player.map((c, i) => <PlayingCard key={i} c={c} i={i} reduced={reduced} />)}</View>
      </View>
      <Live>{result ? <>{HAND[result]} You still win <B>{prize.label}</B>.</> : `You have ${pv}. Hit for another card or stand.`}</Live>
      {!result ? (
        <View style={s.row}>
          <Button label="Hit" variant="outline" onPress={hit} style={{ flex: 1 }} testID="game-hit" />
          <Button label="Stand" onPress={() => finish(player)} style={{ flex: 1 }} testID="game-action" />
        </View>) : <Button label="Claim your prize" onPress={onReveal} style={s.play} testID="game-next" />}
    </Stage>
  );
}

// ---------------------------------------------------------------- find the ball
export function Cups({ prize, reduced, onReveal }: GameProps) {
  const [w, setW] = useState(0);
  const [place, setPlace] = useState([0, 1, 2]);
  const [phase, setPhase] = useState<'show' | 'shuffling' | 'pick' | 'done'>('show');
  const [picked, setPicked] = useState<number | null>(null);
  const xs = useRef([0, 1, 2].map((i) => new Animated.Value(i))).current;
  const lifts = useRef([0, 1, 2].map((i) => new Animated.Value(i === 1 ? 1 : 0))).current;
  const later = useTimers();
  useEffect(() => { place.forEach((p, cup) => (reduced ? xs[cup]!.setValue(p) : timing(xs[cup]!, p, 300, Easing.inOut(Easing.cubic)).start())); }, [place, reduced, xs]);
  const lift = (cup: number, up: boolean) => (reduced ? lifts[cup]!.setValue(up ? 1 : 0) : timing(lifts[cup]!, up ? 1 : 0, 300).start());
  const shuffle = () => {
    const swaps = cupSwaps(Math.random);
    setPhase('shuffling'); lift(1, false);
    const swap = (p: number[], [a, b]: [number, number]) => p.map((x) => (x === a ? b : x === b ? a : x));
    if (reduced) { setPlace(swaps.reduce(swap, [0, 1, 2])); setPhase('pick'); return; }
    swaps.forEach((sw, i) => later(() => { setPlace((p) => swap(p, sw)); tap(); }, 400 + i * 400));
    later(() => setPhase('pick'), 400 + swaps.length * 400 + 200);
  };
  const pick = (cup: number) => {
    if (phase !== 'pick') return;
    setPicked(cup); setPhase('done'); lift(cup, true); thud();
    later(onReveal, reduced ? 700 : 1600);
  };
  const cw = w * 0.3;
  return (
    <Stage>
      <View style={{ width: '100%', maxWidth: 300, height: 150 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 ? [0, 1, 2].map((cup) => {
          const showBall = (cup === 1 && phase === 'show') || picked === cup;
          return (
            <Animated.View key={cup} style={{ position: 'absolute', bottom: 10, left: 0, width: cw, height: 110, transform: [{ translateX: xs[cup]!.interpolate({ inputRange: [0, 2], outputRange: [0, cw * 2 * 1.1667] }) }] }}>
              <Pressable style={{ flex: 1 }} disabled={phase !== 'pick'} onPress={() => pick(cup)} accessibilityRole="button" accessibilityLabel={`Cup ${place[cup]! + 1} of 3`}
                accessibilityHint={phase !== 'pick' ? 'Wait for the cups to stop' : undefined} testID={`game-cup-${place[cup]! + 1}`}>
                {showBall ? <View style={[s.ball, { left: cw / 2 - 15 }]} /> : null}
                {picked === cup ? <Text style={[s.cupPrize, { width: cw }]}>{prize.short}</Text> : null}
                <Animated.View style={{ position: 'absolute', bottom: 0, left: 0, transform: [{ translateY: lifts[cup]!.interpolate({ inputRange: [0, 1], outputRange: [0, -70] }) }] }}>
                  <View style={{ width: cw * 0.64, height: 0, borderBottomWidth: 110, borderBottomColor: ART.red, borderLeftWidth: cw * 0.18, borderRightWidth: cw * 0.18, borderLeftColor: 'transparent', borderRightColor: 'transparent' }} />
                </Animated.View>
              </Pressable>
            </Animated.View>);
        }) : null}
      </View>
      <Live>{phase === 'show' ? 'The ball is under the middle cup.' : phase === 'shuffling' ? 'Shuffling...' : phase === 'pick' ? 'Pick a cup.' : <>You found <B>{prize.label}</B></>}</Live>
      {phase === 'show' ? <Button label="Shuffle the cups" onPress={shuffle} style={s.play} testID="game-action" /> : null}
    </Stage>
  );
}

// ---------------------------------------------------------------- drop to win (Plinko)
const P_ROWS = 8, PW = 300, TOP = 26, GAP = 26, DX = PW / (P_ROWS + 2);
export function Plinko({ prize, prizes, reduced, onReveal }: GameProps) {
  const slots = useMemo(() => plinkoSlots(prizes, P_ROWS), [prizes]);
  const [w, setW] = useState(0);
  const [path, setPath] = useState<{ slot: number; moves: boolean[] } | null>(null);
  const [done, setDone] = useState(false);
  const disc = useRef(new Animated.ValueXY({ x: PW / 2, y: 8 })).current;
  const later = useTimers();
  const H = TOP + GAP * (P_ROWS + 1) + 40;
  const k = w / PW;
  const at = (p: { moves: boolean[] }, n: number) => {
    const rights = p.moves.slice(0, n).filter(Boolean).length;
    return { x: PW / 2 + (rights - n / 2) * DX, y: TOP + GAP * n + (n === P_ROWS ? 18 : 0) };
  };
  const drop = () => {
    if (path) return;
    const p = plinkoPath(slots, prize.key, Math.random);
    setPath(p);
    if (reduced) { disc.setValue(at(p, P_ROWS)); setDone(true); later(onReveal, 700); return; }
    for (let i = 0; i <= P_ROWS; i++) later(() => {
      Animated.timing(disc, { toValue: at(p, i), duration: 210, easing: Easing.bezier(0.4, 0, 0.6, 1), useNativeDriver: true }).start();
      if (i > 0) tap();
      if (i === P_ROWS) { setDone(true); thud(); }
    }, 120 + i * 230);
    later(onReveal, 120 + P_ROWS * 230 + 1500);
  };
  return (
    <Stage>
      <View style={{ width: '100%', maxWidth: 300 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}
        accessibilityRole="image" accessibilityLabel={`A Plinko board with ${slots.length} prize slots: ${slots.map((x) => x.short).join(', ')}`}>
        {w > 0 ? (<>
          <Svg viewBox={`0 0 ${PW} ${H}`} width={w} height={H * k}>
            <Rect width={PW} height={H} rx={14} fill={ART.black} />
            {Array.from({ length: P_ROWS }, (_, r) => Array.from({ length: r + 3 }, (_, j) => (
              <Circle key={`${r}-${j}`} cx={PW / 2 + (j - (r + 2) / 2) * DX} cy={TOP + GAP * r + GAP / 2} r={3.2} fill={ART.white} opacity={0.85} />)))}
            {slots.map((x, i) => {
              const cx = PW / 2 + (i - P_ROWS / 2) * DX;
              const hit = done && path?.slot === i;
              return (
                <G key={i}>
                  <Rect x={cx - DX / 2 + 2} y={H - 40} width={DX - 4} height={32} rx={5} fill={hit ? ART.white : i === Math.floor(P_ROWS / 2) ? ART.red : ART.tails} />
                  <SvgText x={cx} y={H - 19} textAnchor="middle" fontSize={10.5 * shortScale(x.short)} fontWeight="800" fontFamily={font.displayHeavy} fill={hit ? ART.red : ART.white}>{x.short}</SvgText>
                </G>);
            })}
          </Svg>
          <Animated.View pointerEvents="none" style={[s.disc, { transform: [{ translateX: Animated.multiply(disc.x, k) }, { translateY: Animated.multiply(disc.y, k) }, { translateX: -9 }, { translateY: -9 }] }]} />
        </>) : null}
      </View>
      <Live>{done ? <>It landed on <B>{prize.label}</B></> : path ? 'Bouncing...' : ''}</Live>
      <Button label="Drop the disc" onPress={drop} disabled={!!path} hint={path ? 'Wait for this drop to finish' : undefined} style={s.play} testID="game-action" />
    </Stage>
  );
}

// ---------------------------------------------------------------- rip the pack
const FLIP_MS = 520;
function PackCardView({ c, i, n, up, prize, reduced }: { c: ReturnType<typeof packCards>[number]; i: number; n: number; up: boolean; prize: Prize; reduced: boolean }) {
  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const flip = useRef(new Animated.Value(0)).current;
  useEffect(() => { if (!reduced) Animated.sequence([Animated.delay(i * 40), timing(enter, 1, 300)]).start(); }, [enter, i, reduced]);
  useEffect(() => { if (up) (reduced ? flip.setValue(1) : timing(flip, 1, 300).start()); }, [up, flip, reduced]);
  const isPrize = c.kind === 'prize';
  const off = i - (n - 1) / 2;
  const lifted = isPrize && up;
  const back = flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-180deg'] });
  const front = flip.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '0deg'] });
  return (
    <Animated.View style={[s.pcard, { zIndex: lifted ? 10 : i, opacity: enter, transform: [{ translateX: lifted ? 0 : off * 40 }, { translateY: lifted ? -14 : enter.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) },
      { rotate: lifted ? '0deg' : `${off * 7}deg` }, { scale: lifted ? 1.12 : enter.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }]}>
      <Animated.View style={[s.pface, s.pback, { transform: [{ perspective: 900 }, { rotateY: back }] }]}><Text style={[s.packBrand, { fontSize: 22 }]}>CC</Text></Animated.View>
      <Animated.View style={[s.pface, s.pfront, isPrize && { borderColor: ART.red }, isPrize && prize.rare && s.holo, { transform: [{ perspective: 900 }, { rotateY: front }] }]}>
        {c.kind === 'art' ? (<>
          <View style={[s.art, { backgroundColor: `hsl(${c.hue}, 70%, 45%)` }]}><View style={s.artCar} /></View>
          <Text style={s.ptitle}>{c.title}</Text>
        </>) : (<>
          <Text style={[s.pwin, prize.short.length > 4 && { fontSize: 17 }]}>{prize.short}</Text>
          <Text style={s.ptitle}>{prize.label}</Text>
        </>)}
      </Animated.View>
    </Animated.View>
  );
}
export function Pack({ prize, reduced, onReveal }: GameProps) {
  const cards = useMemo(() => packCards(Math.random), []);
  const [torn, setTorn] = useState(0);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(0);
  const tornRef = useRef(0);
  const later = useTimers();
  const tearOpen = () => {
    if (open) return;
    setTorn(1); setOpen(true); thud();
    if (reduced) { setShown(cards.length); later(onReveal, 600); return; }
    cards.forEach((_, i) => later(() => { setShown(i + 1); tap(); }, 450 + i * FLIP_MS));
    later(onReveal, 450 + cards.length * FLIP_MS + 1100);
  };
  const openRef = useRef(tearOpen); openRef.current = tearOpen;
  const tear = (t: number) => { tornRef.current = t; setTorn(t); if (t >= TORN) openRef.current(); };
  const strip = useRef({ w: 168, moved: false });
  useNoSwipeBack();
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { strip.current.moved = false; },
    onPanResponderMove: (_e, g) => {
      const t = tearProgress(0, g.dx, strip.current.w);
      if (t > 0.04) strip.current.moved = true;
      if (t > tornRef.current) tear(t);
    },
    // a tap tears a third
    onPanResponderRelease: () => { if (!strip.current.moved) { tap(); tear(Math.min(1, tornRef.current + 0.34)); } }
  })).current;
  const last = shown === cards.length;
  const now = shown > 0 ? cards[shown - 1] : null;
  return (
    <Stage>
      <View style={{ width: '100%', maxWidth: 300, height: 250, alignItems: 'center', justifyContent: 'center' }}>
        {!open ? (
          <View style={s.sealed}>
            <View style={s.strip} {...pan.panHandlers} onLayout={(e) => { strip.current.w = e.nativeEvent.layout.width; }} accessibilityRole="button" accessibilityLabel="Tear the strip along the top of the pack"
              accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => tear(Math.min(1, tornRef.current + 0.34))}>
              <View style={s.stripDash} />
              <View style={[s.tearLine, { width: `${torn * 100}%` }]} />
            </View>
            <View style={s.packFace} pointerEvents="none">
              <Text style={s.packBrand}>CarmaCars</Text>
              <Text style={[type.label, { color: ART.white, letterSpacing: 1.5, textTransform: 'uppercase' }]}>Discount pack</Text>
              <Text style={[type.small, { color: ART.white, opacity: 0.85 }]}>5 cards inside</Text>
            </View>
          </View>
        ) : (
          <View style={{ width: '100%', height: '100%' }} accessibilityLabel="The cards in the pack">
            {cards.map((c, i) => <PackCardView key={i} c={c} i={i} n={cards.length} up={i < shown} prize={prize} reduced={reduced} />)}
          </View>
        )}
      </View>
      <Live>{last ? <>The last card: <B>{prize.label}</B></> : now?.kind === 'art' ? `Card ${shown} of ${cards.length}: ${now.title}` : open ? 'Opening the pack...' : torn > 0 ? 'Keep tearing along the top' : 'Tear the strip along the top, or press the button'}</Live>
      <Button label="Tear it open" onPress={tearOpen} disabled={open} hint={open ? 'Already opened' : undefined} style={s.play} testID="game-action" />
    </Stage>
  );
}

// ---------------------------------------------------------------- flip to win
export function Coin({ prize, reduced, onReveal }: GameProps) {
  const [call, setCall] = useState<CoinSide | null>(null);
  const [side, setSide] = useState<CoinSide | null>(null);
  const spin = useRef(new Animated.Value(0)).current;
  const face = useRef(new Animated.Value(0)).current;
  const later = useTimers();
  const flip = (c: CoinSide) => {
    if (call) return;
    const end = coinFlip(Math.random);
    setCall(c);
    if (!reduced) { spin.setValue(0); timing(spin, 1, 300, Easing.inOut(Easing.cubic)).start(); }
    later(() => { setSide(end); thud(); if (reduced) face.setValue(end === 'tails' ? 1 : 0); else timing(face, end === 'tails' ? 1 : 0, 300).start(); }, reduced ? 50 : 300);
    later(onReveal, reduced ? 700 : 1600);
  };
  const y = spin.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -70, 0] });
  const turn = Animated.add(spin.interpolate({ inputRange: [0, 1], outputRange: [0, 1080] }), face.interpolate({ inputRange: [0, 1], outputRange: [0, 180] }));
  const heads = turn.interpolate({ inputRange: [0, 1260], outputRange: ['0deg', '1260deg'] });
  const tails = turn.interpolate({ inputRange: [0, 1260], outputRange: ['180deg', '1440deg'] });
  return (
    <Stage>
      <Animated.View style={{ width: 132, height: 132, marginTop: 24, transform: [{ translateY: y }] }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Animated.View style={[s.coin, { backgroundColor: ART.red, transform: [{ perspective: 800 }, { rotateY: heads }] }]}><Text style={s.coinT}>CC</Text><Text style={s.coinS}>Heads</Text></Animated.View>
        <Animated.View style={[s.coin, { backgroundColor: ART.tails, transform: [{ perspective: 800 }, { rotateY: tails }] }]}><Text style={s.coinT}>★</Text><Text style={s.coinS}>Tails</Text></Animated.View>
      </Animated.View>
      <Live>{side ? <>It landed on {side}. {side === call ? 'Good call!' : 'Not this time, but'} You win <B>{prize.label}</B></> : call ? `You called ${call}. Flipping...` : 'Call it: heads or tails?'}</Live>
      <View style={s.row}>
        <Button label="Heads" onPress={() => flip('heads')} disabled={call !== null} hint={call ? 'Wait for this flip to finish' : undefined} style={{ flex: 1 }} testID="game-action" />
        <Button label="Tails" variant="outline" onPress={() => flip('tails')} disabled={call !== null} hint={call ? 'Wait for this flip to finish' : undefined} style={{ flex: 1 }} testID="game-call-tails" />
      </View>
    </Stage>
  );
}

// ---------------------------------------------------------------- roll to win
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function Die({ n, tumble, back }: { n: number; tumble: Animated.Value; back?: boolean }) {
  const rotate = tumble.interpolate({ inputRange: [0, 1], outputRange: back ? ['360deg', '0deg'] : ['0deg', '360deg'] });
  const y = tumble.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -18, 0] });
  return (
    <Animated.View style={[s.die, { transform: [{ translateY: y }, { rotate }] }]} accessibilityRole="image" accessibilityLabel={`A die showing ${n}`}>
      {Array.from({ length: 9 }, (_, i) => <View key={i} style={{ width: '33.33%', height: '33.33%', padding: 3 }}><View style={{ flex: 1, borderRadius: 99, backgroundColor: PIPS[n]!.includes(i) ? ART.red : 'transparent' }} /></View>)}
    </Animated.View>
  );
}
export function Dice({ prize, reduced, onReveal }: GameProps) {
  const [faces, setFaces] = useState<[number, number]>([1, 6]);
  const [state, setState] = useState<'idle' | 'rolling' | 'done'>('idle');
  const tumble = useRef(new Animated.Value(0)).current;
  const later = useTimers();
  const roll = () => {
    if (state !== 'idle') return;
    const end: [number, number] = [dieFace(Math.random), dieFace(Math.random)];
    if (reduced) { setFaces(end); setState('done'); later(onReveal, 700); return; }
    setState('rolling');
    const loop = Animated.loop(timing(tumble, 1, 300, Easing.inOut(Easing.cubic)));
    tumble.setValue(0); loop.start();
    for (let i = 0; i < 12; i++) later(() => setFaces([dieFace(Math.random), dieFace(Math.random)]), i * 110);
    later(() => { loop.stop(); tumble.setValue(0); setFaces(end); setState('done'); thud(); }, 12 * 110 + 60);
    later(onReveal, 12 * 110 + 1500);
  };
  return (
    <Stage>
      <View style={{ flexDirection: 'row', gap: 22, marginTop: 40 }}><Die n={faces[0]} tumble={tumble} /><Die n={faces[1]} tumble={tumble} back /></View>
      <Live>{state === 'done' ? <>You rolled {faces[0]} and {faces[1]}. Every roll wins <B>{prize.label}</B></> : state === 'rolling' ? 'Rolling...' : 'Roll the dice. Every roll wins.'}</Live>
      <Button label="Roll the dice" onPress={roll} disabled={state !== 'idle'} style={s.play} testID="game-action" />
    </Stage>
  );
}

// ---------------------------------------------------------------- pull to win
const ROW = 44, REPEAT = 4;
export function Slots({ prize, prizes, reduced, onReveal }: GameProps) {
  const strip = useMemo(() => slotStrip(prizes), [prizes]);
  const [stops, setStops] = useState<number[] | null>(null);
  const [stopped, setStopped] = useState(0);
  const reels = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const later = useTimers();
  const L = strip.length;
  const pull = () => {
    if (stops) return;
    const st = slotStops(strip, prize.key, Math.random);
    setStops(st);
    // the top row of the window: the stop on the middle row, in the last copies of the strip so the reel turns
    const top = (i: number) => (REPEAT - 1) * L + st[i]! - 1;
    if (reduced) { reels.forEach((r, i) => r.setValue(-top(i) * ROW)); setStopped(3); later(onReveal, 700); return; }
    reels.forEach((r, i) => timing(r, -top(i) * ROW, 1300 + i * 600, Easing.bezier(0.15, 0.7, 0.25, 1.04)).start());
    [1300, 1900, 2500].forEach((t, i) => later(() => { setStopped(i + 1); thud(); }, t));
    later(onReveal, 3700);
  };
  const done = stopped === 3;
  return (
    <Stage>
      <View style={s.slots} accessibilityRole="image" accessibilityLabel={done ? `Three reels showing ${prize.short}, ${prize.short}, ${prize.short}` : `Three slot reels with the prizes ${[...new Set(strip.map((x) => x.short))].join(', ')}`}>
        {reels.map((r, i) => (
          <View key={i} style={s.reel}>
            <Animated.View style={{ transform: [{ translateY: r }] }}>
              {Array.from({ length: REPEAT }, (_, k) => strip.map((x, j) => (
                <Text key={`${k}-${j}`} style={[s.reelT, x.key !== strip[0]!.key && { color: ART.red }, x.short.length > 4 && { fontSize: 13 }]}>{x.short}</Text>)))}
            </Animated.View>
          </View>))}
        <View style={s.slotLine} pointerEvents="none" />
      </View>
      <Live>{done ? <>Three in a row: <B>{prize.label}</B></> : stops ? 'Spinning...' : 'Pull the lever. Every spin wins.'}</Live>
      <Button label="Pull the lever" onPress={pull} disabled={!!stops} hint={stops ? 'Wait for the reels to stop' : undefined} style={s.play} testID="game-action" />
    </Stage>
  );
}

// ---------------------------------------------------------------- prize drop
export function Drop({ prize, reduced, onReveal }: GameProps) {
  const [phase, setPhase] = useState<'idle' | 'turning' | 'dropped' | 'open'>('idle');
  const handle = useRef(new Animated.Value(0)).current;
  const fall = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const later = useTimers();
  const turn = () => {
    if (phase !== 'idle') return;
    if (reduced) { handle.setValue(1); fall.setValue(1); pop.setValue(1); setPhase('open'); later(onReveal, 700); return; }
    setPhase('turning'); tap();
    timing(handle, 1, 300, Easing.inOut(Easing.cubic)).start();
    later(() => { setPhase('dropped'); timing(fall, 1, 300, Easing.bounce).start(); thud(); }, 400);
    later(() => { setPhase('open'); timing(pop, 1, 300).start(); }, 800);
    later(onReveal, 2000);
  };
  return (
    <Stage>
      <View style={{ width: 170, height: 250, marginTop: 4 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={s.globe}>{Array.from({ length: 7 }, (_, k) => <View key={k} style={[s.gball, { left: 8 + k * 17, bottom: 4 + ((k * 23) % 40) }]}><View style={s.gballTop} /></View>)}</View>
        <View style={s.dropBody}>
          <Animated.View style={[s.handle, { transform: [{ rotate: handle.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}><View style={s.handleBar} /></Animated.View>
          <View style={s.chute} />
        </View>
        <Animated.View style={[s.capsule, { opacity: fall.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 1, 1] }), transform: [{ translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [150, 194] }) }] }]}>
          <Animated.View style={[s.capTop, { transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [0, -22] }) }, { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-18deg'] }) }] }]} />
          <Animated.View style={[s.capBottom, { transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [0, 14] }) }] }]} />
          {phase === 'open' ? <Text style={s.capPrize}>{prize.short}</Text> : null}
        </Animated.View>
      </View>
      <Live>{phase === 'open' ? <>Your capsule holds <B>{prize.label}</B></> : phase === 'idle' ? 'Turn the handle for a prize capsule.' : 'Here it comes...'}</Live>
      <Button label="Turn the handle" onPress={turn} disabled={phase !== 'idle'} hint={phase !== 'idle' ? 'Wait for this drop to finish' : undefined} style={s.play} testID="game-action" />
    </Stage>
  );
}

// ---------------------------------------------------------------- pick a box
function MysteryBox({ i, picked, open, prize, reduced, onPick }: { i: number; picked: number | null; open: boolean; prize: Prize; reduced: boolean; onPick: () => void }) {
  const shake = useRef(new Animated.Value(0)).current;
  const lid = useRef(new Animated.Value(0)).current;
  const mine = picked === i;
  useEffect(() => {
    if (!mine || open || reduced) return;
    const loop = Animated.loop(Animated.sequence([timing(shake, -1, 45), timing(shake, 1, 90), timing(shake, 0, 45)]));
    loop.start();
    return () => { loop.stop(); shake.setValue(0); };
  }, [mine, open, reduced, shake]);
  useEffect(() => { if (mine && open) (reduced ? lid.setValue(1) : timing(lid, 1, 300).start()); }, [mine, open, reduced, lid]);
  const shown = mine && open;
  return (
    <Pressable onPress={onPick} disabled={picked !== null} accessibilityRole="button" accessibilityLabel={`Box ${i + 1} of ${MYSTERY_BOXES}`} accessibilityHint={picked !== null ? 'You already picked one' : undefined} testID={`game-box-${i + 1}`}>
      <Animated.View style={{ width: 88, height: 96, transform: [{ rotate: shake.interpolate({ inputRange: [-1, 1], outputRange: ['-5deg', '5deg'] }) }] }}>
        <View style={[s.boxBase, shown && { backgroundColor: ART.white }]}>
          {!shown ? <View style={s.ribbon} /> : null}
          <Text style={[s.boxT, shown && { color: ART.red, fontSize: prize.short.length > 4 ? 13 : 18 }]}>{shown ? prize.short : '?'}</Text>
        </View>
        <Animated.View style={[s.lid, { transform: [{ translateY: lid.interpolate({ inputRange: [0, 1], outputRange: [0, -26] }) }, { rotate: lid.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-14deg'] }) }] }]} />
      </Animated.View>
    </Pressable>
  );
}
export function Mystery({ prize, reduced, onReveal }: GameProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const later = useTimers();
  const pick = (i: number) => {
    if (picked !== null) return;
    setPicked(i); tap();
    later(() => { setOpen(true); thud(); }, reduced ? 50 : 1100);
    later(onReveal, reduced ? 700 : 2500);
  };
  return (
    <Stage>
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 48 }}>
        {Array.from({ length: MYSTERY_BOXES }, (_, i) => <MysteryBox key={i} i={i} picked={picked} open={open} prize={prize} reduced={reduced} onPick={() => pick(i)} />)}
      </View>
      <Live>{open ? <>Box {picked! + 1} holds <B>{prize.label}</B></> : picked !== null ? 'Opening...' : 'Pick a box. Every box holds a prize.'}</Live>
    </Stage>
  );
}

// ---------------------------------------------------------------- guess the cookies (7343, REQ-1250)
export function Jar({ prize, reduced, onReveal }: GameProps) {
  const round = useMemo(() => jarRound(Math.random), []);
  const cookies = useMemo(() => jarCookies(round.count, Math.random), [round.count]);
  const [guess, setGuess] = useState<number | null>(null);
  const [shown, setShown] = useState(0);
  const later = useTimers();
  const pick = (g: number) => {
    if (guess !== null) return;
    setGuess(g);
    if (reduced) { setShown(round.count); later(onReveal, 700); return; }
    const step = Math.max(1, Math.ceil(round.count / 24));
    for (let n = step, t = 0; ; n += step, t += 45) {
      const v = Math.min(n, round.count);
      later(() => setShown(v), 400 + t);
      if (v >= round.count) { later(onReveal, 400 + t + 1200); break; }
    }
  };
  const done = guess !== null && shown >= round.count;
  const verdict = guess === null ? null : jarVerdict(guess, round.count);
  return (
    <Stage>
      <View style={s.jar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={s.jarLid} />
        <View style={s.jarGlass}>
          {cookies.map((c, i) => <View key={i} style={[s.cookie, { left: `${c.x}%`, bottom: `${c.y}%`, opacity: guess === null || i < shown ? 1 : 0.55, transform: [{ rotate: `${c.turn}deg` }] }]} />)}
        </View>
        {guess !== null ? <Text style={s.jarCount} testID="jar-count">{shown}</Text> : null}
      </View>
      <Live>{done ? <>{verdict === 'spot' ? 'Spot on! ' : verdict === 'close' ? 'So close! ' : 'Not quite, but '}There were {round.count} cookies. You win <B>{prize.label}</B></>
        : guess !== null ? 'Counting the cookies...' : 'How many cookies are in the jar? Every guess wins a prize.'}</Live>
      <View style={s.row}>
        {round.choices.map((g, i) => <Button key={g} label={String(g)} onPress={() => pick(g)} disabled={guess !== null} hint={guess !== null ? 'You already guessed' : undefined} style={{ flex: 1 }} testID={i === 0 ? 'game-action' : `game-guess-${i + 1}`} />)}
      </View>
    </Stage>
  );
}

// ---------------------------------------------------------------- fill it to $100 (the gas pump: skill, read by the server)
export function Pump({ prize, onReveal, pump, onLose }: GameProps) {
  const [state, setState] = useState<'ready' | 'starting' | 'running' | 'checking' | 'done'>('ready');
  const [cents, setCents] = useState(0);
  const [result, setResult] = useState<{ cents: number; won: boolean } | null>(null);
  const [problem, setProblem] = useState('');
  const run = useRef<{ knots: PumpKnots; t0: number; raf: number; stopped: boolean } | null>(null);
  const later = useTimers();
  useEffect(() => () => { if (run.current) cancelAnimationFrame(run.current.raf); }, []);
  const stop = async (at?: number) => {
    const r = run.current;
    if (!r || r.stopped || !pump) return;
    const ms = Math.floor(at ?? performance.now() - r.t0);
    r.stopped = true; cancelAnimationFrame(r.raf); thud();
    setCents(pumpCents(r.knots, ms)); setState('checking');
    // one retry with the same stop: the database answers a second stop with 'over', so it can never win twice
    const res = (await pump.stop(ms).catch(() => null)) ?? (await pump.stop(ms).catch(() => null));
    if (!res) { setState('done'); setProblem('We could not check your stop. Close this and try another game later.'); return; }
    setCents(res.cents); setResult(res); setState('done');
    void Haptics.notificationAsync(res.won ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
    later(() => (res.won ? onReveal() : onLose?.(res.cents)), 1400);
  };
  const start = async () => {
    if (state !== 'ready' || !pump) return;
    setState('starting'); setProblem('');
    const knots = await pump.go().catch(() => null);
    if (!knots) { setState('ready'); setProblem('The pump did not start. Check your connection and try again.'); return; }
    const r = { knots, t0: performance.now(), raf: 0, stopped: false };
    run.current = r; setState('running');
    const end = pumpEnd(knots);
    const tick = () => {
      if (r.stopped) return;
      const ms = performance.now() - r.t0;
      setCents(pumpCents(knots, ms));
      if (ms >= end) { void stop(end); return; }
      r.raf = requestAnimationFrame(tick);
    };
    r.raf = requestAnimationFrame(tick);
  };
  const over = result && !result.won ? (result.cents > PUMP_TARGET ? 'over' : 'under') : null;
  return (
    <Stage>
      <View style={s.pump} accessibilityElementsHidden={state === 'running'}>
        <Text style={[type.label, { color: ART.white, letterSpacing: 1.5, textTransform: 'uppercase' }]}>Sale</Text>
        <Text style={[s.meter, result && { color: result.won ? ART.meterWon : ART.meterLost }]} testID="pump-meter">{pumpMoney(cents)}</Text>
        <Text style={[type.label, { color: ART.white }]}>Stop on {pumpMoney(PUMP_TARGET)}</Text>
        <View style={s.nozzle} />
      </View>
      <Live testID="pump-result">{result ? (result.won ? <>Exactly {pumpMoney(PUMP_TARGET)}! You win <B>{prize.label}</B></>
        : <>You stopped at {pumpMoney(result.cents)}: {over === 'over' ? `${pumpMoney(result.cents - PUMP_TARGET)} over` : `${pumpMoney(PUMP_TARGET - result.cents)} short`}.</>)
        : state === 'checking' ? 'Checking your stop...' : state === 'running' ? 'Stop it on $100.00!' : 'Press Start, then Stop on exactly $100.00.'}</Live>
      {problem ? <Text style={[type.small, { color: color.red }]} accessibilityRole="alert">{problem}</Text> : null}
      {state === 'ready' || state === 'starting'
        ? <Button label={state === 'starting' ? 'Starting...' : 'Start the pump'} onPress={() => void start()} disabled={state === 'starting'} hint={state === 'starting' ? 'Wait for the pump to start' : undefined} style={s.play} testID="game-action" />
        : (
          // the stop is taken on the press itself (finger down), not on release
          <Pressable onPressIn={() => void stop()} disabled={state !== 'running'} accessibilityRole="button" accessibilityLabel="Stop" accessibilityHint={state !== 'running' ? 'The pump has stopped: wait for the result' : undefined}
            style={[s.stopBtn, state !== 'running' && { opacity: 0.45 }]} testID="pump-stop"><Text style={[type.button, { color: ART.white }]}>Stop</Text></Pressable>)}
    </Stage>
  );
}

export const GAME_VIEWS: Record<GameKind, (p: GameProps) => ReactNode> = { wheel: Wheel, scratch: Scratch, blackjack: Blackjack, cups: Cups, plinko: Plinko, pack: Pack, coin: Coin, dice: Dice, slots: Slots, drop: Drop, mystery: Mystery, pump: Pump, jar: Jar };

const s = StyleSheet.create({
  stage: { minHeight: 260, alignItems: 'center', gap: space.md },
  live: { ...type.body, textAlign: 'center', fontFamily: font.semi, color: color.ink, minHeight: 22 },
  play: { alignSelf: 'stretch', minHeight: 50 },
  row: { flexDirection: 'row', gap: space.sm, alignSelf: 'stretch' },
  pin: { position: 'absolute', left: 120 - 14, top: -6, width: 0, height: 0, borderLeftWidth: 14, borderRightWidth: 14, borderTopWidth: 26, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: ART.red },
  scratch: { width: '100%', maxWidth: 300, aspectRatio: 2, borderRadius: 14, overflow: 'hidden', backgroundColor: ART.red, alignItems: 'center', justifyContent: 'center' },
  scratchPrize: { fontFamily: font.displayHeavy, fontSize: 38, lineHeight: 40, color: ART.white },
  table: { alignSelf: 'stretch', backgroundColor: ART.felt, borderRadius: 14, padding: space.md, gap: 6 },
  hand: { ...type.label, color: ART.white, letterSpacing: 0.5 },
  cards: { flexDirection: 'row', gap: 6, minHeight: 64, flexWrap: 'wrap' },
  card: { width: 44, height: 62, borderRadius: 6, backgroundColor: ART.white, alignItems: 'center', justifyContent: 'center', shadowColor: ART.black, shadowOpacity: 0.3, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  cardT: { fontFamily: font.displayHeavy, fontSize: 17, color: ART.black },
  ball: { position: 'absolute', bottom: 0, width: 30, height: 30, borderRadius: 15, backgroundColor: ART.black },
  cupPrize: { position: 'absolute', bottom: 36, textAlign: 'center', fontFamily: font.displayHeavy, fontSize: 18, color: ART.red },
  disc: { position: 'absolute', left: 0, top: 0, width: 18, height: 18, borderRadius: 9, backgroundColor: ART.red, borderWidth: 2.5, borderColor: ART.white },
  sealed: { width: 168, height: 236, borderRadius: 12, overflow: 'hidden', backgroundColor: ART.red, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)' },
  strip: { height: 44, backgroundColor: ART.silverLight, justifyContent: 'flex-end' },
  stripDash: { position: 'absolute', left: 6, right: 6, bottom: 8, borderTopWidth: 2, borderStyle: 'dashed', borderColor: color.muted },
  tearLine: { height: 4, backgroundColor: ART.black },
  packFace: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: ART.redDark },
  packBrand: { fontFamily: font.displayHeavy, fontSize: 26, color: ART.white },
  pcard: { position: 'absolute', left: '50%', top: 40, width: 104, height: 148, marginLeft: -52 },
  pface: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backfaceVisibility: 'hidden', padding: 8, gap: 6 },
  pback: { backgroundColor: ART.red, borderWidth: 3, borderColor: ART.white },
  pfront: { backgroundColor: ART.white, borderWidth: 3, borderColor: ART.black },
  holo: { backgroundColor: color.redSoft },
  art: { width: 70, height: 54, borderRadius: 6, justifyContent: 'flex-end', padding: 9 },
  artCar: { height: 14, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderRadius: 3, backgroundColor: ART.black },
  ptitle: { fontFamily: font.semi, fontSize: 11.5, lineHeight: 14, textAlign: 'center', color: ART.black },
  pwin: { fontFamily: font.displayHeavy, fontSize: 27, color: ART.red },
  coin: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 66, alignItems: 'center', justifyContent: 'center', borderWidth: 6, borderColor: ART.redDark, backfaceVisibility: 'hidden' },
  coinT: { fontFamily: font.displayHeavy, fontSize: 38, color: ART.white, lineHeight: 40 },
  coinS: { fontFamily: font.semi, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', color: ART.white, marginTop: 4 },
  die: { width: 76, height: 76, borderRadius: 14, backgroundColor: ART.white, borderWidth: 3, borderColor: ART.black, flexDirection: 'row', flexWrap: 'wrap', padding: 6 },
  slots: { flexDirection: 'row', gap: 6, padding: 10, marginTop: 18, borderRadius: 16, backgroundColor: ART.red, borderWidth: 3, borderColor: ART.black },
  reel: { width: 82, height: 132, overflow: 'hidden', borderRadius: 8, backgroundColor: ART.white },
  reelT: { height: ROW, lineHeight: ROW, textAlign: 'center', fontFamily: font.displayHeavy, fontSize: 18, color: ART.black },
  slotLine: { position: 'absolute', left: 6, right: 6, top: '50%', height: 46, marginTop: -23, borderWidth: 2, borderColor: ART.black, borderRadius: 6 },
  globe: { position: 'absolute', left: 10, top: 0, width: 150, height: 120, borderTopLeftRadius: 75, borderTopRightRadius: 75, borderBottomLeftRadius: 12, borderBottomRightRadius: 12, backgroundColor: ART.glass, borderWidth: 4, borderColor: ART.black, overflow: 'hidden' },
  gball: { position: 'absolute', width: 32, height: 32, borderRadius: 16, backgroundColor: ART.white, borderWidth: 2, borderColor: ART.black, overflow: 'hidden' },
  gballTop: { height: '50%', backgroundColor: ART.red },
  dropBody: { position: 'absolute', left: 22, top: 112, width: 126, height: 110, backgroundColor: ART.red, borderWidth: 4, borderColor: ART.black, borderTopLeftRadius: 6, borderTopRightRadius: 6, borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  handle: { position: 'absolute', left: 14, top: 18, width: 38, height: 38, borderRadius: 19, backgroundColor: ART.white, borderWidth: 4, borderColor: ART.black, alignItems: 'center' },
  handleBar: { width: 7, top: 2, bottom: 2, position: 'absolute', backgroundColor: ART.black, borderRadius: 3 },
  chute: { position: 'absolute', right: 12, bottom: 10, width: 46, height: 42, backgroundColor: ART.black, borderRadius: 8 },
  capsule: { position: 'absolute', left: 85 - 28, top: 0, width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  capTop: { position: 'absolute', left: 0, right: 0, top: 0, height: 28, borderWidth: 3, borderColor: ART.black, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: ART.red },
  capBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 28, borderWidth: 3, borderColor: ART.black, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, backgroundColor: ART.white },
  capPrize: { fontFamily: font.displayHeavy, fontSize: 16, color: ART.red, backgroundColor: ART.white, paddingHorizontal: 4, borderRadius: radius.badge, overflow: 'hidden' },
  boxBase: { position: 'absolute', left: 4, right: 4, bottom: 0, height: 66, alignItems: 'center', justifyContent: 'center', backgroundColor: ART.red, borderWidth: 3, borderColor: ART.black, borderRadius: 6 },
  ribbon: { position: 'absolute', top: 0, bottom: 0, left: '42%', width: '16%', backgroundColor: ART.black },
  boxT: { fontFamily: font.displayHeavy, fontSize: 26, color: ART.white },
  lid: { position: 'absolute', left: 0, right: 0, top: 18, height: 20, backgroundColor: ART.black, borderRadius: 4 },
  jar: { width: 150, height: 190, marginTop: 4 },
  jarLid: { position: 'absolute', left: 14, right: 14, top: 0, height: 22, backgroundColor: ART.red, borderWidth: 3, borderColor: ART.black, borderRadius: 6, zIndex: 2 },
  jarGlass: { position: 'absolute', left: 0, right: 0, top: 20, bottom: 0, borderWidth: 4, borderColor: ART.black, borderTopLeftRadius: 14, borderTopRightRadius: 14, borderBottomLeftRadius: 22, borderBottomRightRadius: 22, backgroundColor: '#f4f9ff', overflow: 'hidden' },
  cookie: { position: 'absolute', width: 17, height: 17, borderRadius: 9, backgroundColor: '#b8793a', borderWidth: 1.5, borderColor: '#6b3f17' },
  jarCount: { position: 'absolute', right: -6, bottom: -6, minWidth: 48, paddingVertical: 4, paddingHorizontal: 10, textAlign: 'center', overflow: 'hidden', backgroundColor: ART.black, color: ART.white, borderRadius: 999, fontFamily: font.displayHeavy, fontSize: 20, fontVariant: ['tabular-nums'], zIndex: 3 },
  pump: { width: 220, padding: 14, paddingBottom: 18, marginTop: 4, gap: 6, alignItems: 'center', backgroundColor: ART.red, borderWidth: 4, borderColor: ART.black, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderBottomLeftRadius: 8, borderBottomRightRadius: 8 },
  meter: { alignSelf: 'stretch', paddingVertical: 8, textAlign: 'center', backgroundColor: ART.meterBack, color: ART.meter, borderRadius: 8, overflow: 'hidden', fontFamily: font.displayHeavy, fontSize: 36, fontVariant: ['tabular-nums'] },
  nozzle: { position: 'absolute', right: -22, top: 46, width: 18, height: 70, borderWidth: 4, borderLeftWidth: 0, borderColor: ART.black, borderTopRightRadius: 14, borderBottomRightRadius: 14 },
  stopBtn: { alignSelf: 'stretch', minHeight: 50, borderRadius: radius.pill, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' }
});
