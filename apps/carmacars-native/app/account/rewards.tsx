import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useAct, useLoad } from '@/app-state';
import { discountRows, ladderView, pointsWorth, redeemSteps, tierRank, type GameState, type RewardsState, type SavedDiscount, type TierPerk } from '@/logic/account/shared';
import { cents, dateOnly, day, num } from '@/logic/account/words';
import { getFlag, openSite, setFlag } from '@/native';
import { color, font, motion, radius, space, textSize, type } from '@/theme';
import { Busy, Button, Chip, Failed, Field, Glow, Screen, Small, useReducedMotion, Wrap } from '@/ui/kit';
import { FoldCard, IconTile, ItemRow, Pill, SectionHead } from '@/ui/look';
import { ListGroup, ListRow } from '@/ui/list';
import { CopyButton, Moment, Say, Section } from '@/ui/account/parts';
import { BirthdayForm } from '@/ui/account/birthday';
import { Icon, type IconName } from '@/ui/icons';
import { RewardsGameClient } from '@/ui/clients/smisc/RewardsGameClient';
import { SortedList } from '@/ui/sorted-list';

// CarmaCars Rewards (/account/rewards, web app/account/rewards/page.tsx): the tier with its progress and perks, the
// points and what they are worth, today's game, the saved discounts, points to a code, ways to earn, the tiers, the
// birthday and holiday rewards, the history, and the stamp card in Apple Wallet.
type Data = { rewards: RewardsState; discounts: SavedDiscount[]; game: GameState | null };
const HOW: Record<TierPerk['code'], (hours: number) => string> = {
  instant_book: () => 'Choose a car marked for instant booking and send a request as usual: it is booked at once, then you sign and pay.',
  any_car: (h) => `On a car's page, pick your dates even when they show as taken, and send the request. We answer within ${h} ${h === 1 ? 'hour' : 'hours'}.`,
  free_day: () => 'Your code is below. Type it in the promo code box of your next request.'
};

/** Quiet words on the black card. */
const SOFT = color.onDarkSoft;
const st = StyleSheet.create({
  card: { backgroundColor: color.black, borderRadius: radius.lg, overflow: 'hidden', padding: 18, marginBottom: space.md },
  points: { fontFamily: font.displayHeavy, fontSize: textSize.huge, lineHeight: 50, letterSpacing: -1, color: color.white, fontVariant: ['tabular-nums'] },
  earn: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingHorizontal: space.md, paddingVertical: 8 }
});

