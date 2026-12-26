import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { CarPhoto } from '@/ui/car-photo';
import { useApp } from '@/app-state';
import { moneyOf } from '@/logic/renter/shared';

// the site's money on the booking pages: always with cents ($0.00), a minus as the site writes it
const money = (c: number | null | undefined) => moneyOf(c ?? 0, { cents: true });
import { span, type ClockView, type DocRow, type Hero, type MoneyPart, type NextActionView, type OweRow, type Price, type QuickTile, type StatusView, type TodoView, type TrackView } from '@/logic/renter/shared';
import { color, font, radius, space, textSize, type } from '@/theme';
import { Appear, Button, Card, Glow, Pair, Row, Small, StepBar } from '@/ui/kit';
import { IconTile, Pill, RAISED } from '@/ui/look';
import { Icon, type IconName } from '@/ui/icons';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

/** Words on the black panel: a soft grey, and a light red that reads on black (the brand red is too dark there). */
const SOFT = '#B8B8BD', LATE = '#FF6B70';

// The renter's booking pages, drawn as the site draws them (REQ-844): the trip hero, the Do this next band, the stepped
// tracker with its to-do list, the action tiles, the money card, the price lines and the live countdowns. The words come
// from the mobile API's views (the site's own word rules on the server); this file only lays them out for the phone.

