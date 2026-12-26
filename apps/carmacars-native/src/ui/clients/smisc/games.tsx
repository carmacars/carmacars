import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNoSwipeBack } from '@/ui/no-swipe-back';
import { useWindow } from '@/ui/layout';
import Svg, { Circle, Defs, G, LinearGradient, Mask, Path, Polygon, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { Button } from '@/ui/kit';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Why } from './Why';
import {
  coinFlip, cupSwaps, deck, dieFace, handValue, jarCookies, jarRound, jarVerdict, MYSTERY_BOXES, packCards, plinkoPath, plinkoSlots, PUMP_TARGET, pumpMoney, settle, shortScale, slotStops, slotStrip,
  tearProgress, TORN, wheelSlices, wheelStop, type CoinSide, type HandResult, type PrizeWord
} from './rules';

// features/games/games/*.tsx natively (no WebView): the eleven games of the Rewards game, each the same rules, words,
// steps and timings as the website's. The database drew the prize; a game only shows it, then calls onReveal. With
// Reduce Motion each one lands at once, as on the website. Colours the kit has come from @/theme; the few that are
// the games' own (the blackjack felt, the silver, the cup's dark red) are copied from games.css.
export interface GameProps { prize: PrizeWord & { points?: number }; prizes: PrizeWord[]; reduced: boolean; onReveal: () => void }
const G_ = { felt: '#0f5132', silver0: '#bdbdbd', silver1: '#e9e9e9', silver2: '#a9a9a9', silverText: '#555555', cupTop: '#e3141f', cupBottom: '#9f0c13', down2: '#a30d15', dark: '#8f0a12', pink: '#ff6a70', grey: '#2a2a2a', coinDark: '#111111' } as const;

function useTimers() {
  const t = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => t.current.forEach(clearTimeout), []);
  return (f: () => void, ms: number) => { t.current.push(setTimeout(f, ms)); };
}
/** The line under a game (.ccg-live): bold, centred, the prize in red. */
function Live({ children }: { children: ReactNode }) {
  return <Text accessibilityLiveRegion="polite" style={s.live}>{children}</Text>;
}
const B = ({ children }: { children: ReactNode }) => <Text style={{ color: color.red }}>{children}</Text>;
function Stage({ children }: { children: ReactNode }) { return <View style={s.stage}>{children}</View>; }
const useBox = (max: number) => { const { width } = useWindow(); return Math.min(max, width - 2 * space.lg - 2 * space.lg - 8); };