export default function Rewards() {
  const { api, config, me, open } = useApp();
  const r = useLoad<Data>('account:rewards', () => api.call('account.rewards') as never);
  const a = useAct();
  const [wallet, setWallet] = useState<string | null>(null);
  const addCard = async () => {
    setWallet(null);
    const x = await a.act('wallet', () => api.call('me.rewardsWallet'));
    if (x.ok) await openSite(x.data.url); else setWallet(x.code === 'not_found' ? 'You have no Rewards card yet. It starts with your first finished trip.' : x.message);
  };
  if (r.loading) return <Screen><Busy label="Loading your Rewards" shape="cards" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const w = r.data.rewards;
  if (!w.enabled || !w.renter) return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="account-rewards" grouped><Stack.Screen options={{ title: 'Rewards' }} />
      <ItemRow lead={<IconTile icon="gift" size={48} />} title={w.enabled ? 'Rewards start with your first booking request.' : 'Rewards are paused right now.'} sub="Points on every rental." />
      {/* REQ-1253 (the owner, Dec 16): the game plays whether or not the points account exists yet or rewards are paused */}
      {r.data.game ? <RewardsGameClient p={{ portal: 'renter', initial: r.data.game }} ctx={{ open, reload: r.reload, path: '/account/rewards' }} /> : null}</Screen>);
  // REQ-852 (6320): a complete profile with a verified ID holds Gold; older servers leave these out
  const l = (w.ladder ?? null) as (NonNullable<typeof w.ladder> & { profile_complete?: boolean; profile_tier?: boolean; profile_tier_name?: string }) | null;
  const lv = l ? ladderView(l) : null;
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="account-rewards" grouped>
      <Stack.Screen options={{ title: 'Rewards' }} />
      {/* REQ-1323: the card first: the tier, the points and what they are worth, and the way to the next tier */}
      {lv && l ? <TierUpOnce rank={tierRank(l)} name={lv.current?.name ?? 'Member'} /> : null}
      <View testID="rewards-tier" style={st.card}>
        <Glow id="rewards-card" />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={type.eyebrow}>Your tier</Text>
            <Text accessibilityRole="header" style={[type.h1, { color: color.white, fontSize: textSize.big, lineHeight: 36 }]}>{lv?.current?.name ?? 'Member'}</Text>
          </View>
          <Icon name="gift" size={28} tint={color.white} />
        </View>
        <View testID="rewards-balance" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10, marginTop: 14 }}>
          <Text style={st.points}>{num(w.balance)}</Text>
          <Text style={[type.body, { color: SOFT }]}>points, worth <Text style={{ fontFamily: font.semi, color: color.white }}>{cents(w.value_cents)}</Text> off the rental charge</Text>
        </View>
        {w.expires_on ? <Text style={[type.small, { color: SOFT }]}>{`They end on ${dateOnly(w.expires_on)} unless you rent or redeem before then.`}</Text> : null}
        {lv ? <Progress value={lv.progress} label={lv.line} complete={!lv.next} /> : null}
      </View>
      {wallet ? <View style={{ marginBottom: space.md }}><Say tone="bad">{wallet}</Say></View> : null}
      {l?.profile_complete === false ? (
        <ItemRow testID="rewards-profile-link" lead={<IconTile icon="shield" size={44} tone="ok" />} title={`Get ${l.profile_tier_name ?? 'Gold'} and Instant Book now`} label="Complete my profile"
          foot={<Small>{`Complete your profile and upload your ID. Once we verify it you are ${l.profile_tier_name ?? 'Gold'} and can book a car at once.`}</Small>} onPress={() => open('/account/profile')} />) : null}
      <ListGroup>
        <ListRow icon="gift" label="Gift cards" onPress={() => open('/account/gift-cards')} testID="rewards-gift-cards" />
        {Platform.OS === 'ios' && config?.wallet && me?.roles.renter ? <ListRow icon="wallet" label={a.busy === 'wallet' ? 'Opening Apple Wallet' : 'Add my Rewards card to Apple Wallet'} onPress={() => void addCard()} testID="rewards-wallet" /> : null}
      </ListGroup>
      {lv && l && (lv.perks.length > 0 || l.free_day) ? (
        <Section title="Your perks">
          {lv.perks.length > 0 ? <View testID="rewards-perks" accessibilityLabel="Your perks" style={{ gap: space.md }}>{lv.perks.map((k) => (
            <View key={k.code} style={{ flexDirection: 'row', gap: 12 }}>
              <IconTile icon="tick" tone="ok" />
              <View style={{ flex: 1 }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{k.label}</Text><Small>{HOW[k.code]?.(l.any_car_hours) ?? k.detail}</Small></View>
            </View>))}</View> : null}
          {l.free_day ? <View style={{ marginTop: space.md }} testID="rewards-free-day"><Say tone="ok">{`Your free rental day: ${l.free_day.code}. ${l.free_day.used ? 'Used, thank you. Your next one comes a year after this one.' : `One free day on your next rental${l.free_day.valid_until ? `, until ${day(l.free_day.valid_until)}` : ''}. Type the code in the promo code box when you send a request.`}`}</Say></View> : null}
        </Section>) : null}

      {r.data.game ? <RewardsGameClient p={{ portal: 'renter', initial: r.data.game }} ctx={{ open, reload: r.reload, path: '/account/rewards' }} /> : null}
      <Section title="Use your points" delay={120}>
        <Redeem w={w} onDone={r.reload} />
        {w.tier.promo_code ? <Small style={{ marginTop: space.xs }}>Your earlier tier code {w.tier.promo_code} still works until it ends.</Small> : null}
        {w.codes.length > 0 ? <View testID="rewards-codes" style={{ marginTop: space.md, gap: space.sm }}>{w.codes.map((c) => (
          <View key={c.id} style={{ gap: space.xs }}>
            <Text style={type.body}><Text style={{ fontFamily: font.semi, color: color.ink }}>{c.code}</Text>: {cents(c.amount_cents)} off, {c.used ? 'used' : c.in_use ? 'on a booking' : `until ${dateOnly(c.valid_until)}`}</Text>
            {!c.in_use ? <CancelCode code={c.code} onDone={r.reload} /> : null}
          </View>))}</View> : null}
      </Section>

      <Discounts list={r.data.discounts} />

      <SectionHead title="Ways to earn" />
      <Earn list={w.actions.filter((x) => x.points > 0)} />
      <Section testID="rewards-earn" delay={160}>
        <Text style={[type.h3, { marginBottom: space.xs }]}>Refer a friend</Text>
        <Small>Share your link. When a friend books with it and completes their first rental, you both get points.</Small>
        <Text selectable style={[type.body, { color: color.ink, marginVertical: space.sm }]} testID="rewards-referral">{w.referral_url}</Text>
        <CopyButton text={w.referral_url} label="Copy my link" outline />
        {w.socials.length > 0 ? (<>
          <Text style={[type.h3, { marginTop: space.md, marginBottom: space.xs }]}>Follow us</Text>
          <Small style={{ marginBottom: space.sm }}>The points come when you open our page from here. We cannot see who follows, so this is on your word.</Small>
          <Wrap>{w.socials.map((s) => <Follow key={s.platform} s={s} onDone={r.reload} />)}</Wrap>
        </>) : null}
        {w.site_reviews.length > 0 ? (<>
          <Text style={[type.h3, { marginTop: space.md, marginBottom: space.xs }]}>Review your rental on carmacars.ca</Text>
          {w.site_reviews.map((b) => <Text key={b.number} style={[type.body, { marginBottom: space.xs }]}>{b.vehicle} ({b.number}): {b.reviewed ? 'reviewed, thank you'
            : <Text accessibilityRole="link" style={{ color: color.red }} onPress={() => open(`/account/bookings/${b.number}/review`)}>Write a review</Text>}</Text>)}
        </>) : null}
        {w.google && w.google.bookings.length > 0 ? (
          <View testID="rewards-google">
            <Text style={[type.h3, { marginTop: space.md, marginBottom: space.xs }]}>Review us on Google</Text>
            <Small>{w.google.points} points for each rental, for any honest review, good or bad. Post it, then come back and press I posted my review.</Small>
            <Button variant="outline" label="Open Google reviews" onPress={() => void openSite(w.google!.url, config?.site_url)} />
            {w.google.bookings.map((b) => (
              <View key={b.number} style={{ marginBottom: space.sm }}>
                <Text style={type.body}>{b.vehicle} ({b.number})</Text>
                {b.claimed ? <Small>Points added</Small> : <GoogleClaim number={b.number} onDone={r.reload} />}
              </View>))}
          </View>) : null}
      </Section>

      {lv && l ? (
        <FoldCard icon="chart" title="Tiers" sub={lv.line} testID="rewards-ladder">
          <Small style={{ marginBottom: space.sm }}>{l.profile_tier
            ? `${lv.current?.name ?? 'Gold'} is yours because your profile is complete and your ID is verified. ${num(l.points_12m)} points earned in the last 12 months.`
            : `${num(l.points_12m)} points earned in the last 12 months. Using points never lowers your tier.`}</Small>
          {lv.perks.length ? null : <Small style={{ marginBottom: space.sm }}>Earn points on every rental, review and referral. At {num(lv.next?.min_points)} points you reach {lv.next?.name} and get {lv.next?.perks.map((k) => k.label).join(' and ') || 'its perks'}.</Small>}
          <Small style={{ marginBottom: space.sm }}>By points earned in the last 12 months. A complete profile with a verified ID also gets you Gold. Each tier keeps the perks of the ones before it.</Small>
          {lv.states.map(({ tier, state }, i) => (
            <View key={tier.code} style={{ flexDirection: 'row', gap: space.md }} accessibilityLabel={`${tier.name}: ${state === 'done' ? 'reached' : state === 'now' ? 'next' : 'later'}`}>
              <View style={{ alignItems: 'center' }}>
                <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: state === 'later' ? color.line : color.red, backgroundColor: state === 'done' ? color.red : color.white, alignItems: 'center', justifyContent: 'center' }}>
                  {state === 'done' ? <Icon name="tick" size={14} tint={color.white} /> : null}
                </View>
                {i < lv.states.length - 1 ? <View style={{ width: 2, flex: 1, minHeight: 20, backgroundColor: state === 'done' ? color.red : color.line }} /> : null}
              </View>
              <View style={{ flex: 1, paddingBottom: space.md }}>
                <Text style={[type.body, { fontFamily: font.semi, color: state === 'later' ? color.muted : color.ink }]}>{tier.name}: {num(tier.min_points)} points{tier.code === l.tier_code ? ' (your tier)' : ''}</Text>
                {[state === 'now' ? lv.line : null, tier.perks.map((k) => k.label).join(', ') || null].filter(Boolean).length ? <Small>{[state === 'now' ? lv.line : null, tier.perks.map((k) => k.label).join(', ') || null].filter(Boolean).join('. ')}</Small> : null}
              </View>
            </View>))}
          <Small>Top tier: {lv.states[lv.states.length - 1]?.tier.name ?? 'Black'}</Small>
        </FoldCard>) : null}

      {w.occasions ? (
        <FoldCard icon="calendar" title="Birthday and holiday rewards" testID="rewards-occasions">
          {w.occasions.birthday_pct || w.occasions.holiday_pct
            ? <Small>As {lv?.current?.name ?? 'a member'}: {[w.occasions.birthday_pct && `${w.occasions.birthday_pct} off a rental that starts within ${w.occasions.window_days} days of your birthday`,
                w.occasions.holiday_pct && `${w.occasions.holiday_pct} off a rental that starts on a holiday weekend`].filter(Boolean).join(', and ')}. Sign in before you book and the price shows it. The bigger one applies, never both.</Small>
            : <Small>{w.occasions.tiers.filter((t) => t.birthday_pct || t.holiday_pct).map((t) => `${t.name}: ${t.birthday_pct ?? t.holiday_pct} off`).join(', ') || 'Higher tiers get a discount'} on a rental that starts near your birthday or on a holiday weekend.</Small>}
          {w.occasions.holidays.length > 0 ? <View testID="rewards-holidays" style={{ marginTop: space.sm }}>{w.occasions.holidays.map((h) => <Small key={h.name + h.from}>{h.name}: pickups {dateOnly(h.from)} to {dateOnly(h.to)}</Small>)}</View> : null}
          <Text style={[type.h3, { marginTop: space.md, marginBottom: space.sm }]}>Your birthday</Text>
          <BirthdayForm b={w.birthday} idp="rewards-birthday" onSaved={r.reload} />
        </FoldCard>) : null}

      <FoldCard icon="clock" title="History" testID="rewards-history" sub={w.ledger.length ? null : 'Nothing yet. Your first rental earns points when it closes.'}>
        <SortedList list="renter-points" rows={w.ledger}>{(x, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: i ? StyleSheet.hairlineWidth : 0, borderTopColor: color.line }}>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.body, { color: color.ink, lineHeight: 21 }]}>{x.reason}{x.reversed ? ' (reversed)' : ''}</Text><Small>{day(x.at)}</Small></View>
            <Text style={[type.h3, { fontSize: textSize.lead, color: x.points > 0 ? color.okStrong : color.ink }]}>{x.points > 0 ? '+' : ''}{num(x.points)}</Text>
          </View>)}</SortedList>
      </FoldCard>
    </Screen>
  );
}