/** Opens what a site button opens: a phone number or an outside page as itself, a page of the site as its screen. */
export function useGo() {
  const { open } = useApp();
  return (href: string) => (/^(tel|mailto|sms):|^https:\/\//.test(href) ? void Linking.openURL(href).catch(() => undefined) : open(href));
}

export const StatusBadge = ({ s }: { s: StatusView }) => <Pill label={s.label} tone={s.tone === 'red' ? 'red' : 'grey'} />;

/** "Pickup in 2 days 4 h", ticking every 30 seconds as the site's LiveCountdown. */
export function LiveCount({ c, style }: { c: Pick<ClockView, 'until' | 'before' | 'after' | 'initial'>; style?: object }) {
  const [text, setText] = useState(c.initial);
  useEffect(() => {
    const at = new Date(c.until).getTime();
    const run = () => { const left = at - Date.now(); setText(left > 0 ? `${c.before} ${span(left)}` : c.after.replace('{t}', span(left))); };
    run();
    const t = setInterval(run, 30_000);
    return () => clearInterval(t);
  }, [c.until, c.before, c.after]);
  return <Text style={[type.body, { fontVariant: ['tabular-nums'] }, style]} accessibilityLiveRegion="polite">{text}</Text>;
}

/** The offer's and the change's "Open until ..." timer (the site's Countdown): the time left, red under 3 hours. */
export function Timer({ until, label }: { until: string; label: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const left = new Date(until).getTime() - now;
  const text = left <= 0 ? 'Expired' : left < 3600e3 ? `${Math.max(1, Math.round(left / 60e3))} min left` : left < 48 * 3600e3 ? `${Math.floor(left / 3600e3)} h ${Math.floor((left % 3600e3) / 60e3)} min left` : `${Math.round(left / 86400e3)} days left`;
  const late = left < 3 * 3600e3;
  return (
    <View style={[s.timer, late && { backgroundColor: color.redSoft }]} testID="offer-countdown">
      <Text style={[type.small, { color: color.ink, flexShrink: 1 }]}>{label}</Text>
      <Text style={[type.h3, { color: late ? color.red : color.ink, fontVariant: ['tabular-nums'] }]}>{text}</Text>
    </View>
  );
}

/** The pickup countdown (the site's PickupCountdown): days, hours, minutes and seconds, then "It's pickup time". */
export function PickupCountdown({ until, place, map, children }: { until: string; place: string | null; /** the place on the map */ map?: string | null; /** beside Directions */ children?: ReactNode }) {
  const go = useGo();
  const [left, setLeft] = useState(new Date(until).getTime() - Date.now());
  useEffect(() => { const t = setInterval(() => setLeft(new Date(until).getTime() - Date.now()), 1000); return () => clearInterval(t); }, [until]);
  const two = (n: number) => String(n).padStart(2, '0');
  const sec = Math.max(0, Math.floor(left / 1000));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
  return (
    <View style={[RAISED, { padding: space.lg, marginBottom: space.md }]} testID="pickup-countdown" accessibilityLabel={left <= 0 ? 'It’s pickup time' : `Pickup in ${d} days ${h} hours ${m} minutes`}>
      <Text style={[type.eyebrow, { color: color.red }]}>{left <= 0 ? 'It’s pickup time' : 'Pickup in'}</Text>
      {left > 0 ? <Row style={{ marginTop: space.sm, gap: space.sm }}>
        {([[String(d), d === 1 ? 'day' : 'days'], [two(h), 'hours'], [two(m), 'min'], [two(x), 'sec']] as Array<[string, string]>).map(([v, w]) => (
          <View key={w} style={s.cd}><Text style={[type.h2, { fontVariant: ['tabular-nums'] }]}>{v}</Text><Text style={type.small}>{w}</Text></View>))}
      </Row> : null}
      {place ? <Text style={[type.body, { color: color.ink, marginTop: space.sm }]}>{place}</Text> : null}
      <Row style={{ flexWrap: 'wrap', gap: space.sm, marginTop: space.sm }}>
        {map ? <Button label="Directions" variant="outline" size="sm" flat onPress={() => go(map)} testID="directions-pickup" style={{ marginBottom: 0 }} /> : null}
        {children}
      </Row>
    </View>
  );
}

/** The header of a step page: the car's thumbnail, the kicker, the title, the car and the dates. */
export function StepHead({ kicker, title, meta, photo }: { kicker?: string; title: string; meta?: string; photo?: { url: string; alt: string } | null }) {
  return (
    <Appear style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start', marginBottom: space.lg }}>
      {photo ? <Image source={{ uri: photo.url }} style={s.thumb} contentFit="cover" accessibilityLabel={photo.alt} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        {kicker ? <Text style={[type.eyebrow, { color: color.red }]}>{kicker}</Text> : null}
        <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>{title}</Text>
        {meta ? <Small>{meta}</Small> : null}
      </View>
    </Appear>
  );
}

/** The site's ChecklistProgress (features/motion/Progress.tsx): the bar filling to done of total, then "n of m done". */
export function ChecklistProgress({ done, total, label, testID }: { done: number; total: number; label: string; testID?: string }) {
  if (total <= 0) return null;
  const p = Math.max(0, Math.min(1, done / total));
  return (
    <View testID={testID} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: total, now: done, text: `${done} of ${total} done` }} style={{ marginVertical: space.sm }}>
      <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: color.track, overflow: 'hidden' }}>
        <Appear><View style={{ width: `${Math.round(p * 100)}%`, height: 8, backgroundColor: done >= total ? color.ok : color.red }} /></Appear>
      </View>
      <Small style={{ marginTop: space.xs }}>{done >= total ? 'All done' : `${done} of ${total} done`}</Small>
    </View>
  );
}

export const Section = ({ title, children, aside, testID, next }: { title?: string; children: ReactNode; aside?: ReactNode; testID?: string; next?: boolean }) => (
  <Appear><Card testID={testID} style={next ? { borderColor: color.red, borderWidth: 1.5 } : undefined}>
    {title || aside ? <Row style={{ justifyContent: 'space-between', marginBottom: space.sm, alignItems: 'flex-start' }}>{title ? <Text accessibilityRole="header" style={[type.h3, { flex: 1 }]}>{title}</Text> : <View />}{aside}</Row> : null}
    {children}
  </Card></Appear>
);
/** The site's .pt-strip (styles/portal.css): a black band, two columns, each value under its small uppercase label. */
export const Strip = ({ rows, label, testID }: { rows: Array<[string, string]>; label: string; testID?: string }) => (
  <View testID={testID} accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: color.black, padding: space.md, rowGap: space.sm }}>
    {rows.map(([k, v]) => (
      <View key={k} style={{ width: '50%', paddingRight: space.sm }}>
        <Text style={[type.eyebrow, { color: color.quiet, letterSpacing: 0.6 }]}>{k}</Text>
        <Text style={[type.small, { color: color.white }]}>{v}</Text>
      </View>))}
  </View>
);
export const Dl = ({ rows }: { rows: Array<[string, string]> }) => <View>{rows.filter(([, v]) => v).map(([k, v]) => <Pair key={k} k={k} v={v} />)}</View>;