// ---------------------------------------------------------------- the wheel
const WHEEL = [color.black, color.red, color.white];
export function Wheel({ prize, prizes, reduced, onReveal }: GameProps) {
  const slices = useMemo(() => wheelSlices(prizes), [prizes]);
  const size = useBox(280);
  const [state, setState] = useState<'idle' | 'spinning' | 'done'>('idle');
  const rot = useRef(new Animated.Value(0)).current;
  const done = useRef(false);
  const later = useTimers();
  const deg = 360 / Math.max(1, slices.length);
  const finish = () => { if (done.current) return; done.current = true; setState('done'); later(onReveal, reduced ? 600 : 1500); };
  const spin = () => {
    if (state !== 'idle') return;
    const { degrees } = wheelStop(slices, prize.key, Math.random);
    setState('spinning');
    if (reduced) { rot.setValue(degrees); later(finish, 50); return; }
    Animated.timing(rot, { toValue: degrees, duration: 5000, easing: Easing.bezier(0.12, 0.6, 0.1, 1), useNativeDriver: true }).start(() => finish());
    later(finish, 5200);
  };
  const arc = (i: number) => {
    const a0 = ((i * deg - 90) * Math.PI) / 180, a1 = (((i + 1) * deg - 90) * Math.PI) / 180;
    return `M100,100 L${100 + 96 * Math.cos(a0)},${100 + 96 * Math.sin(a0)} A96,96 0 0,1 ${100 + 96 * Math.cos(a1)},${100 + 96 * Math.sin(a1)} Z`;
  };
  return (
    <Stage>
      <View style={{ width: size, height: size }} accessible accessibilityRole="image" accessibilityLabel={`A prize wheel with ${slices.length} slices: ${[...new Set(slices.map((x) => x.label))].join(', ')}`}>
        <Animated.View style={{ width: size, height: size, transform: [{ rotate: rot.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'], extrapolate: 'extend' }) }] }}>
          <Svg width={size} height={size} viewBox="0 0 200 200">
            <Circle cx={100} cy={100} r={99} fill={color.black} />
            {slices.map((x, i) => {
              const fill = x.key === slices[0]!.key ? (i % 4 === 0 ? WHEEL[0] : WHEEL[2]) : WHEEL[1];
              const ink = fill === WHEEL[2] ? color.black : color.white;
              return (
                <G key={i}>
                  <Path d={arc(i)} fill={fill} stroke={color.black} strokeWidth={1} />
                  <G rotation={i * deg + deg / 2} origin="100, 100">
                    <SvgText x={100} y={30} textAnchor="middle" fontSize={13 * shortScale(x.short)} fontWeight="800" fontFamily={font.displayHeavy} fill={ink}>{x.short}</SvgText>
                  </G>
                </G>);
            })}
            <Circle cx={100} cy={100} r={16} fill={color.white} stroke={color.black} strokeWidth={3} />
          </Svg>
        </Animated.View>
        <View style={s.pin} />
      </View>
      <Live>{state === 'spinning' ? 'Spinning...' : state === 'done' ? <>It stopped on <B>{prize.label}</B></> : ''}</Live>
      <Button label="Spin the wheel" onPress={spin} disabled={state !== 'idle'} testID="game-action" style={s.play} />
    </Stage>
  );
}

// ---------------------------------------------------------------- the scratch card
const CELLS_X = 12, CELLS_Y = 6;
export function Scratch({ prize, reduced, onReveal }: GameProps) {
  const w = useBox(300), h = w / 2;
  const [dots, setDots] = useState<Array<[number, number]>>([]);
  const [gone, setGone] = useState(false);
  const cells = useRef(new Set<number>());
  const shown = useRef(false);
  const fade = useRef(new Animated.Value(1)).current;
  const later = useTimers();
  const reveal = () => {
    if (shown.current) return;
    shown.current = true;
    setGone(true);
    if (reduced) fade.setValue(0); else Animated.timing(fade, { toValue: 0, duration: 300, useNativeDriver: true }).start();
    later(onReveal, reduced ? 600 : 1400);
  };
  const scratchAt = (x: number, y: number) => {
    if (shown.current) return;
    setDots((d) => [...d, [x, y]]);
    // the share of the card cleared: the cells a finger of 18 px radius has touched
    for (let dx = -18; dx <= 18; dx += 9) for (let dy = -18; dy <= 18; dy += 9) {
      const cx = Math.floor(((x + dx) / w) * CELLS_X), cy = Math.floor(((y + dy) / h) * CELLS_Y);
      if (cx >= 0 && cx < CELLS_X && cy >= 0 && cy < CELLS_Y && dx * dx + dy * dy <= 324) cells.current.add(cy * CELLS_X + cx);
    }
    if (cells.current.size / (CELLS_X * CELLS_Y) > 0.45) reveal();
  };
  useNoSwipeBack();
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !shown.current, onMoveShouldSetPanResponder: () => !shown.current,
    onStartShouldSetPanResponderCapture: () => !shown.current, onMoveShouldSetPanResponderCapture: () => !shown.current,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => scratchAt(e.nativeEvent.locationX, e.nativeEvent.locationY),
    onPanResponderMove: (e) => scratchAt(e.nativeEvent.locationX, e.nativeEvent.locationY)
  })).current;
  return (
    <Stage>
      <View style={[s.scratch, { width: w, height: h }]}>
        <View accessibilityElementsHidden={!gone} importantForAccessibility={gone ? 'yes' : 'no-hide-descendants'} style={{ alignItems: 'center' }}>
          <Text style={s.scratchPrize}>{prize.short}</Text>
          <Text style={s.scratchSmall}>{prize.replay ? 'one more game' : prize.note ?? 'off your rental'}</Text>
        </View>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]} pointerEvents={gone ? 'none' : 'auto'} {...pan.panHandlers} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width={w} height={h}>
            <Defs>
              <LinearGradient id="silver" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor={G_.silver0} /><Stop offset="0.5" stopColor={G_.silver1} /><Stop offset="1" stopColor={G_.silver2} /></LinearGradient>
              <Mask id="scratched" x="0" y="0" width={w} height={h} maskUnits="userSpaceOnUse">
                <Rect x={0} y={0} width={w} height={h} fill="#ffffff" />
                {dots.map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={18} fill="#000000" />)}
              </Mask>
            </Defs>
            <G mask="url(#scratched)">
              <Rect x={0} y={0} width={w} height={h} fill="url(#silver)" />
              <SvgText x={w / 2} y={h / 2 + 6} textAnchor="middle" fontSize={16} fontWeight="700" fill={G_.silverText}>Scratch here</SvgText>
            </G>
          </Svg>
        </Animated.View>
      </View>
      <Live>{gone ? <>You uncovered <B>{prize.label}</B></> : 'Scratch the silver layer to see your prize.'}</Live>
      <Button label="Reveal it for me" variant="outline" onPress={reveal} disabled={gone} testID="game-action" style={s.play} />
      <Why why={gone ? 'Already revealed' : null} testID="why-scratch-58" />
    </Stage>
  );
}

// ---------------------------------------------------------------- blackjack
const SUITS = ['♠', '♥', '♦', '♣'];
const RANK = (c: number) => (c === 1 ? 'A' : c === 11 ? 'J' : c === 12 ? 'Q' : c === 13 ? 'K' : String(c));
const NAME = (c: number) => (c === 1 ? 'ace' : c === 11 ? 'jack' : c === 12 ? 'queen' : c === 13 ? 'king' : String(c));
const WORDS: Record<HandResult, string> = { blackjack: 'Blackjack! You beat the dealer.', win: 'You beat the dealer.', push: 'A tie with the dealer.', lose: 'The dealer wins this one.', bust: 'Over 21. The dealer wins this one.' };
function Dealt({ children, reduced }: { children: ReactNode; reduced: boolean }) {
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => { if (!reduced) Animated.timing(v, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); }, [reduced, v]);
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] }) }, { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-6deg', '0deg'] }) }] }}>{children}</Animated.View>;
}
function PlayingCard({ c, i, down, reduced }: { c: number; i: number; down?: boolean; reduced: boolean }) {
  const suit = SUITS[(c + i) % 4]!;
  const red = suit === '♥' || suit === '♦';
  return (
    <Dealt reduced={reduced}>
      {down ? <View style={[s.card, s.cardDown]} accessible accessibilityRole="image" accessibilityLabel="A card face down" />
        : <View style={s.card} accessible accessibilityRole="image" accessibilityLabel={NAME(c)}><Text style={[s.cardText, red && { color: color.red }]}>{RANK(c)}{suit}</Text></View>}
    </Dealt>
  );
}
export function Blackjack({ prize, reduced, onReveal }: GameProps) {
  const cards = useMemo(() => deck(Math.random), []);
  const next = useRef(4);
  const draw = () => cards[next.current++ % 52]!;
  const [player, setPlayer] = useState<number[]>(() => [cards[0]!, cards[2]!]);
  const [dealer, setDealer] = useState<number[]>(() => [cards[1]!, cards[3]!]);
  const [result, setResult] = useState<HandResult | null>(null);
  const finish = (hand: number[]) => { const r = settle(hand, dealer, draw); setDealer(r.dealer); setResult(r.result); };
  const hit = () => { const h = [...player, draw()]; setPlayer(h); if (handValue(h) >= 21) finish(h); };
  const pv = handValue(player);
  return (
    <Stage>
      <View style={s.table}>
        <View style={{ gap: 6 }}>
          <Text style={s.handLabel}>Dealer{result ? `: ${handValue(dealer)}` : ''}</Text>
          <View style={s.cards}>{dealer.map((c, i) => <PlayingCard key={i} c={c} i={i + 1} down={!result && i === 1} reduced={reduced} />)}</View>
        </View>
        <View style={{ gap: 6 }}>
          <Text style={s.handLabel}>You: {pv}</Text>
          <View style={s.cards}>{player.map((c, i) => <PlayingCard key={i} c={c} i={i} reduced={reduced} />)}</View>
        </View>
      </View>
      <Live>{result ? <>{WORDS[result]} You still win <B>{prize.label}</B>.</> : `You have ${pv}. Hit for another card or stand.`}</Live>
      {!result ? (
        <View style={s.row2}>
          <Button label="Hit" variant="outline" onPress={hit} testID="game-hit" style={{ flex: 1 }} />
          <Button label="Stand" onPress={() => finish(player)} testID="game-action" style={{ flex: 1 }} />
        </View>
      ) : <Button label="Claim your prize" onPress={onReveal} testID="game-next" style={s.play} />}
    </Stage>
  );
}

