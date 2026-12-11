import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { useAct, useApp, useLoad, type Loaded } from '@/app-state';
import type { RouteId } from '@/shared';
import { openSite } from '@/native';
import { BLENDED, INVESTOR_NAV, INVESTOR_NAV_LABEL, compact, cents, day, figure, growth, headline, monthWords, NO_ACCESS, SEARCH, TRACTION, trendBars, tractionBars, change, WHATS_NEW, type DeckSearch, type DeckTraction } from '@/logic/investor';
import { color, font, motion, radius, shadow, space, type } from '@/theme';
import { Appear, Busy, Button, Card, Empty, Failed, Notice, Row, Screen, Small, useReducedMotion, Wrap } from '@/ui/kit';

// The investor portal's screen parts (REQ-844): the website's portal-ui pieces (hero, stat cards with the number roll,
// action tiles, timeline, line chart, progress ring, document rows) drawn natively, and the panels every investor screen
// shares (traction, What's new, the visitor pulse). Words come from web/src/features/app-words through @/logic/investor.

type Answer<T> = { ok: true; data: T } | { ok: false; code: string; message: string };
/** One read of an investor route, typed for the screen (the routes answer what the website's page reads). */
export function useInvestor<T>(key: string | null, id: RouteId, o: { params?: Record<string, string>; query?: Record<string, string | undefined> } = {}): Loaded<T> {
  const { api } = useApp();
  return useLoad<T>(key, () => (api.call as (i: RouteId, o: unknown) => Promise<Answer<T>>)(id, o));
}
/** A loading screen's outcome: the skeleton, the refusal page for an account with no investments, or the error. */
export function Gate({ l, label, failed }: { l: Loaded<unknown>; label: string; failed: string }) {
  if (l.code === 'not_investor') return <NoAccess />;
  if (l.loading) return <BusyCards label={label} />;
  return <Failed message={l.error ?? failed} onRetry={l.reload} />;
}
function BusyCards({ label }: { label: string }) {
  return <Busy label={label} rows={3} shape="cards" />;
}

/** /investor/no-access: who is signed in and what this area is for (features/access/Access.tsx NoAccess). */
export function NoAccess() {
  const { me, signOut } = useApp();
  const router = useRouter();
  return (
    <Screen testID="no-access">
      <Empty title={NO_ACCESS.title} body={me ? NO_ACCESS.text : NO_ACCESS.signIn} />
      {me ? <Text style={[type.body, { textAlign: 'center' }]}>{NO_ACCESS.signedInAs} <Text style={{ fontFamily: font.semi }} testID="no-access-email">{me.user.email}</Text>.</Text> : null}
      {me ? <Button label="Sign out" variant="ghost" onPress={() => void signOut()} /> : <Button label="Sign in" onPress={() => router.push('/sign-in')} />}
    </Screen>
  );
}

/** The portal's menu (features/investor/menu.ts, the website's side menu): each entry opens its screen. `deck`: the
 *  deck is shared with this investor. */
export function InvestorMenu({ deck }: { deck: boolean }) {
  const router = useRouter();
  const shown = INVESTOR_NAV.filter((l) => l.href !== '/investor' && (!('when' in l) || l.when === 'investor' || deck));
  return (
    <Panel title={INVESTOR_NAV_LABEL} testID="investor-menu">
      {shown.map((l) => (
        <Pressable key={l.href} accessibilityRole="link" onPress={() => router.push(l.href as never)} style={({ pressed }) => [s.menu, pressed && { backgroundColor: color.field }]} testID={`investor-menu-${l.href.split('/').pop()}`}>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi, flex: 1 }]}>{l.label}</Text>
          <Text style={{ color: color.red, fontSize: 20 }} accessibilityElementsHidden>›</Text>
        </Pressable>
      ))}
    </Panel>
  );
}