export function PriceLines({ p }: { p: Price }) {
  return (
    <View testID="price-breakdown">
      {p.lines.map((l, i) => <Pair key={i} k={l.label} v={money(l.amount_cents)} />)}
      <Pair k="HST" v={money(p.hst_cents)} />
      {p.insurer_cents ? <Pair k="Billed to your insurer" v={money(-p.insurer_cents)} /> : null}
      <Pair k={p.total_label} v={money(p.total_cents)} strong />
      {p.deposit_cents !== null ? <Small style={{ marginTop: space.xs }}>Refundable deposit of {moneyOf(p.deposit_cents)} is a hold on the day of pickup, not today.</Small> : null}
    </View>
  );
}

/** "Do this next": the black band with the one red button, two others and the rest behind More (the site's Now panel). */
export function NextPanel({ a, extra, car, onCar, testID = 'next-step' }: { a: NextActionView; extra?: ReactNode; /** the trip's car: its picture stands over the words */ car?: Pick<Hero, 'photo' | 'car' | 'status'> | null; onCar?: () => void; testID?: string }) {
  const go = useGo();
  const [more, setMore] = useState(false);
  // the red button and at most two others in view, the rest behind More (the site's splitActions, done on the server)
  const shown = a.actions.slice(0, a.in_view);
  const rest = a.actions.slice(a.in_view);
  const d = a.deadline;
  return (
    // REQ-998 (Dec 12 02:00Z, the owner: "gradients and black are ok in some places"): the trip's one black panel with the
    // red corner glow; white words, white outline buttons (they were black on black before), the red button stays red
    <Appear><View style={s.now} testID={testID}>
      {car ? (
        // REQ-1323: the car itself first; its picture runs into the black the words stand on
        <Pressable disabled={!onCar} onPress={onCar} accessibilityRole={onCar ? 'button' : undefined} accessibilityLabel={onCar ? car.car : undefined} style={s.nowCar}>
          <CarPhoto uri={car.photo?.url} alt={car.photo?.alt ?? car.car} icon={56} style={[StyleSheet.absoluteFill, { backgroundColor: color.night }]} />
          <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%"><Defs><LinearGradient id={`fade-${testID}`} x1="0" y1="0" x2="0" y2="1"><Stop offset="0.72" stopColor={color.black} stopOpacity={0} /><Stop offset="1" stopColor={color.black} stopOpacity={1} /></LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#fade-${testID})`} /></Svg>
        </Pressable>) : <Glow id={`glow-${testID}`} />}
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 6 }}><Text style={[type.eyebrow, { color: LATE, flexShrink: 1 }]}>{a.kicker}</Text>{car ? <Pill label={car.status.label} tone={car.status.tone === 'red' ? 'red' : 'grey'} /> : null}</Row>
      <Text accessibilityRole="header" style={[type.h2, { color: color.white, marginTop: space.xs }]}>{a.headline}</Text>
      {a.detail ? <Text style={[type.body, { color: SOFT, marginTop: space.xs }]}>{a.detail}</Text> : null}
      {d ? <Row style={{ marginTop: space.sm }}><Text style={[type.label, { color: d.late || d.soon ? LATE : SOFT }]}>{d.late ? `${d.label} overdue by` : `${d.label} in`}</Text>
        <LiveCount c={{ until: d.at, before: '', after: '{t}', initial: '' }} style={{ color: d.late || d.soon ? LATE : color.white, fontFamily: font.semi }} /></Row> : null}
      {/* one red button full width; the others small, side by side under it (one primary per area, Dec 12) */}
      <View style={{ marginTop: space.md }}>
        {shown.filter((x) => x.primary).map((x) => <Button key={x.key} label={x.label} onPress={() => go(x.href)} testID={`${testID}-cta`} />)}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' }}>
          {shown.filter((x) => !x.primary).map((x) => <Button key={x.key} label={x.label} variant="outline" size="sm" flat onPress={() => go(x.href)}
            style={{ borderColor: 'rgba(255,255,255,0.7)', marginBottom: 0 }} textStyle={{ color: color.white }} />)}
          {rest.length || extra ? <Button label={more ? 'Less' : 'More'} variant="outline" size="sm" flat onPress={() => setMore(!more)} testID={`${testID}-more`} style={{ marginBottom: 0 }} textStyle={{ color: color.white }} /> : null}
        </View>
        {more ? <Appear>{rest.map((x) => <Button key={x.key} label={x.label} variant="text" onPress={() => go(x.href)} textStyle={{ color: color.white }} />)}{extra}</Appear> : null}
      </View>
    </View></Appear>
  );
}

