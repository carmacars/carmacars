import { useEffect, useState } from 'react';
import { Platform, Share, StyleSheet, Text, View, Animated } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Svg, { Path, Rect } from 'react-native-svg';
import { useAct, useApp, useLoad } from '@/app-state';
import { dollars, fmtDay, pct } from '@/logic/owner-money';
import { color, font, motion, radius, space, type } from '@/theme';
import { Appear, Badge, Busy, Button, Card, Chip, Empty, Field, H1, Notice, Row, Screen, Small, Wrap, useReducedMotion } from '@/ui/kit';
import { More, Purpose, RollNumber } from '@/ui/owner-money';
import { GAME, REWARD_ACTIONS, REWARDS, SHIRT_SIZES } from '../../../../web/src/features/app-words/owner-money.ts';

// Rewards (web app/owner/rewards/page.tsx, release 48): the game for Rewards points, the fleet discount while the owner's car is
// out and the free upgrade to ask for, the friends and family code with its link and QR, the merch kits (a button, never
// automatic), the credit for referring an owner, the birthday credit and perks, and every reward so far.
type KitKind = 'merch_kit' | 'merch_kit_premium';
interface Address { name: string | null; line1: string | null; line2: string | null; city: string | null; province: string | null; postal_code: string | null; phone: string | null }
interface Rewards {
  on: boolean; why?: string; months?: number;
  fleet?: { bps: number; code: string | null; car_down_now: boolean; cars: Array<{ vehicle_id: string; name: string }> };
  upgrade?: { id: string; status: string; created_at: string; decision_note: string | null; code: string | null; amount_cents: number | null; valid_until: string | null } | null;
  friends?: { bps: number; kickback_bps: number; code: string; link: string; rentals: number; earned_cents: number; recent: Array<{ booking_number: string; at: string; kickback_cents: number | null }> };
  refer_owner?: { cents: number; link: string; from?: string; referred: Array<{ name: string }> };
  milestones?: Array<{ kind: KitKind; name: string; months: number }>;
  address?: Address;
  birthday?: { cents: number; known: boolean; code: { code: string; valid_until: string | null } | null };
  perks?: Array<{ name: string; detail: string }>;
  history?: Array<{ at: string; title: string; detail: string | null; amount_cents: number | null }>;
  rules?: string[];
}
interface Game { on: boolean; left: number; played_today: number; has_account: boolean; balance: number | null; waiting: number; prizes: Array<{ key: string; label: string }>; line: string; where: string }
interface Play extends Game { game: string; prize: { points: number }; credited: boolean }
interface Extra { game: Game | null; qr: string[] | null; view: { headline: string; milestones: Record<string, { state: 'shipped' | 'requested' | 'ready' | 'waiting'; line: string; fill: number }>; referred: string[]; refer_words: string } | null }
type Res<T> = Promise<{ ok: true; data: T } | { ok: false; code: string; message: string }>;

