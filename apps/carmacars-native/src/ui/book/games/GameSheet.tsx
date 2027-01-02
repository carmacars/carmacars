import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Modal } from '@/ui/modal';
import * as Haptics from 'expo-haptics';
import { useApp } from '@/app-state';
import { claimProblems, GAME_WORDS, isReplay, pumpMoney, PUMP_TARGET, SHORT_TERMS, wonWords, type GameKind, type PrizeWord, type PumpKnots } from '@/logic/book/web';
import { color, font, radius, space, type } from '@/theme';
import { Icon } from '@/ui/icons';
import { Button, Field } from '@/ui/kit';
import { GAME_VIEWS, type Prize, type PumpApi } from './kinds';
import { memory, rememberClaim, rememberSeen, SESSION, visitorId } from './memory';

// The game card of the request form (the website's GamePopup.tsx, context "booking"): a bottom sheet over the form, always
// closable. The database draws the prize when the play starts; the game only shows it. Then the first name and email
// (filled from the form; a signed-in renter's code goes to their account's email) get the code, which goes on this
// booking request at once. A replay prize starts a second game; a signed-in winner may take Rewards points instead; the
// gas pump has no prize when it stops off $100.00. Everything goes through book.game (the website's /api/games).
export type Claimed = { code: string; prize_label: string; applies_to: string; expires: string; email: string; again_after?: string | null };
interface Play { ok: boolean; reason?: string; again_after?: string; token: string; game: GameKind; prize: Prize; prizes: PrizeWord[]; revealed?: boolean; second?: boolean; saved?: boolean;
  account?: { first: string | null; email: string } }
type Stage = 'ready' | 'playing' | 'won' | 'claimed' | 'lost' | 'points';
const CONFETTI = [color.red, color.black, color.white, '#ff6a70', '#ffd23f', '#6ec6ff'];