// ---------------------------------------------------------------- the cups
function Cup({ cup, place, up, phase, picked, prizeShort, cupW, onPick, reduced }: { cup: number; place: number; up: boolean; phase: string; picked: boolean; prizeShort: string; cupW: number; onPick: () => void; reduced: boolean }) {
  const x = useRef(new Animated.Value(place)).current;
  const lift = useRef(new Animated.Value(up ? 1 : 0)).current;
  useEffect(() => { if (reduced) x.setValue(place); else Animated.timing(x, { toValue: place, duration: 300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(); }, [place, reduced, x]);
  useEffect(() => { if (reduced) lift.setValue(up ? 1 : 0); else Animated.timing(lift, { toValue: up ? 1 : 0, duration: 300, useNativeDriver: true }).start(); }, [up, reduced, lift]);
  const showBall = (cup === 1 && phase === 'show') || picked;
  return (
    <Animated.View style={[s.cup, { width: cupW, transform: [{ translateX: x.interpolate({ inputRange: [0, 2], outputRange: [0, cupW * 2.3333] }) }] }]}>
      <Pressable onPress={onPick} disabled={phase !== 'pick'} accessibilityRole="button" accessibilityLabel={`Cup ${place + 1} of 3`} accessibilityState={{ disabled: phase !== 'pick' }}
        accessibilityHint={phase !== 'pick' ? 'Wait for the cups to stop' : undefined} testID={`game-cup-${place + 1}`} style={{ flex: 1 }}>
        {showBall ? <View style={s.ball} /> : null}
        {picked ? <Text style={s.cupPrize} numberOfLines={1}>{prizeShort}</Text> : null}
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -70] }) }] }]}>
          <Svg width="100%" height="100%" viewBox="0 0 100 110" preserveAspectRatio="none">
            <Defs><LinearGradient id={`cup${cup}`} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={G_.cupTop} /><Stop offset="1" stopColor={G_.cupBottom} /></LinearGradient></Defs>
            <Polygon points="18,0 82,0 100,110 0,110" fill={`url(#cup${cup})`} />
            <Rect x={0} y={100} width={100} height={10} fill="#000000" opacity={0.18} />
          </Svg>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}
export function Cups({ prize, reduced, onReveal }: GameProps) {
  const box = useBox(300);
  const cupW = box * 0.3;
  const [place, setPlace] = useState([0, 1, 2]);
  const [phase, setPhase] = useState<'show' | 'shuffling' | 'pick' | 'done'>('show');
  const [picked, setPicked] = useState<number | null>(null);
  const later = useTimers();
  const shuffle = () => {
    const swaps = cupSwaps(Math.random);
    setPhase('shuffling');
    if (reduced) {
      let p = [0, 1, 2];
      for (const [a, b] of swaps) p = p.map((x) => (x === a ? b : x === b ? a : x));
      setPlace(p); setPhase('pick');
      return;
    }
    swaps.forEach(([a, b], i) => later(() => setPlace((p) => p.map((x) => (x === a ? b : x === b ? a : x))), 400 + i * 400));
    later(() => setPhase('pick'), 400 + swaps.length * 400 + 200);
  };
  const pick = (cup: number) => { if (phase !== 'pick') return; setPicked(cup); setPhase('done'); later(onReveal, reduced ? 700 : 1600); };
  const order = phase === 'pick' || phase === 'done' ? [0, 1, 2].sort((a, b) => place[a]! - place[b]!) : [0, 1, 2];
  return (
    <Stage>
      <View style={{ width: box, height: 150 }} accessibilityElementsHidden={phase === 'shuffling'}>
        {order.map((cup) => <Cup key={cup} cup={cup} place={place[cup]!} up={(phase === 'show' && cup === 1) || picked === cup} phase={phase} picked={picked === cup} prizeShort={prize.short} cupW={cupW} onPick={() => pick(cup)} reduced={reduced} />)}
      </View>
      <Live>{phase === 'show' ? 'The ball is under the middle cup.' : phase === 'shuffling' ? 'Shuffling...' : phase === 'pick' ? 'Pick a cup.' : <>You found <B>{prize.label}</B></>}</Live>
      {phase === 'show' ? <Button label="Shuffle the cups" onPress={shuffle} testID="game-action" style={s.play} /> : null}
    </Stage>
  );
}