export default function RewardsScreen() {
  const { api } = useApp();
  const router = useRouter();
  const r = useLoad<Rewards>('owner.rewards', () => api.call('owner.rewards') as Res<Rewards>);
  const x = useLoad<Extra>('owner.rewardsExtra', () => api.call('owner.rewardsExtra') as Res<Extra>);
  const reload = () => { r.reload(); x.reload(); };
  if (r.loading || x.loading) return <Busy label="Loading your rewards" shape="cards" rows={2} />;
  if (!r.data) {
    return <Screen testID="or-error"><Stack.Screen options={{ title: REWARDS.title }} /><Empty title={REWARDS.errorTitle} body={REWARDS.errorBody} action={<Button label="Try again" variant="outline" onPress={reload} />} /></Screen>;
  }
  const d = r.data;
  if (!d.on) return <Screen testID="or-off"><Stack.Screen options={{ title: REWARDS.title }} /><H1>{REWARDS.title}</H1><Card><Text style={type.body}>{d.why ?? REWARDS.off}</Text></Card></Screen>;
  const v = x.data?.view;
  const fleet = d.fleet!; const fr = d.friends!; const ro = d.refer_owner!; const bd = d.birthday!;
  return (
    <Screen onRefresh={reload} refreshing={r.refreshing || x.refreshing} testID="owner-rewards">
      <Stack.Screen options={{ title: REWARDS.title }} />
      <H1>{REWARDS.title}</H1>
      {v ? <Purpose>{v.headline}</Purpose> : null}
      {x.data?.game ? <GameCard initial={x.data.game} /> : null}

      <Appear><Card testID="or-fleet">
        <Text style={s.eyebrow}>{REWARDS.fleetEyebrow}</Text>
        <Text style={type.h2}>{REWARDS.fleetTitle(pct(fleet.bps))}</Text>
        <Small style={{ marginVertical: space.sm }}>{REWARDS.fleetBody}</Small>
        {fleet.code ? <Code label={REWARDS.yourCode} value={fleet.code} copy={REWARDS.copyCode} testID="or-fleet-code" /> : <Small>{REWARDS.making}</Small>}
        <Text style={[type.small, { color: color.body, marginVertical: space.sm }]}>{fleet.car_down_now ? REWARDS.downNow : REWARDS.availableNow}</Text>
        <Button label={REWARDS.findCar} onPress={() => router.push('/cars' as never)} testID="or-fleet-book" />
        <View style={s.sub}>
          <Text style={type.h3}>{REWARDS.repairTitle}</Text>
          <Upgrade d={d} onDone={reload} />
        </View>
      </Card></Appear>

      <Appear delay={50}><Card testID="or-friends">
        <Text style={s.eyebrow}>{REWARDS.ffEyebrow}</Text>
        <Text style={type.h2}>{REWARDS.ffTitle(pct(fr.bps))}</Text>
        <Small style={{ marginVertical: space.sm }}>{REWARDS.ffBody(pct(fr.kickback_bps))}</Small>
        <Code label={REWARDS.code} value={fr.code} copy={REWARDS.copyCode} testID="or-ff-code" />
        <Code label={REWARDS.link} value={fr.link.replace(/^https?:\/\//, '')} share={fr.link} copy={REWARDS.copyLink} testID="or-ff-link" />
        {x.data?.qr ? <Qr rows={x.data.qr} label={REWARDS.qr} /> : null}
        <Row style={{ gap: space.xl, marginTop: space.md }}>
          <View><Text style={type.label}>{REWARDS.rented}</Text><Text style={type.h2} testID="or-ff-rentals">{fr.rentals}</Text></View>
          <View><Text style={type.label}>{REWARDS.earned}</Text><Text style={type.h2}>{dollars(fr.earned_cents)}</Text></View>
        </Row>
        {fr.recent.length ? <View accessibilityLabel={REWARDS.rentalsWith} style={{ marginTop: space.sm }}>{fr.recent.map((b) => (
          <View key={b.booking_number} style={s.row}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{b.booking_number}</Text>
            <Small>{fmtDay(b.at)}{b.kickback_cents ? REWARDS.youEarn(dollars(b.kickback_cents)) : REWARDS.shareLater}</Small></View>))}</View> : null}
      </Card></Appear>

      <Appear delay={100}><Card testID="or-milestones">
        <Text style={s.eyebrow}>{REWARDS.msEyebrow}</Text>
        <Text style={[type.h2, { marginBottom: space.sm }]}>{REWARDS.months(d.months ?? 0)}</Text>
        {(d.milestones ?? []).map((m) => {
          const st = v?.milestones[m.kind];
          return (
            <View key={m.kind} style={{ marginBottom: space.md }} testID={`or-ms-${m.kind}`}>
              <Row style={{ justifyContent: 'space-between' }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{m.name}</Text>
                <Badge tone="muted" label={st?.state === 'shipped' ? REWARDS.shipped : st?.state === 'requested' ? REWARDS.gettingReady : st?.state === 'ready' ? REWARDS.ready : REWARDS.atMonths(m.months)} /></Row>
              <Progress fill={st?.fill ?? 0} label={`${m.name}: ${m.months} months`} />
              {st ? <Small>{st.line}</Small> : null}
              {st?.state === 'ready' && d.address ? <RedeemKit kind={m.kind} name={m.name} address={d.address} onDone={reload} /> : null}
            </View>
          );
        })}
      </Card></Appear>

      <Appear delay={150}><Card testID="or-refer">
        <Text style={s.eyebrow}>{REWARDS.referEyebrow}</Text>
        <Text style={type.h2}>{REWARDS.referTitle(dollars(ro.cents))}</Text>
        {v ? <Small style={{ marginVertical: space.sm }}>{REWARDS.referBody(v.refer_words, dollars(ro.cents), ro.from ? fmtDay(ro.from) : null)}</Small> : null}
        <Code label={REWARDS.link} value={ro.link.replace(/^https?:\/\//, '')} share={ro.link} copy={REWARDS.copyLink} testID="or-refer-link" />
        {ro.referred.length ? <View accessibilityLabel={REWARDS.referred}>{ro.referred.map((p, i) => (
          <View key={i} style={s.row}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{p.name}</Text><Small>{v?.referred[i] ?? ''}</Small></View>))}</View>
          : <Small>{REWARDS.nobody}</Small>}
      </Card></Appear>

      <Appear delay={200}><Card testID="or-perks">
        <Text style={s.eyebrow}>{REWARDS.perksEyebrow}</Text>
        <Text style={type.h2}>{REWARDS.perksTitle}</Text>
        <Text style={[type.small, { color: color.body, marginVertical: space.sm }]}>
          <Text style={{ fontFamily: font.semi }}>{REWARDS.birthday(dollars(bd.cents))}</Text>{' '}
          {bd.code ? REWARDS.birthdayCode(bd.code.code, bd.code.valid_until ? fmtDay(bd.code.valid_until) : null) : bd.known ? REWARDS.birthdayDay
            : <>{REWARDS.birthdayAsk}<Text style={{ color: color.red }} onPress={() => router.push('/owner/account' as never)}>{REWARDS.account}</Text>.</>}
        </Text>
        <View accessibilityLabel={REWARDS.perks}>{(d.perks ?? []).map((k) => (
          <Row key={k.name} style={{ alignItems: 'flex-start', marginBottom: space.sm }}><Text style={{ color: color.red, fontFamily: font.semi }}>✓</Text>
            <View style={{ flex: 1 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{k.name}</Text><Small>{k.detail}</Small></View></Row>))}</View>
      </Card></Appear>

      <Appear delay={250}><Card testID="or-history">
        <Text style={[type.h3, { marginBottom: space.sm }]}>{REWARDS.historyTitle}</Text>
        {(d.history ?? []).length ? d.history!.map((h, i) => (
          <View key={i} style={s.row}><Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Text style={[type.body, { fontFamily: font.semi, color: color.ink, flex: 1 }]}>{h.title}</Text>{h.amount_cents ? <Text style={[type.body, { color: color.ink }]}>{dollars(h.amount_cents)}</Text> : null}</Row>
            <Small>{fmtDay(h.at)}{h.detail ? `. ${h.detail}` : ''}</Small></View>))
          : <Empty title={REWARDS.nothingTitle} body={REWARDS.nothingBody} />}
        {d.rules ? <More summary={REWARDS.rules}>{d.rules.map((t) => <Small key={t} style={{ marginBottom: space.xs }}>{`• ${t}`}</Small>)}</More> : null}
      </Card></Appear>
    </Screen>
  );
}

/** A code or a link with its copy button: the phone's share sheet, whose first action is Copy (CopyLink). */
function Code({ label, value, share, copy, testID }: { label: string; value: string; share?: string; copy: string; testID?: string }) {
  return (
    <View style={s.code}>
      <Text style={type.label}>{label}</Text>
      <Text selectable style={[type.h3, { fontFamily: font.displayHeavy, letterSpacing: 0.5 }]} testID={testID}>{value}</Text>
      <Text accessibilityRole="button" style={{ color: color.red, fontFamily: font.semi, paddingVertical: space.xs }} onPress={() => void Share.share({ message: share ?? value }).catch(() => undefined)}>{copy}</Text>
    </View>
  );
}

/** The QR of the friends and family link (QrSvg), drawn from the modules the server worked out. */
function Qr({ rows, label }: { rows: string[]; label: string }) {
  const n = rows.length;
  const d = rows.map((row, y) => [...row].map((c, x) => (c === '1' ? `M${x + 2} ${y + 2}h1v1h-1z` : '')).join('')).join('');
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ alignSelf: 'center', marginVertical: space.md }} testID="or-ff-qr">
      <Svg width={200} height={200} viewBox={`0 0 ${n + 4} ${n + 4}`}><Rect x={0} y={0} width={n + 4} height={n + 4} fill={color.white} /><Path d={d} fill={color.black} /></Svg>
    </View>
  );
}

/** A milestone's bar: it fills to where the owner stands. */
function Progress({ fill, label }: { fill: number; label: string }) {
  const reduce = useReducedMotion();
  const [w] = useState(() => new Animated.Value(reduce ? fill : 0));
  useEffect(() => {
    if (reduce) { w.setValue(fill); return; }
    const t = Animated.timing(w, { toValue: fill, duration: motion.slow, useNativeDriver: false });
    t.start();
    return () => t.stop();
  }, [fill, reduce, w]);
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(fill * 100) }} style={s.track}>
      <Animated.View style={[s.fill, { width: w.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }, fill >= 1 && { backgroundColor: color.ok }]} />
    </View>
  );
}

const success = () => { if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); };