/** Words for a screen reader and the page text, out of sight (the site's .vh): ", done", ", to do". */
export const Vh = ({ children }: { children: string }) => <Text style={s.vh}>{children}</Text>;
/** The arrow of a tile or a row that opens something (drawn, as the site's svg). */
export const Chevron = () => <View accessibilityElementsHidden importantForAccessibility="no" style={s.chev} />;
/** The check of a done step, drawn (the site's svg path), so no glyph sits in the text. */
export const Tick = ({ tint = color.white }: { tint?: string }) => <View style={[s.check, { borderColor: tint }]} />;

export function Todos({ list }: { list: TodoView[] }) {
  const go = useGo();
  // REQ-1323: what is left first; what is done is one line that opens
  const left = list.filter((t) => t.tone !== 'ok'); const did = list.filter((t) => t.tone === 'ok');
  const [open, setOpen] = useState(false);
  const row = (t: TodoView, i: number) => (
    <View key={t.key} style={[s.todo, i === 0 && { borderTopWidth: 0 }]} testID={`todo-${t.key.split(':').pop()}`}>
      <View style={[s.mark, t.tone === 'ok' && { backgroundColor: color.ok, borderColor: color.ok }, t.tone === 'bad' && { borderColor: color.red }]}>{t.tone === 'ok' ? <Tick /> : null}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.body, { color: color.ink, fontFamily: t.tone === 'ok' ? font.text : font.semi, lineHeight: 21 }]}>{t.label}</Text>
        <Small style={t.tone === 'bad' ? { color: color.red } : undefined}>{t.state}{t.reason ? `: ${t.reason}` : ''}</Small>
        {/* REQ-1430: under the words, as on the site: beside them a long label was squeezed into a narrow column */}
        {t.href && t.cta ? <Button label={t.cta} say={`${t.cta}: ${t.label}`} variant="outline" size="sm" flat onPress={() => go(t.href!)} style={{ marginBottom: 0, marginTop: space.sm, alignSelf: 'flex-start' }} testID="todo-action" /> : null}
      </View>
    </View>
  );
  return (
    <View testID="step-tracker-todo">
      {left.map(row)}
      {did.length > 2 && left.length ? (<>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={[s.todo, { minHeight: 48 }]} testID="todo-done">
          <View style={[s.mark, { backgroundColor: color.ok, borderColor: color.ok }]}><Tick /></View>
          <Text style={[type.body, { color: color.muted, flex: 1 }]}>{`${did.length} done`}</Text>
          <View style={open ? { transform: [{ rotate: '180deg' }] } : undefined}><Icon name="down" size={18} tint={color.onDark} /></View>
        </Pressable>
        {open ? <Appear>{did.map((t) => row(t, 1))}</Appear> : null}
      </>) : did.map((t, i) => row(t, left.length + i))}
    </View>
  );
}