const EARN_ICON: Array<[RegExp, IconName]> = [[/friend|refer|link/i, 'users'], [/review|photo/i, 'camera'], [/follow|google/i, 'heart'], [/birthday/i, 'calendar'], [/tracker/i, 'map'], [/damage/i, 'shield'], [/rent|book/i, 'car']];
/** What earns points: a row each with its points at the right; what counts opens on a tap. Five, then the rest. */
function Earn({ list }: { list: RewardsState['actions'] }) {
  const [all, setAll] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  const shown = all ? list : list.slice(0, 5);
  return (
    <ListGroup>{[
      ...shown.map((x, i) => (
        <Pressable key={x.code} accessibilityRole="button" accessibilityState={{ expanded: at === x.code }} onPress={() => setAt(at === x.code ? null : x.code)} style={({ pressed }) => [st.earn, pressed && { backgroundColor: color.field }]}>
          <IconTile icon={EARN_ICON.find(([re]) => re.test(x.label))?.[1] ?? 'gift'} size={32} />
          <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.body, { color: color.ink, lineHeight: 21 }]}>{x.label}</Text><Small>{x.limit}{at === x.code && x.detail ? `. ${x.detail}` : ''}</Small></View>
          <View style={{ alignItems: 'flex-end' }}><Text style={[type.h3, { fontSize: textSize.lead, lineHeight: 22 }]}>{num(x.points)}</Text><Small>{x.code === 'rental' ? `point${x.points === 1 ? '' : 's'} a dollar` : 'points'}</Small></View>
        </Pressable>)),
      ...(list.length > 5 ? [<ListRow key="all" label={all ? 'Show fewer' : `Show all ${list.length}`} onPress={() => setAll(!all)} testID="rewards-earn-all" />] : [])]}</ListGroup>
  );
}