/** Down for a repair we caused: the request, the answer, or the form (UpgradeAsk, UpgradeCancel). */
function Upgrade({ d, onDone }: { d: Rewards; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [open, setOpen] = useState(false);
  const cars = d.fleet?.cars ?? [];
  const [vehicle, setVehicle] = useState(cars.length === 1 ? cars[0]!.vehicle_id : '');
  const [note, setNote] = useState('');
  const u = d.upgrade;
  const run = async (action: 'upgrade_ask' | 'upgrade_cancel', p: Record<string, unknown>) => {
    const r = await a.act(action, () => api.call('owner.rewardDo', { body: { action, p } }));
    if (r.ok) { setOpen(false); onDone(); }
  };
  if (u?.status === 'requested') return <><Text style={type.small} testID="or-upgrade-state">{REWARDS.requested(fmtDay(u.created_at))}</Text>
    <Button label={REWARD_ACTIONS.cancel} variant="ghost" busy={a.busy === 'upgrade_cancel'} onPress={() => void run('upgrade_cancel', { id: u.id })} testID="or-upgrade-cancel" />
    {a.error ? <Notice tone="bad">{a.error}</Notice> : null}</>;
  if (u?.status === 'approved' && u.code) return <Notice tone="ok" title={REWARDS.approved(u.code)}>{REWARDS.approvedBody(dollars(u.amount_cents ?? 0), u.valid_until ? fmtDay(u.valid_until) : null, u.decision_note)}</Notice>;
  return (
    <>
      {u?.status === 'declined' ? <Text style={type.small} testID="or-upgrade-state">{REWARDS.lastRequest(u.decision_note)}</Text> : null}
      <Small style={{ marginVertical: space.xs }}>{REWARDS.askLead}</Small>
      {!open ? <Button label={REWARD_ACTIONS.ask} variant="ghost" onPress={() => setOpen(true)} testID="or-upgrade-open" /> : (
        <Appear style={s.sheet}>
          <Text style={[type.small, { color: color.body, marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi }}>{REWARD_ACTIONS.askLead}</Text>{REWARD_ACTIONS.askBody}</Text>
          <Text style={[type.label, { marginBottom: space.xs }]}>{REWARD_ACTIONS.whichCar}</Text>
          <Wrap style={{ marginBottom: space.md }}>{cars.map((c) => <Chip key={c.vehicle_id} label={c.name} on={vehicle === c.vehicle_id} onPress={() => { setVehicle(c.vehicle_id); a.setError(null); }} />)}</Wrap>
          <Field label={REWARD_ACTIONS.what} value={note} onChangeText={(t) => { setNote(t); a.setError(null); }} multiline maxLength={600} testID="or-upgrade-note" />
          {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
          <Button label={a.busy ? REWARD_ACTIONS.sending : REWARD_ACTIONS.send} busy={a.busy === 'upgrade_ask'} onPress={() => void run('upgrade_ask', { vehicle, note })} testID="or-upgrade-send" />
          <Button label={REWARD_ACTIONS.notNow} variant="ghost" disabled={!!a.busy} onPress={() => setOpen(false)} />
        </Appear>
      )}
    </>
  );
}

/** Redeem a merch kit (RedeemKit): the owner confirms where it goes; the Admins get a To do to ship it. */
function RedeemKit({ kind, name, address, onDone }: { kind: KitKind; name: string; address: Address; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: address.name ?? '', line1: address.line1 ?? '', line2: address.line2 ?? '', city: address.city ?? '', province: address.province ?? 'ON', postal_code: address.postal_code ?? '', phone: address.phone ?? '', size: 'L' });
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); a.setError(null); };
  const send = async () => {
    const r = await a.act('redeem', () => api.call('owner.rewardDo', { body: { action: 'redeem_kit', p: { kind, ...f } } }));
    if (r.ok) { success(); setOpen(false); onDone(); }
  };
  if (!open) return <Button label={kind === 'merch_kit' ? REWARD_ACTIONS.redeemMerch : REWARD_ACTIONS.redeemPremium} onPress={() => setOpen(true)} testID={`or-redeem-${kind}`} />;
  return (
    <Appear style={s.sheet}>
      <View accessibilityLabel={REWARD_ACTIONS.where(name)} testID={`or-redeem-form-${kind}`}>
        <Text style={[type.small, { color: color.body, marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi }}>{REWARD_ACTIONS.whereLead}</Text>{REWARD_ACTIONS.whereBody}</Text>
        <Field label={REWARD_ACTIONS.parcelName} value={f.name} onChangeText={set('name')} autoComplete="name" />
        <Field label={REWARD_ACTIONS.street} value={f.line1} onChangeText={set('line1')} autoComplete="street-address" />
        <Field label={`${REWARD_ACTIONS.unit} ${REWARD_ACTIONS.optional}`} value={f.line2} onChangeText={set('line2')} />
        <Field label={REWARD_ACTIONS.city} value={f.city} onChangeText={set('city')} />
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><Field label={REWARD_ACTIONS.province} value={f.province} onChangeText={set('province')} /></View>
          <View style={{ flex: 1 }}><Field label={REWARD_ACTIONS.postal} value={f.postal_code} onChangeText={set('postal_code')} autoCapitalize="characters" autoComplete="postal-code" /></View>
        </Row>
        <Field label={`${REWARD_ACTIONS.phone} ${REWARD_ACTIONS.optional}`} value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" />
        <Text style={[type.label, { marginBottom: space.xs }]}>{REWARD_ACTIONS.size}</Text>
        <Wrap style={{ marginBottom: space.md }}>{SHIRT_SIZES.map((z) => <Chip key={z} label={z} on={f.size === z} onPress={() => set('size')(z)} />)}</Wrap>
        {a.error ? <Notice tone="bad">{a.error}</Notice> : null}
        <Button label={a.busy ? REWARD_ACTIONS.sending : REWARD_ACTIONS.confirm} busy={!!a.busy} onPress={() => void send()} testID={`or-redeem-confirm-${kind}`} />
        <Button label={REWARD_ACTIONS.notNow} variant="ghost" disabled={!!a.busy} onPress={() => setOpen(false)} />
      </View>
    </Appear>
  );
}

/** Today's game (RewardsGameClient, 5151): the database draws the prize; the points roll up to the new total. */
function GameCard({ initial }: { initial: Game }) {
  const { api } = useApp();
  const a = useAct();
  const [g, setG] = useState<Game>(initial);
  const [won, setWon] = useState<Play | null>(null);
  const points = g.has_account ? g.balance ?? 0 : g.waiting;
  const play = async () => {
    setWon(null);
    const r = await a.act('play', () => api.call('owner.rewardsPlay'));
    if (r.ok) { const p = r.data as Play; setG(p); setWon(p); success(); }
  };
  const off = !g.on || g.left <= 0;
  return (
    <Appear><Card testID="rewards-game">
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}><Text style={s.eyebrow}>{GAME.eyebrow}</Text><Text style={type.h3}>{GAME.title}</Text></View>
        <View style={{ alignItems: 'flex-end' }}><RollNumber value={points} format={(n) => n.toLocaleString('en-CA')} style={type.h2} /><Small>{g.has_account ? GAME.points : GAME.saved}</Small></View>
      </Row>
      <Wrap style={{ marginVertical: space.sm }}>{g.prizes.map((p) => <View key={p.key} style={s.prize}><Text style={type.small}>{p.label}</Text></View>)}</Wrap>
      {won ? (
        <Appear style={{ alignItems: 'center', marginVertical: space.md }}>
          <View testID="rewards-game-won" accessibilityLiveRegion="polite">
            <Text style={[type.d1, { color: color.red, textAlign: 'center' }]}>{GAME.won(won.prize.points.toLocaleString('en-CA'))}</Text>
            <Small style={{ textAlign: 'center' }}>{won.credited ? GAME.added : won.where}</Small>
          </View>
        </Appear>
      ) : null}
      <Button label={g.played_today > 0 && g.left > 0 ? GAME.again : GAME.now} disabled={off} busy={!!a.busy} hint={!g.on ? GAME.off : g.left <= 0 ? GAME.tomorrow : undefined} onPress={() => void play()} testID="rewards-game-play" />
      <Text style={type.small} testID="rewards-game-line">{g.line}</Text>
      {a.error ? <Notice tone="warn">{a.error}</Notice> : null}
      <Small style={{ marginTop: space.xs, fontSize: 12 }}>{`${g.where}${GAME.never}`}</Small>
    </Card></Appear>
  );
}

const s = StyleSheet.create({
  eyebrow: { ...type.eyebrow, color: color.red, marginBottom: space.xs },
  sub: { marginTop: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  code: { borderRadius: radius.md, backgroundColor: color.field, padding: space.md, marginBottom: space.sm },
  row: { paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  track: { height: 10, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden', marginVertical: space.sm },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: color.red },
  sheet: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: space.md, marginTop: space.sm },
  prize: { borderRadius: radius.pill, borderWidth: 1, borderColor: color.line, paddingHorizontal: space.sm, paddingVertical: 2 }
});