// ---------------------------------------------------------------- plinko
const ROWS = 8, PW = 300, TOP = 26, GAP = 26, DX = PW / (ROWS + 2), PH = TOP + GAP * (ROWS + 1) + 40;
const ACircle = Animated.createAnimatedComponent(Circle);
export function Plinko({ prize, prizes, reduced, onReveal }: GameProps) {
  const slots = useMemo(() => plinkoSlots(prizes, ROWS), [prizes]);
  const w = useBox(300);
  const [path, setPath] = useState<{ slot: number; moves: boolean[] } | null>(null);
  const [step, setStep] = useState(-1);
  const pos = useRef(new Animated.ValueXY({ x: PW / 2, y: 8 })).current;
  const later = useTimers();
  const at = (p: { moves: boolean[] } | null, n: number) => {
    if (!p || n < 0) return { x: PW / 2, y: 8 };
    const rights = p.moves.slice(0, n).filter(Boolean).length;
    return { x: PW / 2 + (rights - n / 2) * DX, y: TOP + GAP * n + (n === ROWS ? 18 : 0) };
  };
  const drop = () => {
    if (path) return;
    const p = plinkoPath(slots, prize.key, Math.random);
    setPath(p);
    if (reduced) { setStep(ROWS); pos.setValue(at(p, ROWS)); later(onReveal, 700); return; }
    for (let i = 0; i <= ROWS; i++) later(() => { setStep(i); Animated.timing(pos, { toValue: at(p, i), duration: 210, easing: Easing.bezier(0.4, 0, 0.6, 1), useNativeDriver: false }).start(); }, 120 + i * 230);
    later(onReveal, 120 + ROWS * 230 + 1500);
  };
  const done = step === ROWS;
  return (
    <Stage>
      <View accessible accessibilityRole="image" accessibilityLabel={`A Plinko board with ${slots.length} prize slots: ${slots.map((x) => x.short).join(', ')}`}>
        <Svg width={w} height={(w * PH) / PW} viewBox={`0 0 ${PW} ${PH}`}>
          <Rect width={PW} height={PH} rx={14} fill={color.black} />
          {Array.from({ length: ROWS }, (_, r) => Array.from({ length: r + 3 }, (_, k) => (
            <Circle key={`${r}-${k}`} cx={PW / 2 + (k - (r + 2) / 2) * DX} cy={TOP + GAP * r + GAP / 2} r={3.2} fill={color.white} opacity={0.85} />)))}
          {slots.map((x, i) => {
            const cx = PW / 2 + (i - ROWS / 2) * DX;
            const hit = done && path?.slot === i;
            return (
              <G key={i}>
                <Rect x={cx - DX / 2 + 2} y={PH - 40} width={DX - 4} height={32} rx={5} fill={hit ? color.white : i === Math.floor(ROWS / 2) ? color.red : G_.grey} />
                <SvgText x={cx} y={PH - 19} textAnchor="middle" fontSize={10.5 * shortScale(x.short)} fontWeight="800" fontFamily={font.displayHeavy} fill={hit ? color.red : color.white}>{x.short}</SvgText>
              </G>);
          })}
          <ACircle cx={pos.x} cy={pos.y} r={9} fill={color.red} stroke={color.white} strokeWidth={2.5} />
        </Svg>
      </View>
      <Live>{done ? <>It landed on <B>{prize.label}</B></> : path ? 'Bouncing...' : ''}</Live>
      <Button label="Drop the disc" onPress={drop} disabled={Boolean(path)} hint={path ? 'Wait for this drop to finish' : undefined} testID="game-action" style={s.play} />
    </Stage>
  );
}

// ---------------------------------------------------------------- the card pack
const FLIP_MS = 520;
function PackCardView({ i, n, up, prizeCard, title, hue, prize, reduced }: { i: number; n: number; up: boolean; prizeCard: boolean; title: string; hue: number; prize: PrizeWord; reduced: boolean }) {
  const flip = useRef(new Animated.Value(up ? 1 : 0)).current;
  const fan = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => { if (!reduced) Animated.timing(fan, { toValue: 1, duration: 300, delay: i * 40, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); }, [fan, i, reduced]);
  useEffect(() => { if (reduced) flip.setValue(up ? 1 : 0); else Animated.timing(flip, { toValue: up ? 1 : 0, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); }, [up, reduced, flip]);
  const off = i - (n - 1) / 2;
  const lifted = prizeCard && up;
  return (
    <Animated.View style={[s.pcard, { zIndex: lifted ? 10 : i, opacity: fan, transform: [
      { translateX: lifted ? 0 : off * 40 }, { translateY: Animated.add(fan.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }), lifted ? -14 : 0) },
      { rotate: lifted ? '0deg' : `${off * 7}deg` }, { scale: lifted ? 1.12 : 1 }] }]}>
      <Animated.View style={[s.pface, s.pback, { transform: [{ perspective: 900 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-180deg'] }) }] }]}>
        <Text style={s.pbackText}>CC</Text>
      </Animated.View>
      <Animated.View style={[s.pface, s.pfront, prizeCard && { borderColor: color.red }, { transform: [{ perspective: 900 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '0deg'] }) }] }]}>
        {prizeCard ? <><Text style={[s.pwin, prize.short.length > 4 && { fontSize: 20 }]} numberOfLines={1}>{prize.short}</Text><Text style={s.ptitle}>{prize.label}</Text></>
          : <><View style={[s.part, { backgroundColor: `hsl(${hue}, 70%, 55%)` }]}><View style={s.partCar} /></View><Text style={s.ptitle}>{title}</Text></>}
      </Animated.View>
    </Animated.View>
  );
}
export function Pack({ prize, reduced, onReveal }: GameProps) {
  const cards = useMemo(() => packCards(Math.random), []);
  const [torn, setTorn] = useState(0);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(0);
  const later = useTimers();
  const st = useRef({ torn: 0, open: false, w: 168, x0: 0, moved: false });
  const tearOpen = () => {
    if (st.current.open) return;
    st.current.open = true;
    setTorn(1); setOpen(true);
    if (reduced) { setShown(cards.length); later(onReveal, 600); return; }
    cards.forEach((_, i) => later(() => setShown(i + 1), 450 + i * FLIP_MS));
    later(onReveal, 450 + cards.length * FLIP_MS + 1100);
  };
  const tear = (t: number) => { st.current.torn = t; setTorn(t); if (t >= TORN) tearOpen(); };
  useNoSwipeBack();
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !st.current.open, onMoveShouldSetPanResponderCapture: () => !st.current.open,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => { st.current.x0 = e.nativeEvent.pageX; st.current.moved = false; },
    onPanResponderMove: (e) => { const t = tearProgress(st.current.x0, e.nativeEvent.pageX, st.current.w); if (t > 0.04) st.current.moved = true; if (t > st.current.torn) tear(t); },
    // a tap tears a third
    onPanResponderRelease: () => { if (!st.current.open && !st.current.moved) tear(Math.min(1, st.current.torn + 0.34)); }
  })).current;
  const last = shown === cards.length;
  const now = shown > 0 ? cards[shown - 1] : null;
  return (
    <Stage>
      <View style={s.pack}>
        {!open ? (
          <View style={s.sealed}>
            <View style={s.strip} {...pan.panHandlers} accessible accessibilityRole="button" accessibilityLabel="Tear the strip along the top of the pack"
              onAccessibilityTap={() => tear(Math.min(1, st.current.torn + 0.34))}>
              <View style={s.stripDash} />
              <View style={[s.tearLine, { width: `${torn * 100}%` }]} />
            </View>
            <View style={s.packFace} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={s.packBrand}>CarmaCars</Text>
              <Text style={s.packSub}>Discount pack</Text>
              <Text style={s.packCount}>5 cards inside</Text>
            </View>
          </View>
        ) : (
          <View style={{ width: '100%', height: '100%' }} accessibilityLabel="The cards in the pack">
            {cards.map((c, i) => <PackCardView key={i} i={i} n={cards.length} up={i < shown} prizeCard={c.kind === 'prize'} title={c.kind === 'art' ? c.title : ''} hue={c.kind === 'art' ? c.hue : 0} prize={prize} reduced={reduced} />)}
          </View>
        )}
      </View>
      <Live>{last ? <>The last card: <B>{prize.label}</B></> : now?.kind === 'art' ? `Card ${shown} of ${cards.length}: ${now.title}` : open ? 'Opening the pack...' : torn > 0 ? 'Keep tearing along the top' : 'Tear the strip along the top, or press the button'}</Live>
      <Button label="Tear it open" onPress={tearOpen} disabled={open} testID="game-action" style={s.play} />
      <Why why={open ? 'Already opened' : null} testID="why-pack-83" />
    </Stage>
  );
}