const WORD = { done: 'done', now: 'now', later: 'later' } as const;
/** The booking's steps (the site's StepTracker on the shared Milestones): the count, a node per step on a line (done: a
 *  black node with a check; now: the red ring with its number and "Your turn"; later: grey), each opening what it means,
 *  the finish flag "Trip complete", then the to-do list. */
export function Tracker({ t, children }: { t: TrackView; children?: ReactNode }) {
  const go = useGo();
  const [openKey, setOpen] = useState<string | null>(t.stages.find((x) => x.state === 'now')?.key ?? null);
  const [every, setEvery] = useState(false);
  const done = t.stages.filter((x) => x.state === 'done').length;
  const complete = t.stages.length > 0 && done === t.stages.length;
  const nowAt = t.stages.findIndex((x) => x.state === 'now');
  return (
    <Section title={t.summary} testID="trip-progress">
      <StepBar done={done} total={t.stages.length} testID="step-tracker" />
      <View accessibilityRole="list" accessibilityLabel="Steps for this booking">
        {t.stages.map((x, i) => {
          // REQ-1323: the step in hand; the others open with one tap
          if (!every && !complete && nowAt >= 0 && i !== nowAt) return null;
          const open = openKey === x.key;
          const detail = x.hint || (x.href && x.state !== 'done');
          return (
            <View key={x.key} style={s.step} testID={`step-tracker-${x.key}`}>
              <View style={{ alignItems: 'center' }}>
                <View style={[s.dot, x.state === 'done' && { backgroundColor: color.ink, borderColor: color.ink }, x.state === 'now' && { borderColor: color.red, borderWidth: 3 }]}>
                  {x.state === 'done' ? <Tick /> : <Text style={[type.label, { color: x.state === 'now' ? color.red : color.muted }]}>{i + 1}</Text>}
                </View>
                {every || complete ? <View style={[s.rail, { backgroundColor: x.state === 'done' ? color.ink : color.line }]} /> : null}
              </View>
              <View style={{ flex: 1, paddingBottom: space.md }}>
                <Pressable hitSlop={4} disabled={!detail} onPress={() => setOpen(open ? null : x.key)} accessibilityRole={detail ? 'button' : undefined} accessibilityState={detail ? { expanded: open } : undefined} style={{ minHeight: 36, justifyContent: 'center' }}>
                  <Text style={[type.body, { fontFamily: x.state === 'now' ? font.semi : font.text, color: x.state === 'later' ? color.muted : color.ink }]}>{x.label}<Vh>{`, ${WORD[x.state]}`}</Vh></Text>
                </Pressable>
                {x.state === 'now' ? <Text style={[s.turn, x.yours && { backgroundColor: color.redSoft, color: color.red }]}>{x.yours ? 'Your turn' : 'Our turn: nothing to do for now'}</Text> : null}
                {open && detail ? <Appear>
                  {x.hint ? <Small style={{ marginTop: space.xs }}>{x.hint}</Small> : null}
                  {x.href && x.state !== 'done' ? <Button label="Do it now" variant="outline" size="sm" flat onPress={() => go(x.href!)} style={{ alignSelf: 'flex-start', marginTop: space.sm, marginBottom: 0 }} /> : null}
                </Appear> : null}
              </View>
            </View>
          );
        })}
        {every || complete || nowAt < 0 ? <View style={s.step} testID="step-tracker-finish">
          <View style={[s.dot, complete && { backgroundColor: color.ink, borderColor: color.ink }]}><View style={s.flag}><View style={[s.pole, complete && { backgroundColor: color.white }]} /><View style={[s.cloth, complete && { backgroundColor: color.white }]} /></View></View>
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Text style={[type.body, { color: complete ? color.ink : color.muted }]}>Trip complete</Text>
            {complete ? <Small>Thanks for driving with CarmaCars.</Small> : null}
          </View>
        </View> : null}
      </View>
      {!complete && nowAt >= 0 ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: every }} onPress={() => setEvery(!every)} testID="step-tracker-all" style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={[type.label, { color: color.red, fontSize: textSize.sm }]}>{every ? 'Show this step only' : `Show all ${t.stages.length} steps`}</Text></Pressable> : null}
      {t.todos.length ? <><Text style={[type.eyebrow, { color: color.muted, marginTop: space.sm }]}>To do</Text><Todos list={t.todos} /></> : null}
      {children}
    </Section>
  );
}