/** A rare prize: a burst of confetti over the card (never with Reduce Motion). */
function Confetti() {
  const fall = useRef(Array.from({ length: 36 }, () => new Animated.Value(0))).current;
  useEffect(() => { Animated.parallel(fall.map((v, i) => Animated.sequence([Animated.delay((i % 9) * 70), Animated.timing(v, { toValue: 1, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: true })]))).start(); }, [fall]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {fall.map((v, i) => (
        <Animated.View key={i} style={{ position: 'absolute', top: -12, left: `${(i * 37) % 100}%`, width: 8, height: 12, borderRadius: 2, backgroundColor: CONFETTI[i % CONFETTI.length],
          opacity: v.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 1, 0] }),
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, 420] }) }, { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${(i % 2 ? 1 : -1) * (180 + (i * 53) % 360)}deg`] }) }] }} />))}
    </View>
  );
}

export function GameSheet({ prefill, applied, reduced, onDone, onClaimed }: {
  prefill: { first: string; email: string; phone: string }; applied?: string; reduced: boolean; onDone: (how: 'closed' | 'claimed' | 'failed') => void; onClaimed: (c: Claimed) => void;
}) {
  const { api, open } = useApp();
  const [play, setPlay] = useState<Play | null>(null);
  const [stage, setStage] = useState<Stage>('ready');
  const [saved, setSaved] = useState(false);
  const [offer, setOffer] = useState<number | null>(null);
  const [pointsGot, setPointsGot] = useState<number | null>(null);
  const [lostAt, setLostAt] = useState<number | null>(null);
  const [form, setForm] = useState({ first: prefill.first, email: prefill.email, phone: prefill.phone });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [claimed, setClaimed] = useState<Claimed | null>(null);
  const game = (action: 'start' | 'reveal' | 'pump' | 'points' | 'claim', p: Record<string, unknown>) => api.call('book.game', { body: { action, p } });
  const startPlay = async (extra: Record<string, unknown> = {}): Promise<Play | null> => {
    const p = { vid: await visitorId(), sid: SESSION, device: 'phone', path: '/book', trigger: 'booking', seen: (await memory()).seen ?? [], context: 'booking', ...extra };
    const r = await game('start', p);
    return r.ok ? (r.data as unknown as Play | null) : null;
  };

  useEffect(() => {
    let live = true;
    // one more try after a moment if the network dropped the first
    void (async () => {
      let r = await startPlay();
      if (!r) { await new Promise((ok) => setTimeout(ok, 3000)); r = await startPlay(); }
      if (!live) return;
      if (!r?.ok || !GAME_VIEWS[r.game]) { if (r?.reason === 'claimed') void rememberClaim(r.again_after); onDone('failed'); return; }
      if (r.account) setForm((f) => ({ ...f, first: f.first || r.account?.first || '', email: r.account?.email ?? f.email }));
      setPlay(r);
      // a prize won in an earlier game and not claimed: its claim form under "Your ... is saved", never a new win
      if (r.saved || r.revealed) { setSaved(true); setStage('won'); return; }
      void rememberSeen(r.game);
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // signed in and a discount won: what the points would be (null: a code only)
  useEffect(() => {
    if (stage !== 'won' || !play?.account || isReplay(play.prize)) return;
    let live = true;
    void game('points', { token: play.token, dry: true }).then((r) => { const j = r.ok ? (r.data as { ok?: boolean; points?: number } | null) : null; if (live) setOffer(j?.ok && j.points ? j.points : null); });
    return () => { live = false; };
  }, [stage, play]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => onDone(stage === 'claimed' ? 'claimed' : 'closed');
  const revealed = useRef(() => undefined as void);
  revealed.current = () => {
    setStage('won');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    if (play) void game('reveal', { token: play.token });
  };
  const lost = useRef((_c: number) => undefined as void);
  lost.current = (c: number) => { setLostAt(c); setStage('lost'); };
  const pump: PumpApi = {
    go: async () => {
      const r = play ? await game('pump', { token: play.token, step: 'go' }) : null;
      const j = r?.ok ? (r.data as { ok?: boolean; knots?: PumpKnots } | null) : null;
      return j?.ok && Array.isArray(j.knots) ? j.knots : null;
    },
    stop: async (ms) => {
      const r = play ? await game('pump', { token: play.token, step: 'stop', ms }) : null;
      const j = r?.ok ? (r.data as { ok?: boolean; cents?: number; won?: boolean } | null) : null;
      return j?.ok && typeof j.cents === 'number' ? { cents: j.cents, won: j.won === true } : null;
    }
  };
  const takePoints = async () => {
    if (!play || busy) return;
    setBusy(true); setFailure('');
    const r = await game('points', { token: play.token });
    setBusy(false);
    const j = r.ok ? (r.data as { ok?: boolean; points?: number; message?: string } | null) : null;
    if (!r.ok) { setFailure(r.code === 'offline' ? 'We could not add the points. Check your connection and try again.' : r.message); return; }
    if (!j?.ok || !j.points) { setFailure(j?.message ?? 'We could not add the points. Please try again.'); return; }
    setPointsGot(j.points); setStage('points'); void rememberClaim(null);
  };
  // the replay prize: the server starts the second game (another game, a prize that is a discount)
  const again = async () => {
    if (!play || busy) return;
    setBusy(true); setFailure('');
    const r = await startPlay({ replay_of: play.token });
    setBusy(false);
    if (!r?.ok || !GAME_VIEWS[r.game]) { setFailure('We could not start your next game. Please try again.'); return; }
    setPlay(r); setSaved(false); setStage('playing'); void rememberSeen(r.game);
  };
  const claim = async () => {
    if (!play || busy) return;
    const p = claimProblems(form);
    setErrors(p); setFailure('');
    if (Object.keys(p).length) return;
    setBusy(true);
    const r = await game('claim', { token: play.token, first_name: form.first.trim(), email: form.email.trim(), phone: form.phone.trim(), marketing: false, sid: SESSION, cars_viewed: 0, pages_viewed: 0, seconds: 0 });
    setBusy(false);
    if (!r.ok) { setFailure(r.code === 'offline' || r.code === 'timeout' ? 'We could not send the code. Check your connection and try again.' : r.message); return; }
    const j = r.data as ({ ok: true } & Claimed) | { ok: false; error?: string; message?: string; again_after?: string } | null;
    if (!j?.ok) {
      if (j?.error && ['first_name', 'email', 'phone'].includes(j.error)) setErrors({ [j.error === 'first_name' ? 'first' : j.error]: j.message ?? 'Check this field.' });
      else setFailure(j?.message ?? 'We could not send the code. Please try again.');
      if (j?.error === 'email_used' || j?.error === 'device_used' || j?.error === 'claimed') void rememberClaim(j.again_after);
      return;
    }
    setClaimed(j); setStage('claimed');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    void rememberClaim(j.again_after, { code: j.code, codeUntil: j.expires });
    onClaimed(j);
  };

  if (!play) return null;
  const g = GAME_WORDS[play.game];
  const View_ = GAME_VIEWS[play.game];
  const account = play.account;
  const replay = isReplay(play.prize);
  const prize = play.prize;
  const title = stage === 'claimed' ? 'Your discount is on' : stage === 'lost' ? 'So close' : stage === 'points' ? 'Points added' : stage === 'won' ? wonWords(prize, saved ? 'saved' : 'new') : play.second ? `Your second go: ${g.title}` : g.title;
  const Fine = ({ extra }: { extra?: string }) => (
    <Text style={s.fine}>{extra}{SHORT_TERMS} <Text style={s.link} accessibilityRole="link" onPress={() => open('/terms')}>Full terms</Text>{extra ? <> and <Text style={s.link} accessibilityRole="link" onPress={() => open('/privacy')}>Privacy</Text></> : null}.{Platform.OS === 'ios' ? ' CarmaCars runs the game; Apple is not a sponsor and has no part in it.' : ''}</Text>
  );
  return (
    <Modal visible transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={close}>
      <Pressable style={s.scrim} onPress={close} accessibilityLabel="Close the game and go on with the booking" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.sheet} testID="game">
        <View style={s.head}>
          <View style={{ flex: 1 }}>
            <Text style={s.kicker}>A discount on this booking</Text>
            <Text accessibilityRole="header" style={s.title}>{title}</Text>
          </View>
          <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close the game and go on with the booking" hitSlop={8} style={s.x} testID="game-close"><Icon name="close" tint={color.white} size={26} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {stage === 'ready' ? (<>
            <Text style={type.body}>{g.pitch}</Text>
            <Button label="Play now" onPress={() => setStage('playing')} style={s.play} testID="game-play" />
            <Fine />
          </>) : null}
          {stage === 'playing' ? <View_ prize={prize} prizes={play.prizes} reduced={reduced} onReveal={() => revealed.current()} pump={play.game === 'pump' ? pump : undefined} onLose={(c) => lost.current(c)} /> : null}
          {stage === 'points' && pointsGot !== null ? (<>
            <Text style={type.body} accessibilityLiveRegion="polite"><Text style={{ fontFamily: font.semi, color: color.ink }}>{pointsGot.toLocaleString('en-CA')} points</Text> are in your Rewards. Use them from 500 points on a rental.</Text>
            <View style={s.row}>
              <Button label="See my Rewards" onPress={() => { onDone('claimed'); open('/account/rewards'); }} style={{ flex: 1 }} />
              <Button label="Back to my booking" variant="outline" onPress={close} style={{ flex: 1 }} />
            </View>
          </>) : null}
          {stage === 'lost' ? (<>
            <Text style={type.body} accessibilityLiveRegion="polite" testID="game-lost">You stopped the pump at {pumpMoney(lostAt ?? 0)}. Only exactly {pumpMoney(PUMP_TARGET)} wins, so this game has no prize. Another game comes your way later.</Text>
            <Button label="Back to my booking" onPress={close} style={s.play} testID="game-lost-close" />
          </>) : null}
          {stage === 'won' && replay ? (<>
            <Text style={type.body} accessibilityLiveRegion="polite">{saved ? 'Your free replay is still here.' : 'One more game, on us.'} Your next game always ends in a discount on this booking.</Text>
            <Button label={busy ? 'Starting...' : 'Play again'} onPress={() => void again()} busy={busy} style={s.play} testID="game-replay" />
            {failure ? <Text style={s.err} accessibilityRole="alert">{failure}</Text> : null}
            <Fine />
          </>) : null}
          {stage === 'won' && !replay ? (<>
            {prize.rare && !saved ? <Text style={s.rare} testID="game-rare">A rare prize</Text> : null}
            <Text style={[type.body, prize.rare && s.holo]} accessibilityLiveRegion="polite">
              <Text style={{ fontFamily: font.displayHeavy, fontSize: 20, color: color.red }}>{prize.label}</Text> {/free day/.test(prize.label) ? 'on ' : ''}this booking{prize.min_days ? ` of ${prize.min_days} days or more` : ''}. {account ? `We put the code on this booking and send it to ${account.email}.` : 'Where should we send your code? It goes on this booking at once.'}
            </Text>
            <Field label="First name" value={form.first} onChangeText={(v) => setForm({ ...form, first: v })} error={errors.first} autoComplete="given-name" textContentType="givenName" autoCapitalize="words" />
            {!account ? (<>
              <Field label="Email" value={form.email} onChangeText={(v) => setForm({ ...form, email: v })} error={errors.email} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
              <Field label="Mobile (optional, for a faster booking)" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} error={errors.phone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" />
            </>) : null}
            <Button label={busy ? 'Sending...' : 'Apply my discount'} onPress={() => void claim()} busy={busy} style={s.play} testID="game-get-code" />
            {offer ? <Button label={`Take ${offer.toLocaleString('en-CA')} Rewards points instead`} variant="outline" onPress={() => void takePoints()} disabled={busy} hint={busy ? 'Wait for this to finish' : undefined} style={s.play} testID="game-take-points" /> : null}
            {offer ? <Text style={s.fine}>Pick one: the code or the points, not both.</Text> : null}
            {failure ? <Text style={s.err} accessibilityRole="alert">{failure}</Text> : null}
            <Fine extra="We email the code too. " />
            {!account ? <Text style={s.fine} testID="game-rewards-note">Sign in to play more free games in Rewards and win more discounts.</Text> : null}
          </>) : null}
          {stage === 'claimed' && claimed ? (<>
            <View style={s.codebox}><Text style={s.code} selectable testID="game-code" accessibilityLabel={`Your code: ${claimed.code}`}>{claimed.code}</Text></View>
            <Text style={type.body}>{claimed.prize_label} {claimed.applies_to}. Good until {claimed.expires}. We sent it to {claimed.email} too.</Text>
            <Text style={type.body} accessibilityLiveRegion="polite" testID="game-applied">{applied || 'The code is on this booking request. The price beside the form shows it.'}</Text>
            <Button label="Back to my booking" onPress={close} style={s.play} testID="game-continue" />
          </>) : null}
        </ScrollView>
        {stage === 'won' && !saved && prize.rare && !reduced ? <Confetti /> : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { maxHeight: '85%', backgroundColor: color.white, borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: space.lg, paddingBottom: space.md, backgroundColor: color.black },
  kicker: { ...type.eyebrow, color: color.redOnInk },
  title: { fontFamily: font.displayHeavy, fontSize: 22, lineHeight: 25, color: color.white, marginTop: 2 },
  x: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: -8, marginRight: -8 },
  body: { padding: space.lg, paddingBottom: space.xxl, gap: space.md },
  play: { alignSelf: 'stretch', minHeight: 50 },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  fine: { ...type.small, fontSize: 12, lineHeight: 17 },
  link: { color: color.red, fontFamily: font.semi },
  err: { ...type.small, color: color.redPressed },
  rare: { ...type.label, color: color.red, letterSpacing: 1, textTransform: 'uppercase' },
  holo: { padding: space.md, borderRadius: radius.md, borderWidth: 2, borderColor: color.black, backgroundColor: color.redSoft },
  codebox: { padding: space.lg, alignItems: 'center', borderWidth: 2, borderStyle: 'dashed', borderColor: color.red, borderRadius: 12, backgroundColor: color.redSoft },
  code: { fontFamily: font.displayHeavy, fontSize: 28, letterSpacing: 1.6, color: color.ink }
});