// ---------------------------------------------------------------- the coin
export function Coin({ prize, reduced, onReveal }: GameProps) {
  const [call, setCall] = useState<CoinSide | null>(null);
  const [side, setSide] = useState<CoinSide | null>(null);
  const spin = useRef(new Animated.Value(0)).current;
  const later = useTimers();
  const flip = (c: CoinSide) => {
    if (call) return;
    const r = coinFlip(Math.random);
    setCall(c);
    if (!reduced) Animated.timing(spin, { toValue: 1, duration: 300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start();
    later(() => setSide(r), reduced ? 50 : 300);
    later(onReveal, reduced ? 700 : 1600);
  };
  const tails = side === 'tails';
  return (
    <Stage>
      <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ marginTop: 24, transform: [
        { translateY: spin.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -70, 0] }) },
        { perspective: 600 }, { rotateY: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '1080deg'] }) }] }}>
        <View style={[s.coin, { backgroundColor: tails ? G_.coinDark : color.red }]}>
          <Text style={s.coinBig}>{tails ? '★' : 'CC'}</Text>
          <Text style={s.coinSmall}>{tails ? 'Tails' : 'Heads'}</Text>
        </View>
      </Animated.View>
      <Live>{side ? <>It landed on {side}. {side === call ? 'Good call!' : 'Not this time, but'} You win <B>{prize.label}</B></> : call ? `You called ${call}. Flipping...` : 'Call it: heads or tails?'}</Live>
      <View style={s.row2}>
        <Button label="Heads" onPress={() => flip('heads')} disabled={call !== null} hint={call !== null ? 'Wait for this flip to finish' : undefined} testID="game-action" style={{ flex: 1 }} />
        <Button label="Tails" variant="outline" onPress={() => flip('tails')} disabled={call !== null} hint={call !== null ? 'Wait for this flip to finish' : undefined} testID="game-call-tails" style={{ flex: 1 }} />
      </View>
    </Stage>
  );
}

// ---------------------------------------------------------------- the dice
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function Die({ n, rolling, reverse }: { n: number; rolling: boolean; reverse?: boolean }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!rolling) { v.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: reverse ? 290 : 300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [rolling, reverse, v]);
  return (
    <Animated.View accessible accessibilityRole="image" accessibilityLabel={`A die showing ${n}`} style={[s.die, { transform: [
      { translateY: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -18, 0] }) }, { rotate: v.interpolate({ inputRange: [0, 1], outputRange: reverse ? ['360deg', '0deg'] : ['0deg', '360deg'] }) }] }]}>
      {Array.from({ length: 9 }, (_, i) => <View key={i} style={s.pipCell}>{PIPS[n]!.includes(i) ? <View style={s.pip} /> : null}</View>)}
    </Animated.View>
  );
}
export function Dice({ prize, reduced, onReveal }: GameProps) {
  const [faces, setFaces] = useState<[number, number]>([1, 6]);
  const [state, setState] = useState<'idle' | 'rolling' | 'done'>('idle');
  const later = useTimers();
  const roll = () => {
    if (state !== 'idle') return;
    const end: [number, number] = [dieFace(Math.random), dieFace(Math.random)];
    if (reduced) { setFaces(end); setState('done'); later(onReveal, 700); return; }
    setState('rolling');
    for (let i = 0; i < 12; i++) later(() => setFaces([dieFace(Math.random), dieFace(Math.random)]), i * 110);
    later(() => { setFaces(end); setState('done'); }, 12 * 110 + 60);
    later(onReveal, 12 * 110 + 1500);
  };
  return (
    <Stage>
      <View style={{ flexDirection: 'row', gap: 22, marginTop: 40 }}>
        <Die n={faces[0]} rolling={state === 'rolling'} /><Die n={faces[1]} rolling={state === 'rolling'} reverse />
      </View>
      <Live>{state === 'done' ? <>You rolled {faces[0]} and {faces[1]}. Every roll wins <B>{prize.label}</B></> : state === 'rolling' ? 'Rolling...' : 'Roll the dice. Every roll wins.'}</Live>
      <Button label="Roll the dice" onPress={roll} disabled={state !== 'idle'} testID="game-action" style={s.play} />
    </Stage>
  );
}

