import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { useWindow } from '@/ui/layout';
import Svg, { Circle, Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/app-state';
import { usePortalAct } from '@/api/portal';
import { Button, Card, Notice, useReducedMotion } from '@/ui/kit';
import { color, font, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Rolling } from './AnimatedNumber';
import { GAMES } from './games';
import { Why } from './Why';
import { GAME_TITLE } from '../../../../../../web/src/features/app-words/owner-money.ts';
import { gameLine, pointsWhere, PRACTICE, practicePlay, type GamePlay, type GamePortal, type GameState } from './rules';

// features/rewards/RewardsGameClient.tsx: the game card in Rewards. Play asks the database for a play (the day's cap,
// the prize drawn there, the points credited there); then the game of that play runs here only to show the prize, and
// the balance rolls up to the new total with the confetti (the website's "tier" moment). A double tap never plays twice
// (the button is busy, the database locks).
const TITLE = GAME_TITLE;

/** features/motion/moment.ts "tier": the ring bursts round the check and the confetti falls; 1600 ms, fading over the
 *  last 300; over the card, never blocking it. Nothing plays with Reduce Motion. */
const MOMENT_MS = 1600;
const HUE = [color.red, color.white, color.quiet];
const pieces = Array.from({ length: 40 }, (_, i) => ({ x: Math.round(((i * 37) % 100) * 10) / 10, delay: (i % 7) * 40, rot: (i * 53) % 360, hue: HUE[i % 3]!, drift: ((i * 29) % 40) - 20 }));
function TierMoment({ onDone }: { onDone: () => void }) {
  const { width, height } = useWindow();
  const t = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(t, { toValue: 1, duration: MOMENT_MS - 300, easing: Easing.linear, useNativeDriver: true }),
      Animated.sequence([Animated.delay(MOMENT_MS - 300), Animated.timing(out, { toValue: 0, duration: 300, useNativeDriver: true })])
    ]).start(() => onDone());
  }, [t, out, onDone]);
  const pop = t.interpolate({ inputRange: [0, 0.12, 0.2, 1], outputRange: [0.4, 1.12, 1, 1] });
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, s.moment, { opacity: out }]}>
      <Animated.View style={[s.ring, { opacity: t.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0.9, 0, 0] }), transform: [{ scale: t.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0.6, 2.2, 2.2] }) }] }]} />
      <Animated.View style={{ transform: [{ scale: pop }] }}>
        <Svg width={72} height={72} viewBox="0 0 64 64"><Circle cx={32} cy={32} r={29} fill={color.red} /><Path d="M19 33l9 9 18-20" fill="none" stroke={color.white} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" /></Svg>
      </Animated.View>
      {pieces.map((p, i) => {
        const start = p.delay / (MOMENT_MS - 300);
        return (
          <Animated.View key={i} style={[s.bit, { backgroundColor: p.hue, left: (p.x / 100) * width, transform: [
            { translateY: t.interpolate({ inputRange: [0, start, 1], outputRange: [-20, -20, height * 0.9] }) },
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, (p.drift / 100) * width] }) },
            { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.rot + 360}deg`] }) }] }]} />);
      })}
    </Animated.View>
  );
}

export const RewardsGameClient: ClientComp<{ portal: GamePortal; initial: GameState; practice?: boolean }> = ({ p }) => {
  const act = usePortalAct();
  // REQ-1253: Preview as is read only, so a play there was refused: it is a practice game instead
  const practice = !!useApp().preview || !!p.practice;
  const reduced = useReducedMotion();
  const portal = p.portal;
  const [st, setS] = useState<GameState>(p.initial);
  const [play, setPlay] = useState<GamePlay | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [moment, setMoment] = useState(0);
  const shown = play && revealed ? play : st;
  const points = shown.has_account ? shown.balance ?? 0 : shown.waiting;

  const go = async () => {
    if (busy) return;
    setError(null);
    if (practice) { once.current = false; setRevealed(false); setPlay(practicePlay(st, Object.keys(GAMES))); return; }
    setBusy(true);
    const r = await act<GamePlay>('fn', 'smisc.rewardsGame', { portal });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    once.current = false;
    setRevealed(false);
    setPlay(r.data);
  };
  // one reveal per play (the game's own end and Skip may both call it)
  const once = useRef(false);
  const reveal = () => {
    if (once.current) return;
    once.current = true;
    setRevealed(true);
    if (play) setS(play);
    if (!reduced) setMoment((n) => n + 1);
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  };
  const disabled = !st.on || (!practice && st.left <= 0);
  const Game = play ? GAMES[play.game] : undefined;
  return (
    <Card testID="rewards-game" style={{ overflow: 'hidden' }}>
      <View style={s.head}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.eyebrow, { color: color.red }]}>Today's game</Text>
          <Text accessibilityRole="header" style={type.h3}>Play for Rewards points</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }} testID="rewards-game-points">
          <Rolling value={points} style={s.points} />
          <Text style={type.small}>{shown.has_account ? 'points' : 'points saved'}</Text>
        </View>
      </View>
      <View style={s.prizes} accessibilityLabel="What a game can win">
        {st.prizes.map((x) => <View key={x.key} style={s.prize}><Text style={type.label}>{x.label}</Text></View>)}
      </View>
      {play && Game && !revealed ? (
        <View style={s.stage} testID="rewards-game-stage">
          <Text style={[type.small, { color: color.body }]}><Text style={{ fontFamily: font.semi, color: color.ink }}>{TITLE[play.game] ?? 'Play'}</Text>: the prize is already yours, the game shows it.</Text>
          <Game prize={play.prize} prizes={st.prizes} reduced={reduced} onReveal={reveal} />
          <Button label="Skip to my prize" variant="ghost" onPress={reveal} testID="rewards-game-skip" />
        </View>
      ) : null}
      {play && revealed ? (
        <View style={s.won} accessibilityLiveRegion="polite" testID="rewards-game-won">
          <Text style={type.h2}>+{play.prize.points.toLocaleString('en-CA')} points</Text>
          <Text style={type.small}>{practice ? PRACTICE.won : play.credited ? 'Added to your points.' : pointsWhere(play, portal)}</Text>
        </View>
      ) : null}
      {!play || revealed ? (
        <View style={{ marginTop: space.sm }}>
          <Button label={st.played_today > 0 && st.left > 0 ? 'Play again' : 'Play now'} onPress={() => void go()} disabled={disabled} busy={busy}
            hint={!st.on ? 'The games are off for now' : disabled ? 'Come back tomorrow' : undefined} testID="rewards-game-play" />
          <Why why={!st.on ? 'The games are off for now' : disabled ? 'Come back tomorrow' : null} testID="why-rewards-game" />
        </View>
      ) : null}
      <Text style={[type.small, { marginTop: space.sm }]} testID="rewards-game-line">{practice && st.on ? PRACTICE.line : gameLine(st)}</Text>
      {error ? <View style={{ marginTop: space.sm }} testID="rewards-game-error"><Notice tone="warn">{error}</Notice></View> : null}
      <Text style={[type.small, { fontSize: 12, marginTop: space.sm }]}>{pointsWhere(st, portal)} Points are never cash: they come off a rental charge only, from 500 points. Free to play, no purchase needed. CarmaCars runs the game{Platform.OS === 'ios' ? '; Apple is not a sponsor and has no part in it' : ''}.</Text>
      {moment ? <TierMoment key={moment} onDone={() => setMoment(0)} /> : null}
    </Card>
  );
};

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, marginBottom: space.md },
  points: { fontFamily: font.displayHeavy, fontSize: 30, lineHeight: 34, color: color.ink },
  prizes: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginBottom: space.md },
  prize: { paddingHorizontal: space.sm, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: color.field, borderWidth: 1, borderColor: color.line },
  stage: { gap: space.md, paddingTop: space.sm },
  won: { alignItems: 'center', gap: 4, padding: space.lg, borderRadius: radius.md, backgroundColor: color.redSoft },
  moment: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: color.red },
  bit: { position: 'absolute', top: 0, width: 8, height: 12, borderRadius: 2 }
});