/** The trip hero: the car's photo with its name and status, the clock, then pickup, return and the key numbers. */
const TILE_ICON: Record<string, IconName> = { pickup: 'calendar', return: 'calendar', km: 'map', fuel: 'car', deposit: 'shield', length: 'clock' };
/** bare: the car's picture and status already stand in the panel above it. brief: only the pickup and the return (Trips). */
export function HeroCard({ h, children, onPress, bare = false, brief = false }: { h: Hero; children?: ReactNode; onPress?: () => void; bare?: boolean; brief?: boolean }) {
  const go = useGo();
  const tiles = brief ? h.tiles.filter((t) => t.key === 'pickup' || t.key === 'return') : h.tiles;
  return (
    <Appear><Card style={{ padding: 0, overflow: 'hidden' }} onPress={onPress} label={onPress ? h.car : undefined} testID="trip-hero">
      {bare ? null : <CarPhoto uri={h.photo?.url} alt={h.photo?.alt ?? h.car} icon={56} style={{ width: '100%', aspectRatio: 16 / 10 }} />}
      <View style={{ padding: space.lg }}>
        <Row style={{ flexWrap: 'wrap', rowGap: 2 }}>{bare ? null : <StatusBadge s={h.status} />}<Small>{h.number}</Small></Row>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Text accessibilityRole="header" style={[type.h2, { marginTop: bare ? 0 : space.sm, flex: 1 }]}>{h.car}</Text>{onPress ? <Icon name="next" size={18} tint={color.groupedMark} /> : null}</View>
        <Small>{h.subtitle}</Small>
        {h.clock && !(bare && brief) ? <View style={{ marginTop: space.xs }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{h.clock.label}</Text><LiveCount c={h.clock} style={{ fontFamily: font.semi, color: color.ink }} /></View> : null}
        <View style={s.tiles}>
          {tiles.map((t) => (
            <Pressable key={t.key} disabled={!t.href} onPress={() => t.href && go(t.href)} accessibilityRole={t.href ? 'link' : undefined} style={({ pressed }) => [s.tile, pressed && { backgroundColor: color.track }]} testID={`trip-${t.key}`}>
              <Row style={{ gap: 6 }}><Icon name={TILE_ICON[t.key] ?? 'list'} size={16} tint={color.muted} /><Text style={[type.small, { color: color.muted }]}>{t.label}</Text></Row>
              <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{t.value}</Text>
              <Text style={type.small}>{t.sub}</Text>
            </Pressable>
          ))}
        </View>
        {children}
      </View>
    </Card></Appear>
  );
}

/** "Manage your trip": one tile per thing a renter can do now. */
const QUICK: Array<[RegExp, IconName]> = [[/accident|incident/i, 'alert'], [/pay|money|deposit|price|card/i, 'wallet'], [/extend|longer|date|time|calendar|check-in/i, 'calendar'], [/document|agreement|receipt/i, 'file'], [/yourself|key|unlock/i, 'key'], [/licen|verify|insur|coverage|protect/i, 'shield'], [/message|question|ask|contact/i, 'mail'],
  [/call|phone|roadside/i, 'phone'], [/photo|condition|picture|damage|walk/i, 'camera'], [/driver|person/i, 'user'], [/review|tip|reward/i, 'gift'], [/deliver|pickup|return|address|where/i, 'map'], [/cancel|withdraw/i, 'close'], [/change|edit/i, 'list']];
export function QuickTiles({ list }: { list: QuickTile[] }) {
  const go = useGo();
  return (
    <View>
      {list.map((t, i) => (
        <Pressable key={t.key} onPress={() => go(t.href)} accessibilityRole="button" accessibilityLabel={t.title} testID={`action-${t.key}`}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10 }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }, pressed && { opacity: 0.6 }]}>
          <IconTile icon={QUICK.find(([re]) => re.test(t.title))?.[1] ?? 'list'} tone={t.tone === 'brand' ? 'red' : 'light'} />
          <View style={{ flex: 1, minWidth: 0 }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi, lineHeight: 21 }]}>{t.title}</Text><Small style={t.tone === 'warn' ? { color: color.warn } : undefined}>{t.note}</Small></View>
          <Icon name="next" size={16} tint={color.groupedMark} />
        </Pressable>
      ))}
    </View>
  );
}