// ---------------------------------------------------------------- the slot machine
const ROW = 44, REPEAT = 4;
function Reel({ strip, top, ms, reduced }: { strip: PrizeWord[]; top: number | null; ms: number; reduced: boolean }) {
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (top === null) return;
    if (reduced) { y.setValue(-top * ROW); return; }
    Animated.timing(y, { toValue: -top * ROW, duration: ms, easing: Easing.bezier(0.15, 0.7, 0.25, 1.04), useNativeDriver: true }).start();
  }, [top, ms, reduced, y]);
  return (
    <View style={s.reel}>
      <Animated.View style={{ transform: [{ translateY: y }] }}>
        {Array.from({ length: REPEAT }, (_, k) => strip.map((x, j) => (
          <View key={`${k}-${j}`} style={s.reelRow}><Text style={[s.reelText, x.key !== strip[0]!.key && { color: color.red }, x.short.length > 4 && { fontSize: 13 }]} numberOfLines={1}>{x.short}</Text></View>)))}
      </Animated.View>
    </View>
  );
}
export function Slots({ prize, prizes, reduced, onReveal }: GameProps) {
  const strip = useMemo(() => slotStrip(prizes), [prizes]);
  const [stops, setStops] = useState<number[] | null>(null);
  const [stopped, setStopped] = useState(0);
  const later = useTimers();
  const L = strip.length;
  const pull = () => {
    if (stops) return;
    setStops(slotStops(strip, prize.key, Math.random));
    if (reduced) { setStopped(3); later(onReveal, 700); return; }
    [1300, 1900, 2500].forEach((t, i) => later(() => setStopped(i + 1), t));
    later(onReveal, 3700);
  };
  const done = stopped === 3;
  return (
    <Stage>
      <View style={s.slots} accessible accessibilityRole="image" accessibilityLabel={done ? `Three reels showing ${prize.short}, ${prize.short}, ${prize.short}` : `Three slot reels with the prizes ${[...new Set(strip.map((x) => x.short))].join(', ')}`}>
        {[0, 1, 2].map((i) => <Reel key={i} strip={strip} top={stops ? (REPEAT - 1) * L + stops[i]! - 1 : null} ms={1300 + i * 600} reduced={reduced} />)}
        <View style={s.slotLine} pointerEvents="none" />
      </View>
      <Live>{done ? <>Three in a row: <B>{prize.label}</B></> : stops ? 'Spinning...' : 'Pull the lever. Every spin wins.'}</Live>
      <Button label="Pull the lever" onPress={pull} disabled={Boolean(stops)} hint={stops ? 'Wait for the reels to stop' : undefined} testID="game-action" style={s.play} />
    </Stage>
  );
}