function Progress({ value, label, complete }: { value: number; label: string; complete: boolean }) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(reduce ? value : 0)).current;
  useEffect(() => {
    if (reduce) { v.setValue(value); return; }
    Animated.timing(v, { toValue: value, duration: motion.slow, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [value, reduce, v]);
  return (
    <View style={{ marginTop: space.md }} testID="rewards-tier-progress">
      <View accessibilityRole="progressbar" accessibilityLabel="Progress to the next tier" accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100), text: label }}
        style={{ height: 8, borderRadius: radius.pill, backgroundColor: color.glass, overflow: 'hidden' }}>
        <Animated.View style={{ height: '100%', borderRadius: radius.pill, backgroundColor: complete ? color.ok : color.red, width: v.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
      </View>
      <Small style={{ marginTop: space.sm, color: SOFT }}>{label}</Small>
    </View>
  );
}

/** A new tier since this phone last saw the page: the tier moment. The first visit only notes the tier. */
function TierUpOnce({ rank, name }: { rank: number; name: string }) {
  const [play, setPlay] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const v = await getFlag('rewards-tier');
      await setFlag('rewards-tier', String(rank));
      if (live && v !== null && rank > Number(v)) setPlay(true);
    })();
    return () => { live = false; };
  }, [rank]);
  return <>
    <Moment kind="tier" play={play} label={name} />
    {play ? <Text accessibilityLiveRegion="polite" style={{ height: 0, opacity: 0 }}>You reached {name}. Your new perks are below.</Text> : null}
  </>;
}