const STATE_WORD: Record<MoneyPart['state'], string> = { paid: 'Paid', owing: 'To pay', held: 'Held', refunded: 'Refunded', info: '' };
export function MoneyCard({ paid, owing, none, parts, pay, children }: { paid: number; owing: number; none?: string; parts: MoneyPart[]; pay: { href: string; label: string } | null; children?: ReactNode }) {
  const go = useGo();
  return (
    <Section title="Money" testID="money-summary">
      <Row style={{ gap: space.md, marginBottom: space.md }}>
        <View style={s.total}><Small>Paid</Small><Text style={[type.h2, { fontVariant: ['tabular-nums'] }]} testID="money-paid">{money(paid)}</Text></View>
        <View style={[s.total, owing > 0 && { backgroundColor: color.redSoft }]}><Small>Owing</Small><Text style={[type.h2, { fontVariant: ['tabular-nums'], color: owing > 0 ? color.red : color.ink }]} testID="money-owing">{owing > 0 ? money(owing) : none ?? 'Nothing'}</Text></View>
      </Row>
      {pay ? <Button label={pay.label} variant="outline" onPress={() => go(pay.href)} testID="money-pay" /> : null}
      {parts.map((p) => (
        <View key={p.key} style={s.part} testID={`money-${p.key}`}>
          <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink }]}>{p.label}</Text>
            {STATE_WORD[p.state] || p.note ? <Small><Text style={{ fontFamily: font.semi }}>{STATE_WORD[p.state]}</Text>{STATE_WORD[p.state] && p.note ? ' ' : ''}{p.note}</Small> : null}</View>
          <View style={{ alignItems: 'flex-end' }}><Text style={[type.body, { color: color.ink, fontVariant: ['tabular-nums'] }]}>{p.amount}</Text>
            {p.href && p.cta ? <Text onPress={() => go(p.href!)} style={[type.small, { color: color.red }]}>{p.cta}</Text> : null}</View>
        </View>
      ))}
      {children}
    </Section>
  );
}

export function Docs({ list, accent }: { list: DocRow[]; accent?: boolean }) {
  const go = useGo();
  return <View>{list.map((d) => (
    <Pressable key={d.key} onPress={() => go(d.href)} accessibilityRole="link" accessibilityLabel={d.title} style={({ pressed }) => [s.doc, pressed && { backgroundColor: color.field }]}>
      <View style={[s.docBadge, accent && { backgroundColor: color.redSoft }]}><Text style={[type.label, { fontSize: 10 }]}>{d.badge}</Text></View>
      <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink }]}>{d.title}</Text><Small>{d.meta}</Small></View>
      <Chevron />
    </Pressable>))}</View>;
}