/** A download: the five-minute link the server makes (investor.fileLink), opened in the phone's viewer. */
export function useFile() {
  const { api } = useApp();
  const { busy, error, act } = useAct();
  const open = async (path: string) => {
    // a business document kept as a link (a deck online) opens as it is
    if (/^https:\/\//.test(path)) { await openSite(path); return; }
    const r = await act(path, () => api.call('investor.fileLink' as RouteId, { body: { path } } as never));
    if (r.ok) await openSite((r.data as { url: string }).url);
  };
  return { open, busy, error };
}

/** r49 number roll (portal-ui AnimatedNumber): a figure counts up to its value once; with Reduce Motion it is simply there. */
export function NumberRoll({ value, format, style, testID }: { value: number; format: (n: number) => string; style?: StyleProp<import('react-native').TextStyle>; testID?: string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => {
    if (reduce) { setShown(value); return; }
    const v = new Animated.Value(0);
    const id = v.addListener(({ value: x }) => setShown(Math.round(x)));
    Animated.timing(v, { toValue: value, duration: motion.slow * 2, useNativeDriver: false }).start(() => setShown(value));
    return () => { v.removeListener(id); v.stopAnimation(); };
  }, [value, reduce]);
  return <Text style={[{ fontVariant: ['tabular-nums'] }, style]} accessibilityLabel={format(value)} testID={testID}>{format(shown)}</Text>;
}

/** A stat card: label, the value (money rolls up), a line under it. `ink`: on the dark hero. */
export function Stat({ label, value, sub, ink, big, testID }: { label: string; value: number | string; sub?: string | null; ink?: boolean; big?: boolean; testID?: string }) {
  const fg = ink ? color.white : color.ink;
  const vs = [type.h2, { color: fg }, big && type.d1, big && { color: fg }];
  return (
    <View style={[s.stat, ink && { backgroundColor: color.ink, borderColor: color.body }]}>
      <Text style={[type.label, { color: ink ? color.quiet : color.muted }]}>{label}</Text>
      {typeof value === 'number' ? <NumberRoll value={value} format={(n) => cents(n)} style={vs} testID={testID} /> : <Text style={vs} testID={testID}>{value}</Text>}
      {sub ? <Text style={[type.small, { color: ink ? color.quiet : color.muted }]}>{sub}</Text> : null}
    </View>
  );
}

/** The portal hero (portal-ui PortalHero): the dark panel with the kicker, the name, the lead, the figures and the chart. */
export function Hero({ kicker, title, lead, stats, media, testID }: { kicker: string; title: string; lead: string; stats?: ReactNode; media?: ReactNode; testID?: string }) {
  return (
    <Appear style={s.hero}>
      <View testID={testID}>
        <Text style={type.eyebrow}>{kicker}</Text>
        <Text accessibilityRole="header" style={[type.d1, { color: color.white, marginTop: space.xs }]} testID="investor-name">{title}</Text>
        <Text style={[type.body, { color: color.quiet, marginTop: space.sm }]}>{lead}</Text>
        {stats ? <View style={{ gap: space.sm, marginTop: space.lg }}>{stats}</View> : null}
        {media ? <View style={{ marginTop: space.lg }}>{media}</View> : null}
      </View>
    </Appear>
  );
}

export interface Tile { key: string; title: string; note?: string; cta: string; onPress: () => void; urgent?: boolean; testID?: string }
/** What needs the investor first (portal-ui ActionTiles): nothing when nothing does. */
export function ActionTiles({ title, items }: { title: string; items: Tile[] }) {
  if (!items.length) return null;
  return (
    <View style={{ marginBottom: space.md }}>
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{title}</Text>
      {items.map((t, i) => (
        <Appear key={t.key} delay={i * 50}>
          <Card onPress={t.onPress} label={`${t.title}. ${t.cta}`} testID={t.testID} style={t.urgent ? { borderColor: color.red, borderWidth: 1.5 } : undefined}>
            <Text style={type.h3}>{t.title}</Text>
            {t.note ? <Small>{t.note}</Small> : null}
            <Text style={[type.label, { color: color.red, marginTop: space.sm }]}>{t.cta} ›</Text>
          </Card>
        </Appear>
      ))}
    </View>
  );
}

/** A section card with its title (portal-ui pu-panel); `ink`: the dark one. */
export function Panel({ title, children, ink, testID, style }: { title?: string; children: ReactNode; ink?: boolean; testID?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Appear>
      <View style={[s.panel, ink && { backgroundColor: color.black, borderColor: color.black }, style]} testID={testID}>
        {title ? <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }, ink && { color: color.white }]}>{title}</Text> : null}
        {children}
      </View>
    </Appear>
  );
}