// ---------------------------------------------------------------- the prize drop
const BALLS = [color.red, color.white, color.black, G_.pink, color.red, color.white, color.black];
export function Drop({ prize, reduced, onReveal }: GameProps) {
  const [phase, setPhase] = useState<'idle' | 'turning' | 'dropped' | 'open'>('idle');
  const turnV = useRef(new Animated.Value(0)).current;
  const dropV = useRef(new Animated.Value(0)).current;
  const openV = useRef(new Animated.Value(0)).current;
  const later = useTimers();
  const turn = () => {
    if (phase !== 'idle') return;
    if (reduced) { dropV.setValue(1); openV.setValue(1); setPhase('open'); later(onReveal, 700); return; }
    setPhase('turning');
    Animated.timing(turnV, { toValue: 1, duration: 300, useNativeDriver: true }).start();
    later(() => { setPhase('dropped'); Animated.timing(dropV, { toValue: 1, duration: 300, easing: Easing.bounce, useNativeDriver: true }).start(); }, 400);
    later(() => { setPhase('open'); Animated.timing(openV, { toValue: 1, duration: 300, useNativeDriver: true }).start(); }, 800);
    later(onReveal, 2000);
  };
  return (
    <Stage>
      <View style={s.drop} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={s.globe}>{BALLS.map((c, i) => <View key={i} style={[s.gball, { backgroundColor: c, left: 14 + ((i * 37) % 84), top: 34 + ((i * 23) % 50) }]} />)}</View>
        <View style={s.body}>
          <Animated.View style={[s.handle, { transform: [{ rotate: turnV.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]} />
          <View style={s.chute} />
        </View>
        <Animated.View style={[s.capsule, { opacity: dropV, transform: [{ translateY: dropV.interpolate({ inputRange: [0, 1], outputRange: [-40, 0] }) }] }]}>
          <Animated.View style={[s.capTop, { transform: [{ translateY: openV.interpolate({ inputRange: [0, 1], outputRange: [0, -22] }) }, { rotate: openV.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-20deg'] }) }] }]} />
          <Text style={s.capPrize} numberOfLines={1}>{phase === 'open' ? prize.short : ''}</Text>
          <View style={s.capBottom} />
        </Animated.View>
      </View>
      <Live>{phase === 'open' ? <>Your capsule holds <B>{prize.label}</B></> : phase === 'idle' ? 'Turn the handle for a prize capsule.' : 'Here it comes...'}</Live>
      <Button label="Turn the handle" onPress={turn} disabled={phase !== 'idle'} hint={phase !== 'idle' ? 'Wait for this drop to finish' : undefined} testID="game-action" style={s.play} />
    </Stage>
  );
}

// ---------------------------------------------------------------- the mystery boxes
function Box({ i, picked, open, short, onPick, disabled, reduced }: { i: number; picked: boolean; open: boolean; short: string; onPick: () => void; disabled: boolean; reduced: boolean }) {
  const shake = useRef(new Animated.Value(0)).current;
  const lid = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!picked || open || reduced) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(shake, { toValue: 1, duration: 70, useNativeDriver: true }), Animated.timing(shake, { toValue: -1, duration: 140, useNativeDriver: true }), Animated.timing(shake, { toValue: 0, duration: 70, useNativeDriver: true })]));
    loop.start();
    return () => { loop.stop(); shake.setValue(0); };
  }, [picked, open, reduced, shake]);
  useEffect(() => { if (open) { if (reduced) lid.setValue(1); else Animated.timing(lid, { toValue: 1, duration: 300, easing: Easing.out(Easing.back(1.5)), useNativeDriver: true }).start(); } }, [open, reduced, lid]);
  return (
    <Pressable onPress={onPick} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Box ${i + 1} of ${MYSTERY_BOXES}`} accessibilityState={{ disabled }}
      accessibilityHint={disabled ? 'You already picked one' : undefined} testID={`game-box-${i + 1}`} style={{ flex: 1, minHeight: TOUCH + 60, alignItems: 'center', justifyContent: 'flex-end' }}>
      <Animated.View style={{ alignItems: 'center', width: '100%', transform: [{ rotate: shake.interpolate({ inputRange: [-1, 1], outputRange: ['-6deg', '6deg'] }) }] }}>
        <Animated.View style={[s.lid, { transform: [{ translateY: lid.interpolate({ inputRange: [0, 1], outputRange: [0, -26] }) }, { rotate: lid.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-14deg'] }) }] }]} />
        <View style={s.boxBase}>
          {picked && open ? <Text style={[s.boxPrize, short.length > 4 && { fontSize: 14 }]} numberOfLines={1}>{short}</Text> : <Text style={s.boxQ}>?</Text>}
        </View>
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
    setPicked(i);
    later(() => setOpen(true), reduced ? 50 : 1100);
    later(onReveal, reduced ? 700 : 2500);
  };
  return (
    <Stage>
      <View style={{ flexDirection: 'row', gap: space.md, width: '100%', marginTop: space.lg }}>
        {Array.from({ length: MYSTERY_BOXES }, (_, i) => <Box key={i} i={i} picked={picked === i} open={open} short={prize.short} onPick={() => pick(i)} disabled={picked !== null} reduced={reduced} />)}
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
      <View style={s.row2}>
        {round.choices.map((g, i) => <Button key={g} label={String(g)} onPress={() => pick(g)} disabled={guess !== null} hint={guess !== null ? 'You already guessed' : undefined} style={{ flex: 1 }} testID={i === 0 ? 'game-action' : `game-guess-${i + 1}`} />)}
      </View>
    </Stage>
  );
}

// ---------------------------------------------------------------- the gas pump (face only: the Rewards game has no pump start)
export function Pump(_: GameProps) {
  return (
    <Stage>
      <View style={s.pump} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={s.pumpLabel}>Sale</Text>
        <Text style={s.pumpMeter} testID="pump-meter">{pumpMoney(0)}</Text>
        <Text style={s.pumpGoal}>Stop on {pumpMoney(PUMP_TARGET)}</Text>
      </View>
      <Live>Press Start, then Stop on exactly $100.00.</Live>
    </Stage>
  );
}

export const GAMES: Record<string, (p: GameProps) => ReactNode> = { wheel: Wheel, scratch: Scratch, blackjack: Blackjack, cups: Cups, plinko: Plinko, pack: Pack, coin: Coin, dice: Dice, slots: Slots, drop: Drop, mystery: Mystery, pump: Pump, jar: Jar };

const s = StyleSheet.create({
  stage: { minHeight: 300, gap: space.md, alignItems: 'center', width: '100%' },
  live: { ...type.body, fontFamily: font.semi, color: color.ink, textAlign: 'center', minHeight: 22 },
  play: { alignSelf: 'stretch', minHeight: 50 },
  row2: { flexDirection: 'row', gap: space.sm, alignSelf: 'stretch' },
  pin: { position: 'absolute', top: -6, left: '50%', marginLeft: -14, width: 0, height: 0, borderLeftWidth: 14, borderRightWidth: 14, borderTopWidth: 26, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: color.red },
  scratch: { borderRadius: 14, overflow: 'hidden', backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  scratchPrize: { fontFamily: font.displayHeavy, fontSize: 38, lineHeight: 40, color: color.white },
  scratchSmall: { fontFamily: font.semi, fontSize: 14, color: color.white, marginTop: 6 },
  table: { alignSelf: 'stretch', backgroundColor: G_.felt, borderRadius: 14, padding: 12, gap: 10 },
  handLabel: { fontFamily: font.semi, fontSize: 13, letterSpacing: 0.5, color: color.white },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, minHeight: 64 },
  card: { width: 44, height: 62, borderRadius: 6, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  cardDown: { backgroundColor: color.red, borderWidth: 3, borderColor: G_.down2 },
  cardText: { fontFamily: font.displayHeavy, fontSize: 17, color: color.black },
  cup: { position: 'absolute', bottom: 10, left: 0, height: 110 },
  ball: { position: 'absolute', bottom: 0, left: '50%', marginLeft: -15, width: 30, height: 30, borderRadius: 15, backgroundColor: color.black },
  cupPrize: { position: 'absolute', bottom: 36, left: -20, right: -20, textAlign: 'center', fontFamily: font.displayHeavy, fontSize: 18, color: color.red },
  pack: { width: '100%', maxWidth: 300, height: 250, alignItems: 'center', justifyContent: 'center' },
  sealed: { width: 168, height: 236, borderRadius: 12, overflow: 'hidden', backgroundColor: color.red, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)' },
  strip: { height: 44, minHeight: 44, backgroundColor: '#e6e6e6', justifyContent: 'flex-end' },
  stripDash: { position: 'absolute', left: 6, right: 6, bottom: 8, borderTopWidth: 2, borderStyle: 'dashed', borderColor: G_.silverText },
  tearLine: { height: 4, backgroundColor: color.black },
  packFace: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: G_.dark },
  packBrand: { fontFamily: font.displayHeavy, fontSize: 24, color: color.white },
  packSub: { fontFamily: font.semi, fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: color.white },
  packCount: { fontFamily: font.text, fontSize: 11, color: color.white, opacity: 0.85 },
  pcard: { position: 'absolute', left: '50%', top: 40, width: 104, height: 148, marginLeft: -52 },
  pface: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backfaceVisibility: 'hidden', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 7, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  pback: { backgroundColor: color.red, borderWidth: 3, borderColor: color.white },
  pbackText: { fontFamily: font.displayHeavy, fontSize: 22, color: color.white },
  pfront: { backgroundColor: color.white, borderWidth: 3, borderColor: color.black, gap: 6, padding: 8 },
  part: { width: 70, height: 54, borderRadius: 6, justifyContent: 'flex-end', padding: 9 },
  partCar: { height: 14, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: '#111111' },
  ptitle: { fontFamily: font.semi, fontSize: 11, lineHeight: 13, textAlign: 'center', color: color.black },
  pwin: { fontFamily: font.displayHeavy, fontSize: 27, color: color.red },
  coin: { width: 132, height: 132, borderRadius: 66, borderWidth: 6, borderColor: color.redPressed, alignItems: 'center', justifyContent: 'center' },
  coinBig: { fontFamily: font.displayHeavy, fontSize: 38, lineHeight: 40, color: color.white },
  coinSmall: { fontFamily: font.semi, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', color: color.white, marginTop: 4 },
  die: { width: 76, height: 76, borderRadius: 14, backgroundColor: color.white, borderWidth: 3, borderColor: color.black, padding: 9, flexDirection: 'row', flexWrap: 'wrap' },
  pipCell: { width: '33.33%', height: '33.33%', alignItems: 'center', justifyContent: 'center' },
  pip: { width: '78%', height: '78%', borderRadius: 99, backgroundColor: color.red },
  slots: { flexDirection: 'row', gap: 6, padding: 10, marginTop: 18, borderRadius: 16, backgroundColor: color.red, borderWidth: 3, borderColor: color.black },
  reel: { width: 82, height: 132, overflow: 'hidden', borderRadius: 8, backgroundColor: color.white },
  reelRow: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  reelText: { fontFamily: font.displayHeavy, fontSize: 18, color: color.black },
  slotLine: { position: 'absolute', left: 6, right: 6, top: 10 + 66 - 1, height: 2, backgroundColor: color.black, opacity: 0.5 },
  drop: { width: 160, height: 250, alignItems: 'center' },
  globe: { width: 120, height: 120, borderRadius: 60, borderWidth: 3, borderColor: color.black, backgroundColor: 'rgba(255,255,255,0.6)', overflow: 'hidden' },
  gball: { position: 'absolute', width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: color.black },
  body: { width: 120, height: 70, backgroundColor: color.red, borderTopLeftRadius: 8, borderTopRightRadius: 8, alignItems: 'center', justifyContent: 'space-around', flexDirection: 'row' },
  handle: { width: 30, height: 30, borderRadius: 15, backgroundColor: color.white, borderWidth: 6, borderColor: color.black },
  chute: { width: 30, height: 30, borderRadius: 6, backgroundColor: color.black },
  capsule: { marginTop: 6, width: 56, alignItems: 'center' },
  capTop: { width: 56, height: 22, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: color.red },
  capPrize: { fontFamily: font.displayHeavy, fontSize: 16, color: color.red, minHeight: 20 },
  capBottom: { width: 56, height: 22, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, backgroundColor: color.white, borderWidth: 2, borderColor: color.black },
  lid: { width: '92%', height: 18, borderRadius: 4, backgroundColor: color.redPressed, marginBottom: 2 },
  boxBase: { width: '80%', height: 62, borderRadius: 6, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  boxQ: { fontFamily: font.displayHeavy, fontSize: 26, color: color.white },
  boxPrize: { fontFamily: font.displayHeavy, fontSize: 20, color: color.white },
  jar: { width: 150, height: 190, marginTop: 4 },
  jarLid: { position: 'absolute', left: 14, right: 14, top: 0, height: 22, backgroundColor: color.red, borderWidth: 3, borderColor: color.black, borderRadius: 6, zIndex: 2 },
  jarGlass: { position: 'absolute', left: 0, right: 0, top: 20, bottom: 0, borderWidth: 4, borderColor: color.black, borderTopLeftRadius: 14, borderTopRightRadius: 14, borderBottomLeftRadius: 22, borderBottomRightRadius: 22, backgroundColor: '#f4f9ff', overflow: 'hidden' },
  cookie: { position: 'absolute', width: 17, height: 17, borderRadius: 9, backgroundColor: '#b8793a', borderWidth: 1.5, borderColor: '#6b3f17' },
  jarCount: { position: 'absolute', right: -6, bottom: -6, minWidth: 48, paddingVertical: 4, paddingHorizontal: 10, textAlign: 'center', overflow: 'hidden', backgroundColor: color.black, color: color.white, borderRadius: 999, fontFamily: font.displayHeavy, fontSize: 20, fontVariant: ['tabular-nums'], zIndex: 3 },
  pump: { width: 200, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.black, alignItems: 'center', gap: 6 },
  pumpLabel: { fontFamily: font.semi, fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', color: color.white },
  pumpMeter: { fontFamily: font.displayHeavy, fontSize: 34, color: color.white, fontVariant: ['tabular-nums'] },
  pumpGoal: { fontFamily: font.text, fontSize: 13, color: color.white }
});