/** The check-in visit card (the site's CheckinCard): the next visit, why it helps, and Pick a time. */
export function CheckinLine({ line, number }: { line: string; number: string }) {
  const go = useGo();
  return (
    <Appear><Card testID="checkin-card">
      <View style={{ flexDirection: 'row', gap: 12, marginBottom: space.sm }}><IconTile icon="calendar" /><View style={{ flex: 1, minWidth: 0 }}><Text style={[type.h3, { marginBottom: space.xs }]}>{line}</Text>
        <Small>A quick, free visit about once a month (about 15 minutes): we keep the car in top shape for you and catch maintenance early. Nothing to pay.</Small></View></View>
      <Button label="Pick a time" variant="outline" onPress={() => go(`/account/bookings/${number}/check-in`)} testID="checkin-pick" />
    </Card></Appear>
  );
}

const s = StyleSheet.create({
  thumb: { width: 96, height: 64, borderRadius: radius.md, backgroundColor: color.field },
  timer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: color.field, marginBottom: space.md },
  cd: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: color.track },
  now: { backgroundColor: color.black, borderRadius: 16, overflow: 'hidden', padding: space.lg, marginBottom: space.md },
  nowCar: { aspectRatio: 16 / 9.6, marginHorizontal: -space.lg, marginTop: -space.lg, marginBottom: 2 },
  step: { flexDirection: 'row', gap: space.md, minHeight: 48 },
  dot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: color.line, alignItems: 'center', justifyContent: 'center', backgroundColor: color.white },
  rail: { width: 2, flex: 1, minHeight: 12 },
  turn: { alignSelf: 'flex-start', marginTop: space.xs, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: color.field, color: color.body, fontFamily: font.semi, fontSize: 12, overflow: 'hidden' },
  check: { width: 6, height: 11, borderRightWidth: 2.2, borderBottomWidth: 2.2, transform: [{ rotate: '45deg' }], marginTop: -3 },
  flag: { width: 14, height: 16 },
  pole: { position: 'absolute', left: 2, top: 0, width: 2, height: 16, backgroundColor: color.muted },
  cloth: { position: 'absolute', left: 4, top: 1, width: 9, height: 7, backgroundColor: color.muted },
  chev: { width: 9, height: 9, borderRightWidth: 2, borderTopWidth: 2, borderColor: color.red, transform: [{ rotate: '45deg' }], marginRight: 4 },
  vh: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  todo: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  tile: { width: '48%', flexGrow: 1, padding: space.md, borderRadius: radius.md, backgroundColor: color.field, gap: 2 },
  total: { flex: 1, padding: space.md, borderRadius: radius.md, backgroundColor: color.field },
  part: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  doc: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, minHeight: 48 },
  docBadge: { width: 36, height: 36, borderRadius: radius.badge, backgroundColor: color.track, alignItems: 'center', justifyContent: 'center' }
});

/** Still to pay (the site's OwedList, REQ-1346): what a renter owes beside the booking's price, one line each with its Pay. */
export function OwedList({ rows, go, busy, onLater, etransfer }: { rows: OweRow[]; go: (href: string) => void; busy?: boolean; onLater?: () => void; etransfer?: string | null }) {
  if (!rows.length) return null;
  return (
    <Section title="Still to pay" next testID="renter-owed">
      {rows.map((r) => (
        <View key={r.key} testID={`owed-${r.key}`} style={{ gap: space.xs, marginBottom: space.md }}>
          <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{r.title}</Text>
          <Small>{r.note}</Small>
          {r.href === null && etransfer ? <Text selectable style={type.body}>{`Send ${money(r.cents)} ${etransfer}.`}</Text>
            : <Button label={r.pay} busy={r.href === null && busy} onPress={() => (r.href === null ? onLater?.() : go(r.href))} testID={r.href === null ? 'renter-pay-later' : undefined} />}
        </View>))}
    </Section>
  );
}