/** The "i" next to a term (components/InfoTip.tsx): its words open under it. */
export function Info({ text, topic }: { text: string; topic: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`About ${topic}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} hitSlop={10} style={s.info}>
        <Text style={{ fontSize: 11, fontFamily: font.semi, color: color.muted }}>i</Text>
      </Pressable>
      {open ? <Appear><Text style={[type.small, { marginTop: 2 }]}>{text}</Text></Appear> : null}
    </>
  );
}
/** A label and its value on one line, with an optional "i" (the portal's definition lists). */
export function Term({ k, v, info, strong }: { k: string; v: string; info?: { text: string; topic: string }; strong?: boolean }) {
  return (
    <View style={{ paddingVertical: 5 }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Row style={{ flexShrink: 1, gap: 6 }}><Text style={[type.body, { color: color.muted, flexShrink: 1 }]}>{k}</Text>{info ? <InfoDot {...info} /> : null}</Row>
        <Text style={[type.body, { color: color.ink, fontFamily: strong ? font.displayHeavy : font.medium, textAlign: 'right', flexShrink: 1, fontVariant: ['tabular-nums'] }]}>{v}</Text>
      </Row>
    </View>
  );
}
function InfoDot(p: { text: string; topic: string }) { return <View><Info {...p} /></View>; }

/** A disclosure (features/portal/Chrome More): the summary line opens the rest. */
export function More({ summary, children }: { summary: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: space.sm }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.label, { color: color.red }]}>{open ? '−' : '+'} {summary}</Text>
      </Pressable>
      {open ? <Appear>{children}</Appear> : null}
    </View>
  );
}

/** The page's tabs (PortalTabs): chips in a row that scrolls. */
export function Tabs<K extends string>({ tabs, current, onChange, counts = {} }: { tabs: ReadonlyArray<{ key: K; label: string }>; current: K; onChange: (k: K) => void; counts?: Partial<Record<K, number>> }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.md, flexGrow: 0 }} contentContainerStyle={{ gap: space.sm }}>
      {tabs.map((t) => {
        const on = t.key === current; const n = counts[t.key];
        return (
          <Pressable key={t.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(t.key)} style={[s.tab, on && { backgroundColor: color.black, borderColor: color.black }]} testID={`tab-${t.key}`}>
            <Text style={[type.label, { color: on ? color.white : color.ink }]}>{t.label}{n ? `  ${n}` : ''}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A document row (portal-ui DocumentRow): badge, title, its meta line, an amount, and what a tap does. */
export function DocRow({ badge, title, meta, amount, onPress, busy, testID }: { badge: string; title: string; meta?: string; amount?: string; onPress?: () => void; busy?: boolean; testID?: string }) {
  return (
    <Card onPress={onPress} label={title} testID={testID} style={{ paddingVertical: space.md }}>
      <Row style={{ gap: space.md }}>
        <View style={s.badge}><Text style={{ fontSize: 11, fontFamily: font.semi, color: color.red }}>{badge}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{title}</Text>
          {meta ? <Small>{meta}</Small> : null}
        </View>
        {amount ? <Text style={[type.body, { color: color.ink, fontFamily: font.semi, fontVariant: ['tabular-nums'] }]}>{amount}</Text> : null}
        {busy ? <Small>…</Small> : onPress ? <Text style={{ color: color.red, fontSize: 20 }} accessibilityElementsHidden>›</Text> : null}
      </Row>
    </Card>
  );
}

/** A table on a phone (the site's tables become cards at 375 px): each row a card, its first cell the title. */
export function RowCards({ head, rows, marked = [], testID }: { head: readonly string[]; rows: string[][]; marked?: number[]; testID?: string }) {
  return (
    <View testID={testID}>
      {rows.map((r, i) => (
        <View key={i} style={[s.row, marked.includes(i) && { borderColor: color.red, backgroundColor: color.redSoft }]}>
          <Text style={[type.body, { color: color.ink, fontFamily: font.semi, marginBottom: 2 }]}>{r[0]}</Text>
          {r.slice(1).map((c, j) => (
            <Row key={j} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Text style={[type.small, { flexShrink: 1 }]}>{head[j + 1] ?? ''}</Text>
              <Text style={[type.small, { color: color.ink, flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>{c}</Text>
            </Row>
          ))}
        </View>
      ))}
    </View>
  );
}

/** A dated list (portal-ui Timeline): done, now and ahead, with the amount. */
export function Timeline({ items }: { items: Array<{ key: string; dateLabel: string; title: string; amount: string; meta: string[]; state: 'done' | 'now' | 'future' }> }) {
  return (
    <View>
      {items.map((t, i) => (
        <Appear key={t.key} delay={Math.min(i, 6) * 40} style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ alignItems: 'center', width: 14 }}>
            <View style={[s.dot, t.state === 'done' ? { backgroundColor: color.ok, borderColor: color.ok } : t.state === 'now' ? { backgroundColor: color.red, borderColor: color.red } : null]} />
            {i < items.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: color.line }} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: space.md }}>
            <Small>{t.dateLabel}</Small>
            <Row style={{ justifyContent: 'space-between' }}><Text style={[type.body, { color: color.ink, flex: 1 }]}>{t.title}</Text><Text style={[type.body, { color: color.ink, fontFamily: font.semi, fontVariant: ['tabular-nums'] }]}>{t.amount}</Text></Row>
            <Small>{t.meta.filter(Boolean).join(' · ')}</Small>
          </View>
        </Appear>
      ))}
    </View>
  );
}

/** A line chart (portal-ui LineChart) on the dark hero: the series, the first and last label, a legend. */
export function LineChart({ title, labels, series, fmt }: { title: string; labels: string[]; series: Array<{ key: string; label: string; values: Array<number | null>; tone: 'ink' | 'accent' | 'dash' }>; fmt: (v: number) => string }) {
  const [w, setW] = useState(0);
  const H = 140; const pad = 6;
  const all = series.flatMap((x) => x.values).filter((v): v is number => typeof v === 'number');
  const max = Math.max(1, ...all);
  const x = (i: number) => pad + (i * (w - 2 * pad)) / Math.max(1, labels.length - 1);
  const y = (v: number) => H - pad - (v / max) * (H - 2 * pad);
  const tone = (t: string) => (t === 'accent' ? color.redOnInk : t === 'dash' ? color.quiet : color.white);
  const d = (vals: Array<number | null>) => { let out = ''; let pen = false; vals.forEach((v, i) => { if (v === null) { pen = false; return; } out += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true; }); return out.trim(); };
  return (
    <View accessible accessibilityLabel={`${title}. ${series.map((sr) => { const last = [...sr.values].reverse().find((v) => v !== null); return `${sr.label}: ${last != null ? fmt(last) : ''}`; }).join('. ')}`} testID="investor-growth">
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: H }}>
        {w > 0 ? <Svg width={w} height={H}>{series.map((sr) => <Path key={sr.key} d={d(sr.values)} stroke={tone(sr.tone)} strokeWidth={2.4} strokeDasharray={sr.tone === 'dash' ? '5 5' : undefined} fill="none" strokeLinejoin="round" strokeLinecap="round" />)}</Svg> : null}
      </View>
      <Row style={{ justifyContent: 'space-between' }}><Text style={[type.small, { color: color.quiet }]}>{labels[0]}</Text><Text style={[type.small, { color: color.quiet }]}>{labels[labels.length - 1]}</Text></Row>
      <Wrap style={{ marginTop: space.xs }}>{series.map((sr) => <Row key={sr.key} style={{ gap: 6 }}><View style={{ width: 12, height: 3, backgroundColor: tone(sr.tone) }} /><Text style={[type.small, { color: color.quiet }]}>{sr.label}</Text></Row>)}</Wrap>
    </View>
  );
}

/** A ring (portal-ui ProgressRing): how much of the lockup is gone, or a tick once earning. */
export function Ring({ value, max, label, sub, title, accent }: { value: number; max: number; label: string; sub: string; title: string; accent?: boolean }) {
  const r = 26; const c = 2 * Math.PI * r; const f = Math.max(0, Math.min(1, value / Math.max(1, max)));
  return (
    <View accessible accessibilityLabel={title} style={{ alignItems: 'center', width: 72 }}>
      <View style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={64} height={64} style={StyleSheet.absoluteFill}>
          <Circle cx={32} cy={32} r={r} stroke={color.line} strokeWidth={6} fill="none" />
          <Circle cx={32} cy={32} r={r} stroke={accent ? color.red : color.ok} strokeWidth={6} fill="none" strokeDasharray={`${c * f} ${c}`} strokeLinecap="round" transform="rotate(-90 32 32)" />
        </Svg>
        <Text style={[type.label, { color: color.ink }]}>{label}</Text>
      </View>
      <Small>{sub}</Small>
    </View>
  );
}

// ---------------------------------------------------------------- panels the investor screens share
/** "How the business is growing" (features/deck/Traction.tsx): each measure's last full month, its change and the trend. */
export function Traction({ t, today, portal }: { t: DeckTraction | null; today: string; portal?: boolean }) {
  const rows = (t?.metrics ?? []).map((m) => ({ m, h: headline(m, today) })).filter((x) => x.h);
  if (!rows.length) return null;
  return (
    <Panel title={portal ? TRACTION.portalTitle : TRACTION.deckTitle} testID="deck-traction">
      {rows.map(({ m, h }) => (
        <View key={m.code} style={{ marginBottom: space.md }}>
          <Small>{m.label}, {monthWords(h!.month)}</Small>
          <Text style={[type.h2, { fontVariant: ['tabular-nums'] }]} testID={`traction-${m.code}`}>{figure(h!.value, m.unit)} <Text style={type.small}>{m.unit}</Text></Text>
          <Small style={{ color: color.ink }}>{change(h!.changePct)}{h!.current !== null ? `${h!.changePct !== null ? '. ' : ''}${TRACTION.soFar(figure(h!.current, m.unit))}` : ''}</Small>
          {m.months.length > 1 ? <Bars heights={tractionBars(m)} height={40} /> : null}
        </View>
      ))}
      <Small>{rows.map(({ m }) => m.note).filter(Boolean).join(' ')}</Small>
    </Panel>
  );
}
/** Bars that grow in once (the website's bars animate their height the same way). */
export function Bars({ heights, height, tone = color.red }: { heights: number[]; height: number; tone?: string }) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => { if (!reduce) Animated.timing(v, { toValue: 1, duration: motion.slow, useNativeDriver: false }).start(); }, [reduce, v]);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height, marginTop: space.sm }}>
      {heights.map((h, i) => <Animated.View key={i} style={{ flex: 1, opacity: 0.8, borderRadius: radius.badge, backgroundColor: tone, height: v.interpolate({ inputRange: [0, 1], outputRange: ['0%', `${Math.max(3, h)}%`] }) }} />)}
    </View>
  );
}

/** The deck's Search Console card (features/deck/SearchTraction.tsx). */
export function SearchTraction({ s: x }: { s: DeckSearch | null }) {
  if (!x || (!x.as_of && x.indexed_pages === null)) return null;
  const b = trendBars(x.weeks);
  const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  return (
    <Panel title={SEARCH.title} testID="deck-search">
      <Term k={SEARCH.clicks} v={compact(x.clicks_28d)} /><Small>{growth(x.clicks_growth_pct)}</Small>
      <Term k={SEARCH.impressions} v={compact(x.impressions_28d)} /><Small>{growth(x.impressions_growth_pct)}</Small>
      <Term k={SEARCH.indexed} v={compact(x.indexed_pages)} /><Small>{x.indexed_estimate ? SEARCH.estimate : x.indexed_on ? SEARCH.console(short(x.indexed_on)) : ''}</Small>
      {b.length > 1 ? <View accessible accessibilityLabel={SEARCH.trend(b.length, compact(x.weeks[0]?.impressions), compact(x.weeks[x.weeks.length - 1]?.impressions))}><Bars heights={b} height={80} /></View> : null}
    </Panel>
  );
}

export interface FeedItem { release: string; date: string; pretty: string; summary: string; items: string[] }
/** What's new at CarmaCars (features/investor/WhatsNewFeed.tsx); `compact`: the home's latest few. */
export function WhatsNew({ feed, compact: small, onAll }: { feed: FeedItem[]; compact?: boolean; onAll?: () => void }) {
  if (!feed.length) return null;
  return (
    <Panel title={WHATS_NEW.title} testID="investor-whats-new">
      {!small ? <Small style={{ marginBottom: space.sm }}>{WHATS_NEW.lead}</Small> : null}
      {feed.map((f) => (
        <View key={f.release} style={{ marginBottom: space.md }} testID={`whats-new-${f.release}`}>
          <Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>{WHATS_NEW.release(f.release)}</Text> {f.pretty}</Text>
          {f.items.length ? f.items.slice(0, small ? 3 : undefined).map((i) => <Text key={i} style={[type.small, { color: color.body }]}>• {i}</Text>) : <Text style={[type.small, { color: color.body }]}>{f.summary}</Text>}
        </View>
      ))}
      {small && onAll ? <Button label={WHATS_NEW.all} variant="ghost" onPress={onAll} testID="whats-new-all" /> : null}
    </Panel>
  );
}

export interface BlendedPlan { investment_id: string; investment_date: string; principal_cents: number; yearly_bps: number; months: number; schedule: Array<{ n: number; month: string; due_on: string; payment_cents: number; interest_cents: number; principal_cents: number; balance_cents: number }> }
/** Blended payments (features/investor/BlendedSchedule.tsx). */
export function Blended({ plans }: { plans: BlendedPlan[] }) {
  const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return (
    <>{plans.map((p) => (
      <View key={p.investment_id} testID="blended-schedule">
        <Text style={[type.small, { color: color.body, marginBottom: space.sm }]}>{BLENDED.lineHead(cents(p.principal_cents), short(p.investment_date), p.yearly_bps / 100, p.months)}<Text style={{ fontFamily: font.semi, color: color.ink }}>{cents(p.schedule[0]?.payment_cents ?? 0)}</Text>{BLENDED.lineTail}</Text>
        <RowCards head={['', ...BLENDED.head.slice(1)]} rows={p.schedule.map((l) => [`${BLENDED.head[0]} ${l.n}`, short(l.due_on), cents(l.payment_cents), cents(l.interest_cents), cents(l.principal_cents), cents(l.balance_cents)])} />
      </View>
    ))}</>
  );
}

// ---------------------------------------------------------------- the visitor pulse (features/pulse/VisitorPulse.tsx)
interface Pulse { live_now: number; today: number; yesterday: number | null; this_week: number; last_week: number | null; requests_today: number; bookings_today: number;
  days: Array<{ day: string; n: number | null }>; weeks: Array<{ week_of: string; n: number | null }>; events: Array<{ kind: 'lead' | 'request' | 'booking'; at: string; city: string | null }>;
  places: Array<{ city: string | null; n: number; lat: number; lng: number }>; note: string }
const KIND = { lead: { label: 'New lead', tone: color.warn }, request: { label: 'New request', tone: color.ink }, booking: { label: 'New booking', tone: color.ok } } as const;
const ago = (at: string, now: number) => { const m = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`; };
const delta = (now: number, before: number | null, label: string) => { if (before === null || !(before > 0)) return null; const p = Math.round(((now - before) / before) * 100); return `${p > 0 ? '+' : ''}${p}% ${label}`; };
/** The live visitor totals of every portal's home, refreshed every 30 seconds (the list form of the website's map). */
export function VisitorPulse() {
  const { api } = useApp();
  const [d, setD] = useState<Pulse | null>(null);
  const [err, setErr] = useState(false);
  const [hide, setHide] = useState(false);
  useEffect(() => {
    let dead = false;
    const load = () => void (api.call as (i: RouteId) => Promise<Answer<Pulse>>)('investor.pulse' as RouteId).then((r) => { if (dead) return; if (r.ok) { setD(r.data); setErr(false); } else setErr(true); });
    load();
    const t = setInterval(load, 30_000);
    return () => { dead = true; clearInterval(t); };
  }, [api]);
  const now = Date.now();
  const n = (v: number) => (hide ? '•••' : String(v));
  const top = d ? [...d.places.reduce((m, p) => (p.city ? m.set(p.city, (m.get(p.city) ?? 0) + p.n) : m), new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5) : [];
  const dayLabel = (s2: string) => new Date(`${s2}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const heights = (xs: Array<{ n: number | null }>) => { const max = Math.max(1, ...xs.map((x) => x.n ?? 0)); return xs.map((x) => ((x.n ?? 0) <= 0 ? 0 : Math.max(4, Math.round(((x.n ?? 0) / max) * 100)))); };
  return (
    <Panel title="Visitors" testID="visitor-pulse">
      <Button label={hide ? 'Show numbers' : 'Hide numbers'} variant="ghost" onPress={() => setHide(!hide)} testID="vp-hide" />
      <View testID="vp-live"><Row><View style={s.live} /><Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{d ? `${n(d.live_now)} on the site now` : 'Loading'}</Text></Row></View>
      <Wrap style={{ marginTop: space.sm }}>
        <Stat label="Today" value={n(d?.today ?? 0)} sub={d ? delta(d.today, d.yesterday, 'vs yesterday') : null} testID="vp-today" />
        <Stat label="This week" value={n(d?.this_week ?? 0)} sub={d ? delta(d.this_week, d.last_week, 'vs last week') : null} testID="vp-week" />
        <Stat label="Requests today" value={n(d?.requests_today ?? 0)} testID="vp-requests" />
        <Stat label="Booked today" value={n(d?.bookings_today ?? 0)} testID="vp-booked" />
      </Wrap>
      {d ? (
        <>
          <Text style={[type.eyebrow, { color: color.red, marginTop: space.md }]}>Just in</Text>
          {d.events.length ? d.events.slice(0, 8).map((x) => (
            <Row key={`${x.kind}|${x.at}|${x.city ?? ''}`} style={{ paddingVertical: 4 }}>
              <View style={[s.sw, { backgroundColor: KIND[x.kind].tone }]} />
              <Text style={[type.small, { color: color.ink, flex: 1 }]}><Text style={{ fontFamily: font.semi }}>{KIND[x.kind].label}</Text>{x.city ? ` from ${x.city}` : ''}</Text>
              <Small>{ago(x.at, now)}</Small>
            </Row>
          )) : <Small>No new leads, requests or bookings in the last 24 hours. They appear here the moment they come in.</Small>}
          <Text style={[type.eyebrow, { color: color.red, marginTop: space.md }]}>Top locations</Text>
          {top.length ? top.map(([city, c]) => <Row key={city} style={{ justifyContent: 'space-between' }}><Small style={{ color: color.ink }}>{city}</Small><Text style={[type.small, { fontFamily: font.semi, color: color.ink }]}>{n(c)}</Text></Row>) : <Small>No visits to place yet.</Small>}
          <Text style={[type.label, { marginTop: space.md }]}>Day by day</Text>
          <Bars heights={heights(d.days)} height={60} />
          <Row style={{ justifyContent: 'space-between' }}><Small>{d.days[0] ? dayLabel(d.days[0].day) : ''}</Small><Small>{d.days.at(-1) ? dayLabel(d.days.at(-1)!.day) : ''}</Small></Row>
          <Text style={[type.label, { marginTop: space.md }]}>Week by week</Text>
          <Bars heights={heights(d.weeks)} height={60} />
          <Row style={{ justifyContent: 'space-between' }}><Small>{d.weeks[0] ? dayLabel(d.weeks[0].week_of) : ''}</Small><Small>{d.weeks.at(-1) ? dayLabel(d.weeks.at(-1)!.week_of) : ''}</Small></Row>
        </>
      ) : null}
      {err ? <Notice tone="warn">The visitors could not be read. Trying again in 30 seconds.</Notice> : null}
      <Small style={{ marginTop: space.sm }}>{d?.note ?? 'Unique browsers per Toronto day. Bots, crawlers and staff are left out.'}</Small>
    </Panel>
  );
}

const s = StyleSheet.create({
  stat: { flexGrow: 1, flexBasis: '45%', borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: space.md, gap: 2, backgroundColor: color.white },
  hero: { borderRadius: radius.lg, backgroundColor: color.black, padding: space.lg, marginBottom: space.md, ...shadow },
  panel: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.white, padding: space.lg, marginBottom: space.md, ...shadow },
  info: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: color.quiet, alignItems: 'center', justifyContent: 'center' },
  tab: { minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center', backgroundColor: color.white },
  badge: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: color.redSoft, alignItems: 'center', justifyContent: 'center' },
  row: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: space.md, marginBottom: space.sm, gap: 2, backgroundColor: color.white },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: color.quiet, backgroundColor: color.white, marginTop: 4 },
  live: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.ok },
  sw: { width: 10, height: 10, borderRadius: 5 },
  menu: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line }
});