function Redeem({ w, onDone }: { w: RewardsState; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const steps = redeemSteps(w.balance, w.min_redeem);
  const [points, setPoints] = useState(steps[0] ?? 0);
  const [got, setGot] = useState<{ code: string; amount_cents: number } | null>(null);
  if (!steps.length) return <View testID="rewards-redeem-min"><Small>You can redeem from {num(w.min_redeem)} points.</Small></View>;
  const go = async () => {
    setGot(null);
    const x = await a.act('redeem', () => api.call('account.rewardsAct', { body: { action: 'redeem', p: { points } } }));
    if (x.ok) { setGot(x.data as { code: string; amount_cents: number }); onDone(); }
  };
  return (
    <View testID="rewards-redeem">
      <Text style={[type.label, { marginBottom: space.xs }]}>Points to use</Text>
      <Wrap style={{ marginBottom: space.md }}>{steps.map((p) => <Chip key={p} label={`${num(p)}: ${cents(pointsWorth(p, w.point_value_cents))} off`} on={points === p} onPress={() => setPoints(p)} />)}</Wrap>
      <Button variant="outline" label={a.busy ? 'Making your code' : 'Get my code'} busy={!!a.busy} onPress={() => void go()} />
      <Small>A code of your own for one booking, valid {w.code_valid_days} days. Type it in the promo code box of your request. It comes off the rental charge only.</Small>
      {got ? <View testID="rewards-code-new" style={{ marginTop: space.sm }}><Say tone="ok">{`Your code: ${got.code}, ${cents(got.amount_cents)} off.`}</Say></View> : null}
      {a.error ? <Small style={{ color: color.red, marginTop: space.sm }}>{a.error}</Small> : null}
    </View>
  );
}

function CancelCode({ code, onDone }: { code: string; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  return <View>
    <Button variant="outline" label="Give back for points" busy={!!a.busy} style={{ minHeight: 40 }} onPress={() => void a.act('cancel', () => api.call('account.rewardsAct', { body: { action: 'cancel_code', p: { code } } })).then((x) => { if (x.ok) onDone(); })} />
    {a.error ? <Small style={{ color: color.red }}>{a.error}</Small> : null}
  </View>;
}

function GoogleClaim({ number, onDone }: { number: string; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [done, setDone] = useState<number | null>(null);
  if (done !== null) return <Small>Thank you. {done} points added.</Small>;
  if (!open) return <Button variant="outline" label="I posted my review" onPress={() => setOpen(true)} testID={`rewards-google-posted-${number}`} />;
  const send = async () => {
    const x = await a.act('google', () => api.call('account.rewardsAct', { body: { action: 'google', p: { number, name } } }));
    if (x.ok) { setDone((x.data as { points: number }).points); onDone(); }
  };
  return <View>
    <Field label="The name shown on your review" value={name} onChangeText={setName} autoComplete="name" maxLength={80} error={a.fieldErrors.name} />
    <Button label="Add my points" busy={!!a.busy} disabled={name.trim().length < 2} onPress={() => void send()} />
    {a.error ? <Small style={{ color: color.red }}>{a.error}</Small> : null}
  </View>;
}

function Follow({ s, onDone }: { s: RewardsState['socials'][number]; onDone: () => void }) {
  const { api, config } = useApp();
  const a = useAct();
  const go = async () => {
    const x = await a.act('follow', () => api.call('account.rewardsAct', { body: { action: 'follow', p: { platform: s.platform } } }));
    if (x.ok) { await openSite((x.data as { url: string }).url, config?.site_url); onDone(); }
  };
  return <Button variant="outline" label={`${s.label.replace('Follow us on ', '')}${s.done ? ' (points added)' : `: ${s.points} points`}`} size="sm" flat busy={!!a.busy} onPress={() => void go()} testID={`rewards-follow-${s.platform}`} />;
}

const PILL: Record<string, 'ok' | 'red' | 'grey'> = { open: 'ok', on_request: 'red', used: 'grey', expired: 'grey' };
/** compact (the Trips tab, as the site's /account): the codes still to use, three at most, with See all. */
export function Discounts({ list, compact, onAll }: { list: SavedDiscount[]; compact?: boolean; onAll?: () => void }) {
  const all = discountRows(list);
  const usable = all.filter((d) => d.status === 'open' || d.status === 'on_request');
  const rows = compact ? usable.slice(0, 3) : all;
  if (compact && !rows.length) return null;
  return (
    <Section title="Your discounts" testID={compact ? 'my-discounts-compact' : 'my-discounts'} delay={80}
      aside={compact && onAll ? <Text accessibilityRole="link" onPress={onAll} style={[type.small, { color: color.red }]}>See all</Text> : undefined}>
      {rows.length ? rows.map((d) => (
        <View key={d.code} style={{ marginBottom: space.md, gap: space.xs }} testID="my-discount">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
            <Text selectable style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{d.code}</Text>
            <Pill label={d.state} tone={PILL[d.status] ?? 'grey'} />
          </View>
          {d.copyable ? <CopyButton text={d.code} label="Copy" done="Copied" /> : null}
          <Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>{d.what}</Text> {d.applies_to}. {d.source}.</Text>
          <Small>{d.countdown && d.valid_until ? `Ends ${d.ends}, in ${d.days_left === 0 ? 'less than a day' : `${d.days_left} ${d.days_left === 1 ? 'day' : 'days'}`}` : d.until}</Small>
        </View>))
        : <View testID="my-discounts-empty"><Small>No discount codes yet. Turn 500 points into a code below, or earn them with rentals, reviews and referrals.</Small></View>}
      {compact && usable.length > rows.length ? <Small>{usable.length - rows.length} more on your Rewards page.</Small> : null}
      {compact || !rows.length ? null : <View testID="discount-hint"><Small>Apply at checkout: when you send a request, pick it under Use a saved discount or type it in the promo code box. One code per booking, off the rental charge only.</Small></View>}
    </Section>
  );
}
